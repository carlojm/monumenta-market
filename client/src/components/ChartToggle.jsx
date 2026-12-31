import { m } from 'motion/react';
import { SLIDE } from '../lib/chartMotion';
import './ChartToggle.css';

// Joined toggle buttons for a chart's options (the Stonks page, Traffic),
// like the market's List | Both | Map: the picked one pressed. A button
// whose choice doesn't work right now is disabled.
// The pressed button's background slides to the newly picked one: one
// element with a layoutId, which motion moves from where it was to where
// it's drawn next. Needs a LazyMotion around it (the page's).
//   options: [{ key, text?, disabled? }] (text defaults to the key)
//   label, or labelId: the group's name, or the id of what names it

export function ChartToggle({ label, labelId, options, value, onChange }) {
  return (
    <div className="chart-toggle" role="group" aria-label={labelId ? undefined : label} aria-labelledby={labelId}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} disabled={o.disabled} onClick={() => onChange(o.key)}>
          {value === o.key && <m.span layoutId={`toggle-${labelId ?? label}`} className="chart-toggle__pill" transition={SLIDE} />}
          <span className="chart-toggle__text">{o.text ?? o.key}</span>
        </button>
      ))}
    </div>
  );
}
