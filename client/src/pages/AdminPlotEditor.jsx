import { Fragment, useCallback, useState } from 'react';
import { adminFetch } from '../lib/adminAuth';
import { displayName } from '../lib/plots';
import { plotsResource, tagsResource, useResource } from '../lib/resource';
import TagPicker from '../components/TagPicker';
import ColorInput from '../components/ColorInput';
import ShopImages from '../components/ShopImages';
import { deleteDraft } from '../lib/images';
import { FIELDS as SHOP_FORM_FIELDS, OWNER } from '../lib/shopFields';
import '../components/ShopEditForm.css'; // the images part's field styles

// The card's edit form's fields (lib/shopFields.js: the same labels, hints
// and order), plus the two colors the site doesn't show yet (4.10). Guild
// fields only on guild plots, or where a shop already has a value.
const FIELDS = [
  OWNER,
  ...SHOP_FORM_FIELDS.map((f) => (f.banner ? { ...f, color: true } : f)),
  { key: 'guild_color', label: 'Guild color', color: true, guildOnly: true },
  { key: 'secondary_color', label: 'Secondary color', color: true },
];

const warnBeforeLeaving = (e) => {
  e.preventDefault();
  e.returnValue = ''; // some browsers only prompt when this is set
};

const emptyForm = () => Object.fromEntries(FIELDS.map((f) => [f.key, '']));

function AdminPlotEditor() {
  const plots = useResource(plotsResource).data;
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [shop, setShop] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [original, setOriginal] = useState(emptyForm()); // the values as loaded, to spot edits
  const [pendingSwitch, setPendingSwitch] = useState(null); // plot to open after discarding edits
  const [rename, setRename] = useState(false);
  const [confirming, setConfirming] = useState(null); // 'owner' | 'vacate' | null
  const [message, setMessage] = useState(null);

  // Tags are kept apart from the text fields: a list of tag ids.
  const tagCatalog = useResource(tagsResource).data;
  const [tagIds, setTagIds] = useState([]);
  const [originalTagIds, setOriginalTagIds] = useState([]);

  // The shop's icon and screenshots (7.14), as on the card's form: ids, with
  // the image objects to show them (the shop's own, and ones uploaded here).
  const EMPTY_IMAGES = { imageIds: [], iconId: null };
  const [images, setImages] = useState(EMPTY_IMAGES);
  const [originalImages, setOriginalImages] = useState(EMPTY_IMAGES);
  const [uploaded, setUploaded] = useState([]);

  const loadPlots = () => plotsResource.refresh();

  const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));
  const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
  const tagsChanged = !sameIds(tagIds, originalTagIds);
  const screenshotsChanged = !sameOrder(images.imageIds, originalImages.imageIds);
  const iconChanged = images.iconId !== originalImages.iconId;
  const changedFields = FIELDS.filter((f) => form[f.key] !== original[f.key]).map((f) => f.key);
  const dirty = changedFields.length > 0 || tagsChanged || screenshotsChanged || iconChanged;

  const imageOf = (id) => [...(shop?.images ?? []), ...uploaded].find((i) => i.id === id) ?? null;
  const iconOf = (id) => (!id ? null : id === shop?.icon_id ? { id, kind: 'icon', url: shop.icon, card_url: shop.icon }
    : uploaded.find((i) => i.id === id) ?? null);
  const addImages = (kind, added) => {
    setUploaded((list) => [...list, ...added]);
    setImages((v) => (kind === 'icon' ? { ...v, iconId: added.at(-1).id }
      : { ...v, imageIds: [...v.imageIds, ...added.map((i) => i.id)] }));
  };
  // A draft taken back out is deleted; the shop's own stay until saved.
  const removeImage = (kind, image) => {
    if (image.status === 'draft') deleteDraft(image.id).catch(() => {}); // it expires anyway
    setImages((v) => (kind === 'icon' ? { ...v, iconId: null } : { ...v, imageIds: v.imageIds.filter((id) => id !== image.id) }));
  };

  // Closing or reloading the tab with unsaved edits asks the browser to
  // confirm. A ref callback on the editor: it runs again whenever `dirty`
  // changes (and its cleanup when the editor goes), so the warning is on
  // exactly while there are unsaved edits.
  const warnWhileDirty = useCallback((el) => {
    if (!el || !dirty) return undefined;
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [dirty]);

  const loadPlot = async (id) => {
    setSelectedId(id);
    setMessage(null);
    setConfirming(null);
    setRename(false);
    setPendingSwitch(null);
    const detail = await fetch(`/api/plots/${id}`).then((res) => res.json());
    const values = Object.fromEntries(FIELDS.map((f) => [f.key, detail.shop?.[f.key] ?? '']));
    setShop(detail.shop);
    setForm(values);
    setOriginal(values);
    const ids = (detail.shop?.tags ?? []).map((t) => t.id);
    setTagIds(ids);
    setOriginalTagIds(ids);
    const shopImages = { imageIds: (detail.shop?.images ?? []).map((i) => i.id), iconId: detail.shop?.icon_id ?? null };
    setImages(shopImages);
    setOriginalImages(shopImages);
    setUploaded([]);
  };

  // Switching plots with unsaved edits asks first instead of throwing them away.
  const selectPlot = (id) => {
    if (id === selectedId) return;
    if (dirty) setPendingSwitch(id);
    else loadPlot(id);
  };

  const discardChanges = () => {
    setForm(original);
    setTagIds(originalTagIds);
    setImages(originalImages);
    setRename(false);
    setConfirming(null);
  };

  const ownerChanged = shop && form.owner.trim() !== shop.owner;

  const save = async () => {
    setConfirming(null);
    setMessage('Saving…');
    const res = await adminFetch(`/api/plots/${selectedId}/shop`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...form, owner: form.owner.trim(), rename: ownerChanged && rename, tag_ids: tagIds,
        image_ids: images.imageIds, icon_id: images.iconId,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setMessage(`Save failed: ${body.error || res.statusText}`);
    await Promise.all([loadPlots(), loadPlot(selectedId)]);
    setMessage(body.opened ? 'Saved. A new shop was opened on this plot.' : 'Saved.');
  };

  const handleSave = () => {
    if (ownerChanged && !rename) setConfirming('owner');
    else save();
  };

  const vacate = async () => {
    setConfirming(null);
    const res = await adminFetch(`/api/plots/${selectedId}/vacate`, { method: 'POST' });
    if (!res.ok) return setMessage('Vacate failed.');
    await Promise.all([loadPlots(), loadPlot(selectedId)]);
    setMessage('Plot is now vacant. The old shop was archived.');
  };

  const plot = plots.find((p) => p.id === selectedId);
  const shown = FIELDS.filter((f) => !f.guildOnly || plot?.is_guild || form[f.key]);

  const q = filter.trim().toLowerCase();
  const visible = q
    ? plots.filter((p) => `${p.id} ${p.zone} ${p.shop?.owner ?? ''} ${p.shop?.shop_name ?? ''} ${p.shop?.guild_name ?? ''}`
        .toLowerCase().includes(q))
    : plots;

  return (
    <div className="admin-editor" ref={warnWhileDirty}>
      <div className="admin-editor__list">
        <h3>Plots</h3>
        <input type="text" placeholder="Filter by id, zone, owner…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ul>
          {visible.map((p) => (
            <li key={p.id}>
              <button onClick={() => selectPlot(p.id)} aria-current={p.id === selectedId}>
                <span className="coord">{p.id}</span> {displayName(p.shop)}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {selectedId && (
        <div className="admin-editor__form">
          <h3>
            <span className="coord">{selectedId}</span> {shop ? displayName(shop) : 'Vacant'}
          </h3>
          {/* A new tab, so unsaved edits here stay put. */}
          <a href={`/plot/${selectedId}`} target="_blank" rel="noopener noreferrer" className="admin-editor__view">
            View on site
          </a>
          {!shop && <p>This plot is vacant. Fill in an owner to open a shop.</p>}
          {pendingSwitch && (
            <div className="admin-editor__confirm">
              <p>
                You have unsaved changes to <strong>{selectedId}</strong>. Switch to{' '}
                <strong>{pendingSwitch}</strong> and lose them?
              </p>
              <button onClick={() => loadPlot(pendingSwitch)}>Discard and switch</button>
              <button onClick={() => setPendingSwitch(null)}>Keep editing</button>
            </div>
          )}

          {shown.map((f) => (
            <Fragment key={f.key}>
              <label className={changedFields.includes(f.key) ? 'admin-editor__field--changed' : undefined}>
                <span>
                  {f.label}
                  {changedFields.includes(f.key) && <span className="admin-editor__edited"> edited</span>}
                </span>
                {f.color ? (
                  <ColorInput value={form[f.key]} onChange={(v) => setForm((s) => ({ ...s, [f.key]: v }))} />
                ) : f.choices ? (
                  // (A select here: the label wraps one control. The card's form uses radios.)
                  <select value={form[f.key]} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}>
                    {f.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                ) : f.multiline ? (
                  <textarea rows={f.key === 'description' ? 6 : 3} value={form[f.key]}
                    onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
                ) : (
                  <input type="text" value={form[f.key]}
                    // An empty shop name shows the name the site will use instead.
                    placeholder={f.key === 'shop_name' ? form.guild_name || form.owner : undefined}
                    onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
                )}
                {f.hint && <span className="admin-editor__hint">{f.hint}</span>}
                {f.key === 'owner' && ownerChanged && (
                  <span className="admin-editor__rename">
                    <input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} />
                    This is a typo fix or name change, not a new shop
                  </span>
                )}
              </label>
              {/* The tag picker sits right after Keywords, as on the card's form. */}
              {f.key === 'stock' && (
                <div className={`admin-editor__tags${tagsChanged ? ' admin-editor__field--changed' : ''}`}>
                  <span>
                    Tags
                    {tagsChanged && <span className="admin-editor__edited"> edited</span>}
                  </span>
                  <TagPicker catalog={tagCatalog} value={tagIds} onChange={setTagIds} />
                </div>
              )}
              {/* Then the icon and screenshots, as on the card's form (a shop
                  that's here: a new shop starts without images). */}
              {f.key === 'stock' && shop && (
                <div className="admin-editor__images">
                  <ShopImages plotId={selectedId} images={images.imageIds.map(imageOf).filter(Boolean)}
                    icon={iconOf(images.iconId)} staff onAdd={addImages} onRemove={removeImage}
                    headOwner={shop.guild_name || plot?.is_guild ? null : shop.owner}
                    iconLabel={(
                      <span id="shop-images-icon-label">
                        Icon{iconChanged && <span className="admin-editor__edited"> edited</span>}
                      </span>
                    )}
                    screenshotsLabel={(
                      <span id="shop-images-screenshots-label">
                        Screenshots{screenshotsChanged && <span className="admin-editor__edited"> edited</span>}
                      </span>
                    )} />
                </div>
              )}
            </Fragment>
          ))}

          {confirming === 'owner' ? (
            <div className="admin-editor__confirm">
              <p>
                Changing the owner from <strong>{shop.owner}</strong> to <strong>{form.owner.trim()}</strong> archives
                the current shop with its comments and images, and starts a new shop on this plot.
                If you only fixed a typo, cancel and tick the checkbox instead.
              </p>
              <button onClick={save}>Yes, it's a new shop</button>
              <button onClick={() => setConfirming(null)}>Cancel</button>
            </div>
          ) : confirming === 'vacate' ? (
            <div className="admin-editor__confirm">
              <p>Archive <strong>{shop.owner}</strong>'s shop and mark this plot vacant?</p>
              <button onClick={vacate}>Yes, vacate</button>
              <button onClick={() => setConfirming(null)}>Cancel</button>
            </div>
          ) : (
            <div className="admin-editor__actions">
              <button onClick={handleSave} disabled={!dirty}>{shop ? 'Save changes' : 'Open shop'}</button>
              {dirty && <button onClick={discardChanges}>Discard changes</button>}
              {shop && <button onClick={() => setConfirming('vacate')}>Vacate plot</button>}
            </div>
          )}
          {message && <p>{message}</p>}

        </div>
      )}
    </div>
  );
}

export default AdminPlotEditor;
