import { useCallback, useRef, useState } from 'react';
import { Check, ListChecks } from 'lucide-react';
import { FEED_KINDS } from '../lib/feed';
import { useDismiss } from '../lib/useDismiss';
import './Toolbar.css';

// What's new's "Show" button, in the Sort button's place: which kinds of
// update the feed shows (all at first). At least one stays on.
function ShowMenu({ kinds, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const dismissRef = useDismiss(ref, close);

  const toggle = (key) => {
    const next = kinds.includes(key) ? kinds.filter((k) => k !== key) : [...kinds, key];
    if (next.length) onChange(FEED_KINDS.map((k) => k.key).filter((k) => next.includes(k)));
  };

  return (
    <div className="toolbar__menu-wrap" ref={ref}>
      <button type="button" className="toolbar__button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ListChecks size={14} aria-hidden="true" />
        Show
      </button>
      {open && (
        <div className="toolbar__menu" role="menu" ref={dismissRef}>
          {FEED_KINDS.map((k) => (
            <button key={k.key} type="button" role="menuitemcheckbox" aria-checked={kinds.includes(k.key)}
              className="toolbar__menu-item" onClick={() => toggle(k.key)}>
              <Check size={14} aria-hidden="true" className="toolbar__check" />
              {k.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default ShowMenu;
