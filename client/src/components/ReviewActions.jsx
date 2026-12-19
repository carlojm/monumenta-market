import { useState } from 'react';
import VersionChoice from './VersionChoice';
import ColorInput from './ColorInput';
import TagPicker from './TagPicker';
import { FIELDS, OWNER } from '../lib/shopFields';
import { isHead } from '../lib/images';
import { tagsResource, useResource } from '../lib/resource';
import './ReviewActions.css';

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

// "Edit and approve" (7.14) is the whole edit form, filled in with what
// approving as it is would save (`edit.values`), so anything on the page can
// be fixed while approving, tags included. An edit's owner can't change
// here (that's "A new shop is here"); a new shop's can. Guild name only on
// guild plots (or a shop that has one), like the card's form.
function formFields(edit) {
  const fields = FIELDS.filter((f) => !f.guildOnly || edit.is_guild || edit.values?.guild_name);
  return edit.action === 'open' ? [OWNER, ...fields] : fields;
}

// The images part of Edit and approve: the page's screenshots and the
// suggested ones, each kept or not (a suggested removal can be undone, a
// suggested screenshot left out), and the icon to use when the suggestion
// changes it. `value` is { imageIds, iconId }; `onChange` gets a new one.
function ReviewImages({ edit, value, onChange }) {
  const { current_images: now, image_info: info = {} } = edit;
  if (!now) return null;
  const suggested = edit.values;
  const screenshots = [...new Set([...suggested.image_ids, ...now.image_ids])].filter((id) => info[id]);
  const icons = [...new Set([now.icon_id, suggested.icon_id])].filter((id) => id && info[id]);
  const toggle = (id) => onChange({
    ...value,
    imageIds: value.imageIds.includes(id) ? value.imageIds.filter((x) => x !== id) : [...value.imageIds, id],
  });
  const note = (id) => {
    if (!now.image_ids.includes(id)) return 'Suggested';
    if (!suggested.image_ids.includes(id)) return 'Suggested removing';
    return null;
  };
  const iconName = `review-${edit.id}-icon`;

  return (
    <>
      {screenshots.length > 0 && (
        <div className="review-actions__field" role="group" aria-label="Screenshots">
          <span>Screenshots</span>
          <ul className="review-actions__images">
            {screenshots.map((id, i) => {
              const kept = value.imageIds.includes(id);
              return (
                <li key={id} className={kept ? undefined : 'review-actions__image--dropped'}>
                  <img src={info[id].card_url} alt={`Screenshot ${i + 1}`} loading="lazy" />
                  {note(id) && <span className="review-actions__suggested">{note(id)}</span>}
                  <button type="button" onClick={() => toggle(id)} aria-label={`${kept ? 'Remove' : 'Keep'} screenshot ${i + 1}`}>
                    {kept ? 'Remove' : 'Keep'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(icons.length > 1 || now.icon_id !== suggested.icon_id) && (
        <fieldset className="review-actions__field review-actions__icons">
          <legend>Icon</legend>
          {icons.map((id) => (
            <label key={id}>
              <input type="radio" name={iconName} checked={value.iconId === id} onChange={() => onChange({ ...value, iconId: id })} />
              <img src={info[id].card_url} alt="" />
              {id === now.icon_id ? 'Current icon' : 'Suggested icon'}
            </label>
          ))}
          <label>
            <input type="radio" name={iconName} checked={!value.iconId} onChange={() => onChange({ ...value, iconId: null })} />
            No icon
          </label>
        </fieldset>
      )}
    </>
  );
}

// Things the reviewer confirms before approving (7.22): ticked boxes above
// Approve. Names that get edit rights (a new owner, changed maintainers),
// and added pictures.
function checksFor(edit) {
  if (edit.stale || edit.action === 'vacate') return [];
  const changed = (key) => (edit.action === 'open' ? !!edit.values?.[key]
    : [...(edit.changes ?? []), ...(edit.conflicts ?? [])].some((c) => c.field === key));
  const checks = [];
  if (changed('owner') || changed('maintainers')) {
    checks.push({ key: 'names', label: 'These names are spelled correctly and will give the right people edit permissions.' });
  }
  // A head comes from the owner's skin, not an upload (7.35b).
  if (edit.images?.added.length > 0 || (edit.icon?.to && !isHead(edit.icon.to))) {
    checks.push({ key: 'images', label: 'These images are in-game screenshots and meet our guidelines.' });
  }
  return checks;
}

const canEdit = (edit) => !edit.stale && (edit.action === 'edit' || edit.action === 'open') && !!edit.values;

// Approve or reject one suggestion (on the card for owners and mods, and in
// Admin → Needs review). `edit` is a pending revision with the server's
// preview (`stale`, `conflicts`). `onReviewed('approved' | 'rejected')`.
//   Reject asks for an optional reason first.
//   Approve asks which version to keep where the page changed since in the
//   same fields; otherwise it applies at once.
//   "Edit and approve" opens the whole form, filled in, to fix first.
//   Clashing fields still need a version picked; that fills in their text.
//   A suggestion for an earlier shop can only be rejected.
function ReviewActions({ edit, onReviewed }) {
  const [step, setStep] = useState(null); // null | 'reject' | 'resolve' | 'edit'
  const [note, setNote] = useState('');
  const [choices, setChoices] = useState({});
  const [texts, setTexts] = useState({}); // field → text, in the 'edit' step
  const [tagIds, setTagIds] = useState([]); // the tags, in the 'edit' step
  const [images, setImages] = useState({ imageIds: [], iconId: null }); // and the images
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const catalog = useResource(tagsResource).data;
  const checks = checksFor(edit);
  const [ticked, setTicked] = useState([]); // keys of `checks` the reviewer ticked
  const conflicts = edit.conflicts ?? [];
  const fields = canEdit(edit) ? formFields(edit) : [];
  const clashing = (key) => conflicts.find((c) => c.field === key);
  const suggests = (key) => edit.action === 'open'
    ? !!edit.values?.[key] : (edit.changes ?? []).some((c) => c.field === key);

  const send = async (action, body) => {
    setBusy(true);
    setError(null);
    try {
      await post(`/api/revisions/${edit.id}/${action}`, body);
      onReviewed(action === 'approve' ? 'approved' : 'rejected');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const versionText = (c, choice) => (choice === 'mine' ? c.mine : c.theirs) ?? '';

  const approve = () => {
    const missing = checks.find((c) => !ticked.includes(c.key));
    if (missing) {
      setError('Tick the boxes above Approve first.');
      return document.getElementById(`review-${edit.id}-check-${missing.key}`)?.focus();
    }
    if (conflicts.length && !step) return setStep('resolve');
    if (conflicts.some((c) => !choices[c.field])) return setError('Choose a version for each field first.');
    const values = Object.fromEntries(conflicts.map((c) => [c.field, versionText(c, choices[c.field])]));
    const imageValues = edit.action === 'edit' ? { image_ids: images.imageIds, icon_id: images.iconId } : {};
    send('approve', { values: step === 'edit' ? { ...values, ...texts, tag_ids: tagIds, ...imageValues } : values });
  };

  // Every field starts as approving would save it; clashing ones start
  // empty until a version is picked (one picked in 'resolve' carries over).
  const startEditing = () => {
    setError(null);
    setTexts(Object.fromEntries(fields.flatMap((f) => {
      const c = clashing(f.key);
      if (!c) return [[f.key, edit.values[f.key] ?? '']];
      return choices[f.key] ? [[f.key, versionText(c, choices[f.key])]] : [];
    })));
    setTagIds(edit.values.tag_ids ?? []);
    setImages({ imageIds: edit.values.image_ids ?? [], iconId: edit.values.icon_id ?? null });
    setStep('edit');
  };

  const choose = (field, choice) => {
    setError(null);
    setChoices({ ...choices, [field]: choice });
    setTexts({ ...texts, [field]: versionText(clashing(field), choice) });
  };

  const textField = (f) => {
    const id = `review-${edit.id}-${f.key}`;
    const set = (value) => setTexts({ ...texts, [f.key]: value });
    const Input = f.multiline ? 'textarea' : 'input';
    return (
      <div className="review-actions__field">
        <label htmlFor={id}>
          {clashing(f.key) ? 'Text to keep' : f.label}
          {/* The full form shows every field; these are the ones the suggestion changes. */}
          {suggests(f.key) && !clashing(f.key) && <span className="review-actions__suggested"> Suggested</span>}
        </label>
        {f.banner ? (
          <span><ColorInput id={id} value={texts[f.key]} onChange={set} /></span>
        ) : (
          <Input id={id} type={f.multiline ? undefined : 'text'} rows={f.multiline ? 4 : undefined} maxLength={f.max}
            value={texts[f.key]} onChange={(e) => set(e.target.value)} />
        )}
        {f.hint && !clashing(f.key) && <p className="review-actions__muted">{f.hint}</p>}
      </div>
    );
  };

  const back = () => {
    setStep(null);
    setError(null);
  };

  return (
    <div className="review-actions">
      {step === 'resolve' && (
        <>
          <p className="review-actions__muted">The page changed since this was suggested. Choose which version to keep.</p>
          {conflicts.map((c) => (
            <VersionChoice key={c.field} conflict={c} names={['Suggested', 'Current']} value={choices[c.field]}
              onChoose={choose} idPrefix={`review-${edit.id}`} />
          ))}
        </>
      )}
      {step === 'edit' && (
        <>
          <p className="review-actions__muted">Fix anything before approving.</p>
          {edit.action === 'edit' && (
            <div className="review-actions__field">
              <span>Owner</span>
              <span>{edit.values.owner}</span>
            </div>
          )}
          {fields.map((f) => {
            const c = clashing(f.key);
            if (!c) return <div key={f.key}>{textField(f)}</div>;
            return (
              <VersionChoice key={f.key} conflict={c} names={['Suggested', 'Current']} value={choices[f.key]}
                onChoose={choose} idPrefix={`review-${edit.id}`}>
                {choices[f.key] && textField(f)}
              </VersionChoice>
            );
          })}
          <div className="review-actions__field" role="group" aria-label="Tags">
            <span>Tags</span>
            <TagPicker catalog={catalog} value={tagIds} onChange={setTagIds} />
          </div>
          {edit.action === 'edit' && <ReviewImages edit={edit} value={images} onChange={setImages} />}
        </>
      )}
      {step === 'reject' && (
        <div className="review-actions__field">
          <label htmlFor={`review-${edit.id}-note`}>
            Reason <span className="review-actions__muted">(optional)</span>
          </label>
          <input id={`review-${edit.id}-note`} type="text" value={note} maxLength={300} autoFocus
            onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      {step !== 'reject' && !edit.stale && checks.length > 0 && (
        <div className="review-actions__checks">
          {checks.map((c) => (
            <label key={c.key}>
              <input type="checkbox" id={`review-${edit.id}-check-${c.key}`} checked={ticked.includes(c.key)}
                onChange={(e) => {
                  setError(null);
                  setTicked(e.target.checked ? [...ticked, c.key] : ticked.filter((k) => k !== c.key));
                }} />
              {c.label}
            </label>
          ))}
        </div>
      )}

      {error && <p className="review-actions__error" role="alert">{error}</p>}

      <div className="review-actions__buttons">
        {step === 'reject' ? (
          <>
            <button type="button" className="review-actions__reject" onClick={() => send('reject', { note })} disabled={busy}>
              {busy ? 'Rejecting…' : 'Reject'}
            </button>
            <button type="button" onClick={back} disabled={busy}>Cancel</button>
          </>
        ) : (
          <>
            {!edit.stale && (
              <button type="button" className="review-actions__approve" onClick={approve} disabled={busy}>
                {busy ? 'Approving…' : 'Approve'}
              </button>
            )}
            {step !== 'edit' && fields.length > 0 && (
              <button type="button" onClick={startEditing} disabled={busy}>Edit and approve</button>
            )}
            {step ? (
              <button type="button" onClick={back} disabled={busy}>Cancel</button>
            ) : (
              <button type="button" onClick={() => setStep('reject')} disabled={busy}>Reject</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default ReviewActions;
