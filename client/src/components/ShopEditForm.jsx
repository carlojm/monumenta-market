import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import TagEditor from './TagEditor';
import DiffText from './DiffText';
import VersionChoice from './VersionChoice';
import ColorInput from './ColorInput';
import ShopImages from './ShopImages';
import ImageChanges from './ImageChanges';
import { FIELDS, OWNER, SHOP_FIELDS, fieldText, maintainersOf, tagNamer } from '../lib/shopFields';
import { deleteDraft, managesImages } from '../lib/images';
import { displayName } from '../lib/plots';
import './ShopEditForm.css';

// A plot with no shop, as a snapshot (a new shop is compared against it).
const EMPTY = { ...Object.fromEntries(SHOP_FIELDS.map((f) => [f, null])), tag_ids: [], image_ids: [], icon_id: null };

const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));
const sameList = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
// The images an edit adds or drops, by id.
const addedIds = (from, to) => to.filter((id) => !from.includes(id));
const formValues = (snapshot) => Object.fromEntries([OWNER, ...FIELDS].map((f) => [f.key, snapshot[f.key] ?? '']));

// Closing or reloading the tab with unsaved edits asks the browser to confirm.
// Turned on and off as the form changes, and off when the form goes away.
const warnBeforeLeaving = (e) => {
  e.preventDefault();
  e.returnValue = ''; // some browsers only prompt when this is set
};
const leaveWarning = (on) => (on ? window.addEventListener : window.removeEventListener)('beforeunload', warnBeforeLeaving);

// Ref callbacks, defined out here so React sees the same function every
// render and calls them only when the element appears (and its cleanup when
// it goes). Start at the top of the form, so screen readers hear which mode
// this is; drop the leave warning when the form closes, however it closes.
const focusOnMount = (el) => { el?.focus(); };
const warningOffOnUnmount = () => () => leaveWarning(false);

// One field's label row: the name, and once it's changed, "Edited" with a
// button that puts the original back.
function FieldLabel({ htmlFor, labelId, label, edited, onReset }) {
  return (
    <div className="shop-edit__label-row">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span id={labelId}>{label}</span>}
      {edited && (
        <span className="shop-edit__edited">
          Edited
          <button type="button" className="shop-edit__reset" onClick={onReset} aria-label={`Undo changes to ${label}`}
            title="Undo changes">
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        </span>
      )}
    </div>
  );
}

// "Show changes": only the changed fields, with their changes marked.
// `imageChanges` is { images, icon } for ImageChanges.
function ChangesView({ changes, addedTags, removedTags, imageChanges }) {
  return (
    <div className="shop-edit__changes">
      {changes.map((f) => (
        <div className="shop-edit__field" key={f.key}>
          <span className="shop-edit__label-row">{f.label}</span>
          <DiffText before={fieldText(f.key, f.before)} after={fieldText(f.key, f.after)} />
        </div>
      ))}
      {(addedTags.length > 0 || removedTags.length > 0) && (
        <div className="shop-edit__field">
          <span className="shop-edit__label-row">Tags</span>
          {addedTags.length > 0 && <p className="diff-text">Added <ins>{addedTags.join(', ')}</ins></p>}
          {removedTags.length > 0 && <p className="diff-text">Removed <del>{removedTags.join(', ')}</del></p>}
        </div>
      )}
      <ImageChanges {...imageChanges} fieldClass="shop-edit__field" labelClass="shop-edit__label-row" />
    </div>
  );
}

// Force edit found that someone changed the same fields meanwhile. For each,
// pick your version or the current one. Focus starts on the explanation.
function ConflictView({ conflicts, choices, onChoose }) {
  return (
    <div className="shop-edit__changes">
      <p className="shop-edit__warning" tabIndex={-1} ref={focusOnMount}>
        Someone changed this page while you were editing. Choose which version to keep below; your other
        changes are kept.
      </p>
      {conflicts.map((c) => (
        <VersionChoice key={c.field} conflict={c} names={['Yours', 'Current']} value={choices[c.field]}
          onChoose={onChoose} idPrefix="shop-edit-conflict" />
      ))}
    </div>
  );
}

// Editing a shop in place on its card, in one of three modes:
//   edit    change the current shop's details
//   open    "A new shop is here": a different owner (the current shop closes)
//   vacate  "The plot is now empty": the current shop closes
// A vacant plot starts in `open`. Owners can "Force edit" (publish at once,
// skipping review) their own shop's details; staff can for everything. The
// rest is a suggestion for review. An edit adding an image (3.11) is always a
// suggestion, unless a moderator makes it: a moderator checks every picture.
// `catalog` is GET /api/tags (App loads it).
// `onDone(result)` gets the server's answer ({ status: 'pending' | 'approved', ... }).
// `plots` is the map's list, for spotting a new owner who has a shop elsewhere.
function ShopEditForm({ plot, plots = [], shop, account, catalog, onDone, onCancel, onDirtyChange }) {
  // What the shop looked like when editing began. The server compares an edit
  // against it, so a change someone else makes meanwhile isn't overwritten.
  // After a conflict is resolved, it becomes the page as it is now.
  const [base, setBase] = useState(() => (shop ? {
    ...Object.fromEntries(SHOP_FIELDS.map((f) => [f, shop[f] ?? null])),
    tag_ids: (shop.tags ?? []).map((t) => t.id),
    image_ids: (shop.images ?? []).map((i) => i.id),
    icon_id: shop.icon_id ?? null,
  } : EMPTY));
  const [mode, setMode] = useState(shop ? 'edit' : 'open');
  // A plot with a shop starts by asking what changed (7.9): edit this shop,
  // a new shop is here, or the plot is empty. The fields show once that's
  // picked, so nobody edits the old shop's page when it's a new shop.
  const [choosing, setChoosing] = useState(!!shop);
  // Each mode keeps its own draft, so switching back and forth loses nothing.
  // Only an edit changes images: a new shop starts without.
  const [drafts, setDrafts] = useState(() => ({
    edit: { values: formValues(base), tagIds: base.tag_ids, imageIds: base.image_ids, iconId: base.icon_id },
    open: { values: formValues(EMPTY), tagIds: [] },
  }));
  // Images uploaded in this form (drafts), to show them.
  const [uploaded, setUploaded] = useState([]);
  const [summary, setSummary] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [showingChanges, setShowingChanges] = useState(false);
  // From a Force edit that clashed: { conflicts, current, choices }.
  const [conflict, setConflict] = useState(null);
  // Which version was kept in each clashing field, sent along for the Mod log.
  const [resolved, setResolved] = useState([]);

  const isStaff = account.role === 'moderator' || account.role === 'admin';
  const me = account.name.toLowerCase();
  const isOwner = !!shop && me === shop.owner.trim().toLowerCase();
  const isMaintainer = maintainersOf(shop).some((n) => n.toLowerCase() === me);

  const fieldsFor = (m) => [...(m === 'open' ? [OWNER] : []), ...FIELDS]
    .filter((f) => !f.guildOnly || plot.is_guild || (m === 'edit' && shop?.guild_name));
  // `b` is the edit base, passed in when it's about to change (a resolved conflict).
  const baseFor = (m, b = base) => (m === 'edit' ? b : EMPTY);
  // Blank space at the ends doesn't count: the server trims it off anyway.
  const isEdited = (m, vals, key, b = base) => vals[key].trim() !== (baseFor(m, b)[key] ?? '');
  const screenshotsEdited = (d, b = base) => !sameList(d.edit.imageIds, b.image_ids);
  const iconEdited = (d, b = base) => d.edit.iconId !== b.icon_id;
  // "Empty" has nothing to fill in, so nothing to lose.
  const isDirty = (m, d, b = base) => m !== 'vacate'
    && (fieldsFor(m).some((f) => isEdited(m, d[m].values, f.key, b)) || !sameIds(d[m].tagIds, baseFor(m, b).tag_ids)
      || (m === 'edit' && (screenshotsEdited(d, b) || iconEdited(d, b))));

  const fields = fieldsFor(mode);
  const { values, tagIds, imageIds = [], iconId = null } = drafts[mode] ?? { values: {}, tagIds: [] };
  const edited = (key) => isEdited(mode, values, key);
  const tagsEdited = mode !== 'vacate' && !sameIds(tagIds, baseFor(mode).tag_ids);
  const dirty = isDirty(mode, drafts);
  // Pictures, by id: the shop's own, and ones uploaded here.
  const imageOf = (id) => [...(shop?.images ?? []), ...uploaded].find((i) => i.id === id) ?? null;
  const iconOf = (id) => (!id ? null : id === shop?.icon_id ? { id, kind: 'icon', url: shop.icon, card_url: shop.icon }
    : uploaded.find((i) => i.id === id) ?? null);
  const addsImages = mode === 'edit' && (addedIds(base.image_ids, imageIds).length > 0 || (!!iconId && iconId !== base.icon_id));
  // Matches the server (canPublish in lib/revisions.js): the owner and
  // maintainers publish edits to their own shop, but only the owner changes
  // who the maintainers are. A new owner or an empty plot needs a moderator.
  // New images need a moderator (canPublishEdit there).
  const changingMaintainers = mode === 'edit' && edited('maintainers');
  const canPublish = isStaff || (mode === 'edit' && !addsImages && (isOwner || (isMaintainer && !changingMaintainers)));
  const maintainersNote = changingMaintainers && isMaintainer && !isOwner && !isStaff;
  // One shop per owner (3.12): a new owner with a shop elsewhere moves here,
  // and that shop closes. Names match ignoring case, like on the server.
  const typedOwner = mode === 'open' ? values.owner.trim().toLowerCase() : '';
  const movingFrom = typedOwner ? plots.find((p) => p.id !== plot.id && p.shop?.owner.toLowerCase() === typedOwner) : null;
  const moveNote = movingFrom && `${movingFrom.shop.owner} already has a shop at ${movingFrom.id}. Opening this shop closes that current shop.`;

  // The card (which asks before closing) and the browser's leave warning
  // hear about every change as it happens.
  const report = (m, d, b = base) => {
    const nextDirty = isDirty(m, d, b);
    onDirtyChange(nextDirty);
    leaveWarning(nextDirty);
  };
  // `patch`: some of the mode's draft (values, tagIds, imageIds, iconId).
  const change = (patch) => {
    const next = { ...drafts, [mode]: { ...drafts[mode], ...patch } };
    setDrafts(next);
    setError(null); // an error about the last send no longer applies
    report(mode, next);
  };
  const setValue = (key, value) => change({ values: { ...values, [key]: value } });
  const set = (key) => (e) => setValue(key, e.target.value);
  const reset = (key) => () => setValue(key, base[key] ?? '');
  const setTags = (ids) => change({ tagIds: ids });

  // Uploads finish after a wait, maybe with other changes made meanwhile, so
  // they're added to the draft as it is by then. A new image always makes
  // the edit differ from the page.
  const addImages = (kind, images) => {
    setUploaded((list) => [...list, ...images]);
    setDrafts((d) => ({ ...d, edit: kind === 'icon' ? { ...d.edit, iconId: images.at(-1).id }
      : { ...d.edit, imageIds: [...d.edit.imageIds, ...images.map((i) => i.id)] } }));
    setError(null);
    onDirtyChange(true);
    leaveWarning(true);
  };
  // A draft taken back out is deleted; the shop's own stay until the edit is saved.
  const removeImage = (kind, image) => {
    if (image.status === 'draft') deleteDraft(image.id).catch(() => {}); // it expires anyway
    change(kind === 'icon' ? { iconId: null } : { imageIds: imageIds.filter((id) => id !== image.id) });
  };

  const switchMode = (m) => {
    setChoosing(false);
    setMode(m);
    setConflict(null);
    setShowingChanges(false);
    setConfirmingCancel(false);
    setError(null);
    report(m, drafts);
  };

  // `kept` is passed in right after a clash is settled: `resolved` itself
  // only updates on the next render.
  const send = async (body, requestReview, kept = resolved) => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/plots/${plot.id}/revisions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, summary, request_review: requestReview,
          resolved: body.action === 'edit' ? kept : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      // The page changed in the same fields: show the chooser.
      if (res.status === 409 && data.conflicts) {
        setConflict({ conflicts: data.conflicts, current: data.current, choices: {} });
        setShowingChanges(false);
        setSending(false);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not save your edit. Please try again.');
      onDone(data);
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  const submit = (requestReview) => {
    if (conflict) return resolve(requestReview);
    if (mode !== 'vacate' && !dirty) return setError("You haven't changed anything yet.");
    if (mode === 'open' && !values.owner.trim()) return setError('A new shop needs an owner.');
    send(mode === 'edit'
      ? { action: 'edit', base, proposed: { ...base, ...values, tag_ids: tagIds, image_ids: imageIds, icon_id: iconId } }
      : mode === 'open'
        ? { action: 'open', proposed: { ...values, tag_ids: tagIds } }
        : { action: 'vacate' }, requestReview);
  };

  // Applies the choices on top of the page as it is now, the way the server
  // merges: fields you changed keep your value (or your choice, where both
  // changed), the rest take the current value; tags you added or removed are
  // added or removed again. The current page becomes the new base.
  const resolve = (requestReview) => {
    const { conflicts, current, choices } = conflict;
    if (conflicts.some((c) => !choices[c.field])) return setError('Choose a version for each field first.');
    const kept = conflicts.map((c) => ({ field: c.field, kept: choices[c.field] === 'mine' ? 'mine' : 'current' }));
    const nextResolved = [...resolved.filter((x) => !kept.some((k) => k.field === x.field)), ...kept];
    setResolved(nextResolved);
    const picked = Object.fromEntries(conflicts.map((c) => [c.field, (choices[c.field] === 'mine' ? c.mine : c.theirs) ?? '']));
    const nextValues = Object.fromEntries(Object.keys(values).map((key) => [key,
      key in picked ? picked[key] : isEdited('edit', values, key) ? values[key] : current[key] ?? '']));
    const added = tagIds.filter((id) => !base.tag_ids.includes(id));
    const removed = base.tag_ids.filter((id) => !tagIds.includes(id));
    const nextTagIds = [...new Set([...current.tag_ids, ...added])].filter((id) => !removed.includes(id));
    // Images the same way; a changed icon stays yours.
    const dropped = addedIds(imageIds, base.image_ids);
    const nextImageIds = [...new Set([...current.image_ids, ...addedIds(base.image_ids, imageIds)])].filter((id) => !dropped.includes(id));
    const nextIconId = iconId !== base.icon_id ? iconId : current.icon_id;
    const next = { ...drafts, edit: { values: nextValues, tagIds: nextTagIds, imageIds: nextImageIds, iconId: nextIconId } };
    setBase(current);
    setDrafts(next);
    setConflict(null);
    report('edit', next, current);
    if (!isDirty('edit', next, current)) {
      return setError('Nothing left to save: the page already has these changes.');
    }
    send({ action: 'edit', base: current,
      proposed: { ...current, ...nextValues, tag_ids: nextTagIds, image_ids: nextImageIds, icon_id: nextIconId } }, requestReview, nextResolved);
  };

  const choose = (field, value) => {
    setError(null);
    setConflict({ ...conflict, choices: { ...conflict.choices, [field]: value } });
  };

  const cancel = () => (dirty ? setConfirmingCancel(true) : onCancel());

  // For "Show changes", worked out only while it's open.
  const tagName = tagNamer(catalog, shop?.tags ?? []);
  const modeBase = baseFor(mode);
  const changes = showingChanges
    ? fields.filter((f) => edited(f.key)).map((f) => ({ ...f, before: modeBase[f.key], after: values[f.key].trim() }))
    : [];
  const addedTags = showingChanges ? tagIds.filter((id) => !modeBase.tag_ids.includes(id)).map(tagName) : [];
  const removedTags = showingChanges ? modeBase.tag_ids.filter((id) => !tagIds.includes(id)).map(tagName) : [];
  const imageChanges = showingChanges && mode === 'edit' ? {
    images: { added: addedIds(base.image_ids, imageIds).map(imageOf).filter(Boolean),
      removed: addedIds(imageIds, base.image_ids).map(imageOf).filter(Boolean) },
    icon: iconId !== base.icon_id ? { from: iconOf(base.icon_id), to: iconOf(iconId) } : null,
  } : {};

  const title = { edit: canPublish ? 'Editing' : 'Suggesting an edit', open: 'A new shop is here', vacate: 'The plot is now empty' }[mode];
  const reviewer = mode === 'edit' && !(addsImages && !isStaff) ? 'The owner or a moderator' : 'A moderator';

  // The three ways to change a plot: [mode, the choice's words, a short line
  // under them, the short label once picked].
  const choices = [
    ['edit', `Edit ${displayName(shop)}`, 'Fix or add details, tags or images', 'Edit shop'],
    ['open', 'A new shop is here', 'Someone else has this plot now', 'New shop'],
    ['vacate', 'The plot is now empty', 'Nobody has a shop here anymore', 'Empty plot'],
  ];

  if (choosing) {
    return (
      <div className="shop-edit" role="group" aria-labelledby="shop-edit-title">
        <div className="shop-edit__mode">
          <h3 id="shop-edit-title" key="choose" ref={focusOnMount} tabIndex={-1}>What changed?</h3>
        </div>
        <ul className="shop-edit__choices">
          {choices.map(([m, label, line]) => (
            <li key={m}>
              <button type="button" className="shop-edit__choice" onClick={() => switchMode(m)}>
                <span>{label}</span>
                <span className="shop-edit__muted">{line}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="shop-edit__actions">
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    // Buttons send the edit, not the Enter key: Enter in a one-line field
    // (like the tag search) shouldn't send it half done.
    <form className="shop-edit" aria-labelledby="shop-edit-title" onSubmit={(e) => e.preventDefault()}
      ref={warningOffOnUnmount}>
      <div className="shop-edit__mode">
        {/* A new heading per mode, so focus moves to it when the mode changes. */}
        <h3 id="shop-edit-title" key={mode} ref={focusOnMount} tabIndex={-1}>{title}</h3>
        {!canPublish && <p className="shop-edit__muted">{reviewer} reviews it before it shows.</p>}
      </div>

      {/* The choice made at the start, kept at the top to switch (each keeps
          its own draft, so switching loses nothing). */}
      {shop && !conflict && (
        <>
          <div className="shop-edit__switch" role="group" aria-label="What changed">
            {choices.map(([m, , , short]) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => mode !== m && switchMode(m)}>
                {short}
              </button>
            ))}
          </div>
          {mode !== 'edit' && (
            <p className="shop-edit__warning">
              {displayName(shop)} will close. It will be moved to the History section of the plot.
            </p>
          )}
        </>
      )}

      {conflict ? (
        <ConflictView conflicts={conflict.conflicts} choices={conflict.choices} onChoose={choose} />
      ) : mode === 'vacate' ? null : showingChanges ? (
        <ChangesView changes={changes} addedTags={addedTags} removedTags={removedTags} imageChanges={imageChanges} />
      ) : (
        <>
          {mode === 'edit' && (
            <div className="shop-edit__field">
              <span className="shop-edit__label-row">Owner</span>
              <p className="shop-edit__readonly">{shop.owner}</p>
            </div>
          )}

          {/* The banner color is with the images, below. */}
          {fields.filter((f) => !f.banner).map((f) => {
            const id = `shop-edit-${f.key}`;
            const Input = f.multiline ? 'textarea' : 'input';
            // A new shop starts empty, so "Edited" would be on everything.
            const marked = mode === 'edit' && edited(f.key);
            if (f.choices) {
              return (
                <div className="shop-edit__field" key={f.key} role="radiogroup" aria-labelledby={`${id}-label`}>
                  <FieldLabel labelId={`${id}-label`} label={f.label} edited={marked} onReset={reset(f.key)} />
                  {f.choices.map((c) => (
                    <label key={c.value} className="shop-edit__choice-option">
                      <input type="radio" name={id} value={c.value} checked={values[f.key] === c.value} onChange={set(f.key)} />
                      {c.label}
                    </label>
                  ))}
                </div>
              );
            }
            return (
              <div className="shop-edit__field" key={f.key}>
                <FieldLabel htmlFor={id} label={f.label} edited={marked} onReset={reset(f.key)} />
                <Input id={id} type={f.multiline ? undefined : 'text'} value={values[f.key]} onChange={set(f.key)}
                  maxLength={f.max}
                  aria-describedby={[f.hint && `${id}-hint`, f.key === 'owner' && moveNote && `${id}-moving`,
                    f.key === 'maintainers' && maintainersNote && `${id}-review`].filter(Boolean).join(' ') || undefined}
                  aria-required={f.key === 'owner' || undefined}
                  className={marked ? 'shop-edit__input--edited' : undefined} />
                {f.hint && <p id={`${id}-hint`} className="shop-edit__muted">{f.hint}</p>}
                {f.key === 'maintainers' && maintainersNote && (
                  <p id={`${id}-review`} className="shop-edit__muted">Only the owner or a moderator can change this.</p>
                )}
                {f.key === 'owner' && moveNote && (
                  <p id={`${id}-moving`} className="shop-edit__warning">
                    {movingFrom.shop.owner} already has a shop at <span className="coord">{movingFrom.id}</span>. Opening this shop closes that current shop.
                  </p>
                )}
              </div>
            );
          })}

          <div className="shop-edit__field" role="group" aria-labelledby="shop-edit-tags-label">
            <FieldLabel labelId="shop-edit-tags-label" label="Tags" edited={mode === 'edit' && tagsEdited}
              onReset={() => setTags(base.tag_ids)} />
            <TagEditor catalog={catalog} plotId={plot.id} value={tagIds} onChange={setTags}
              text={`${values.description}\n${values.stock}`} />
          </div>

          {mode === 'edit' && managesImages(account, shop) && (
            <ShopImages plotId={plot.id} images={imageIds.map(imageOf).filter(Boolean)} icon={iconOf(iconId)} staff={isStaff}
              headOwner={shop.guild_name ? null : shop.owner} onAdd={addImages} onRemove={removeImage}
              iconLabel={<FieldLabel labelId="shop-images-icon-label" label="Icon" edited={iconEdited(drafts)}
                onReset={() => change({ iconId: base.icon_id })} />}
              screenshotsLabel={<FieldLabel labelId="shop-images-screenshots-label" label="Screenshots"
                edited={screenshotsEdited(drafts)} onReset={() => change({ imageIds: base.image_ids })} />}>
              <div className="shop-edit__field">
                <FieldLabel htmlFor="shop-edit-primary_color" label="Banner color" edited={edited('primary_color')}
                  onReset={reset('primary_color')} />
                <ColorInput id="shop-edit-primary_color" value={values.primary_color}
                  onChange={(v) => setValue('primary_color', v)} />
                <p className="shop-edit__muted">Shown at the top of the page if there are no screenshots. Uses zone color if empty.</p>
              </div>
            </ShopImages>
          )}
        </>
      )}

      {/* The same button both ways, so focus stays on it. */}
      {dirty && !conflict && (
        <button type="button" className="shop-edit__toggle" onClick={() => setShowingChanges((v) => !v)}
          aria-expanded={showingChanges}>
          {showingChanges ? 'Back to editing' : 'Show changes'}
        </button>
      )}

      <div className="shop-edit__field">
        <label htmlFor="shop-edit-summary">
          {/* The same line for every kind of change (12/21: was "How do you know?" for a new or closed shop). */}
          What did you change?{' '}
          <span className="shop-edit__muted">(optional)</span>
        </label>
        <input id="shop-edit-summary" type="text" value={summary} maxLength={300}
          onChange={(e) => setSummary(e.target.value)} />
      </div>

      {/* Says when the move note appears; the note itself is linked to the Owner field. */}
      <p className="visually-hidden" aria-live="polite">{moveNote}</p>

      {error && <p className="shop-edit__error" role="alert">{error}</p>}

      {confirmingCancel ? (
        <div className="shop-edit__actions">
          <span className="shop-edit__muted">Discard your changes?</span>
          <button type="button" onClick={onCancel}>Discard</button>
          {/* Focus starts on the safe choice. */}
          <button type="button" autoFocus onClick={() => setConfirmingCancel(false)}>Keep editing</button>
        </div>
      ) : (
        <div className="shop-edit__actions">
          {canPublish ? (
            <>
              <button type="button" className="shop-edit__primary" onClick={() => submit(false)} disabled={sending}>
                {sending ? 'Saving…' : 'Force edit'}
              </button>
              <button type="button" onClick={() => submit(true)} disabled={sending}>Suggest edit</button>
            </>
          ) : (
            <button type="button" className="shop-edit__primary" onClick={() => submit(false)} disabled={sending}>
              {sending ? 'Sending…' : 'Suggest edit'}
            </button>
          )}
          <button type="button" onClick={cancel} disabled={sending}>Cancel</button>
        </div>
      )}
    </form>
  );
}

export default ShopEditForm;
