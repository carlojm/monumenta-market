import { useCallback, useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'motion/react';
import AutoHeight from './AutoHeight';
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
//   buttonRef: given the button, so the chips can send focus back to it
export function FilterButton({ filters, onAdd, buttonRef }) {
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
      <button type="button" className="toolbar__button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        ref={buttonRef}>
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

// motion's features, downloaded the first time the chips row draws.
const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);

// How a chip comes and goes: it fades while its width (and the row's gap
// beside it) grows from or shrinks to nothing, so the chips after it slide
// along. The same ease as the row's height (AutoHeight). Not motion's
// popLayout: that needs an inline <style>, which the CSP blocks.
const GONE = { opacity: 0, width: 0, marginRight: '-0.35rem' }; // the gap in Toolbar.css
const CHIP_MOTION = {
  initial: GONE,
  animate: { opacity: 1, width: 'auto', marginRight: 0 },
  exit: GONE,
  transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
};

// The row of filter chips under the search bar. Clicking a chip opens its
// popup (its ✕ just closes it); each chip's own × removes the filter.
// Closing a filter with nothing chosen removes it too. Quick filters
// ("Vacant plots hidden") have nothing to choose, so they only have the ×.
//   filterButton: a ref to the Filter button, where focus goes when the
//   last chip goes
export function FilterChips({ filters, catalog, zones, openId, onOpen, onChange, onRemove, onClear, filterButton }) {
  const ref = useRef(null);
  const open = filters.find((f) => f.id === openId);

  const close = useCallback(() => {
    if (open && !isActive(open)) onRemove(open.id);
    onOpen(null);
  }, [open, onOpen, onRemove]);
  const dismissRef = useDismiss(ref, close);

  const update = (changes) => onChange({ ...open, ...changes });

  // Removing a chip from the keyboard would leave focus nowhere (its button
  // is gone), so it moves to the next chip's ×, else the one before, else
  // the Filter button (12/30). The neighbour comes from the list, not the
  // page: a chip still shrinking away from an earlier removal is on the
  // page but about to go.
  const remove = (f) => {
    const at = filters.indexOf(f);
    const next = filters[at + 1] ?? filters[at - 1];
    onRemove(f.id);
    if (f.id === openId) onOpen(null);
    const nextButton = next && ref.current?.querySelector(`[data-filter-id="${next.id}"] .filters__chip-remove`);
    (nextButton ?? filterButton?.current)?.focus();
  };
  const clear = () => {
    onClear();
    filterButton?.current?.focus();
  };

  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
    <div className="filters" ref={ref}>
      {/* The row opens and closes smoothly, pushing the list down and back
          up (12/30). Chips grow in and shrink out, and the
          ones after a removed chip slide over to fill its place. */}
      <AutoHeight>
        <ul className={`filters__chips${filters.length ? ' filters__chips--some' : ''}`}>
          <AnimatePresence initial={false}>
            {filters.map((f) => (
              <m.li key={f.id} className={`filters__chip${f.id === openId ? ' filters__chip--open' : ''}`} data-filter-id={f.id}
                {...CHIP_MOTION}>
                {!hasChoices(f.type) ? (
                  <span className="filters__chip-label">{filterLabel(f)}</span>
                ) : (
                  <button type="button" className="filters__chip-label" aria-expanded={f.id === openId}
                    onClick={() => (f.id === openId ? close() : onOpen(f.id))}>
                    {filterLabel(f, catalog)}
                  </button>
                )}
                <button type="button" className="filters__chip-remove" aria-label={`Remove filter ${filterLabel(f, catalog)}`}
                  title="Remove filter" onClick={() => remove(f)}>
                  <X size={12} aria-hidden="true" />
                </button>
              </m.li>
            ))}
            {filters.length > 1 && (
              <m.li key="clear" className="filters__clear-item" {...CHIP_MOTION}>
                <button type="button" className="filters__clear" onClick={clear}>Clear all</button>
              </m.li>
            )}
          </AnimatePresence>
        </ul>
      </AutoHeight>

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
    </MotionConfig>
    </LazyMotion>
  );
}
