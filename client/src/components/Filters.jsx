import { useCallback, useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import TagPicker from './TagPicker';
import {
  FILTER_TYPES, QUICK_FILTERS, STATUS_GROUPS, STATUS_MODES, TAG_MODES, ZONE_GROUPS, ZONE_MODES, filterLabel, hasChoices,
  isActive,
} from '../lib/filters';
import { useDismiss } from '../lib/useDismiss';
import './Toolbar.css';

// "Filter" button in the toolbar: a menu of what to filter by. Picking one
// adds that filter and opens it; the quick filters below it ("Only active
// shops", ...) are added as they are.
export function FilterButton({ filters, onAdd }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const dismissRef = useDismiss(ref, close);
  const added = (type) => filters.some((f) => f.type === type);

  const add = (type) => {
    setOpen(false);
    onAdd(type);
  };

  return (
    <div className="toolbar__menu-wrap" ref={ref}>
      <button type="button" className="toolbar__button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ListFilter size={14} aria-hidden="true" />
        Filter
      </button>
      {open && (
        <div className="toolbar__menu" role="menu" ref={dismissRef}>
          <p className="toolbar__menu-heading">Filter by</p>
          {FILTER_TYPES.map((t) => (
            <button key={t.type} type="button" role="menuitem" className="toolbar__menu-item" onClick={() => add(t.type)}>
              {t.label}
            </button>
          ))}
          <div className="toolbar__menu-divider" />
          {QUICK_FILTERS.map((q) => (
            <button key={q.type} type="button" role="menuitem" className="toolbar__menu-item" disabled={added(q.type)}
              onClick={() => add(q.type)}>
              {q.menu}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Toggle buttons for a status or zone filter's choices.
function OptionList({ options, values, onChange }) {
  const toggle = (key) => onChange(values.includes(key) ? values.filter((v) => v !== key) : [...values, key]);
  return (
    <ul className="filters__options">
      {options.map((o) => (
        <li key={o.key}>
          <button type="button" aria-pressed={values.includes(o.key)} onClick={() => toggle(o.key)}>
            {o.color && <span className="filters__swatch" style={{ background: o.color }} aria-hidden="true" />}
            {o.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

// The row of filter chips under the search bar. Clicking a chip opens its
// popup (its ✕ just closes it); each chip's own × removes the filter.
// Closing a filter with nothing chosen removes it too. Quick filters
// ("Vacant plots hidden") have nothing to choose, so they only have the ×.
export function FilterChips({ filters, catalog, zones, openId, onOpen, onChange, onRemove, onClear }) {
  const ref = useRef(null);
  const open = filters.find((f) => f.id === openId);

  const close = useCallback(() => {
    if (open && !isActive(open)) onRemove(open.id);
    onOpen(null);
  }, [open, onOpen, onRemove]);
  const dismissRef = useDismiss(ref, close);

  if (filters.length === 0) return null;
  const update = (changes) => onChange({ ...open, ...changes });

  return (
    <div className="filters" ref={ref}>
      <ul className="filters__chips">
        {filters.map((f) => (
          <li key={f.id} className={`filters__chip${f.id === openId ? ' filters__chip--open' : ''}`}>
            {!hasChoices(f.type) ? (
              <span className="filters__chip-label">{filterLabel(f)}</span>
            ) : (
              <button type="button" className="filters__chip-label" aria-expanded={f.id === openId}
                onClick={() => (f.id === openId ? close() : onOpen(f.id))}>
                {filterLabel(f, catalog)}
              </button>
            )}
            <button type="button" className="filters__chip-remove" aria-label={`Remove filter ${filterLabel(f, catalog)}`}
              title="Remove filter" onClick={() => { onRemove(f.id); if (f.id === openId) onOpen(null); }}>
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
        {filters.length > 1 && (
          <li>
            <button type="button" className="filters__clear" onClick={onClear}>Clear all</button>
          </li>
        )}
      </ul>

      {open && (
        <div className="filters__popup" role="dialog" aria-label={`${open.type} filter`} ref={dismissRef}>
          <div className="filters__popup-head">
            <div className="toolbar__directions filters__modes">
              {({ tags: TAG_MODES, status: STATUS_MODES, zone: ZONE_MODES })[open.type].map((m) => (
                <button key={m.key} type="button" aria-pressed={open.mode === m.key} onClick={() => update({ mode: m.key })}>
                  {m.label}
                </button>
              ))}
            </div>
            <button type="button" className="filters__remove" onClick={close} aria-label="Close" title="Close">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {open.type === 'tags' && (
            <TagPicker catalog={catalog} value={open.tagIds} onChange={(tagIds) => update({ tagIds })} />
          )}
          {/* Status (12/24): activity, lock, then vacant / not reported, a group per row. */}
          {open.type === 'status' && STATUS_GROUPS.map((group) => (
            <OptionList key={group[0].key} options={group} values={open.values} onChange={(values) => update({ values })} />
          ))}
          {open.type === 'zone' && (
            <OptionList options={[...ZONE_GROUPS, ...zones.map((z) => ({ key: z, label: z }))]} values={open.values}
              onChange={(values) => update({ values })} />
          )}
        </div>
      )}
    </div>
  );
}
