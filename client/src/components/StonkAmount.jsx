import { AnimatePresence, m } from 'motion/react';
import { hyperParts } from '../lib/stonks';

// A currency, as its own 16px sprite; screen readers hear the abbreviation.
export function Unit({ currency }) {
  if (!currency) return null;
  return <img className="stonks__unit" src={`/stonk-icons/currency-${currency}.png`} alt={currency} title={currency} width={16} height={16} />;
}

// The same amount, in compressed currency (30,946 cxp) or in hyper with the
// rest (483 hxp 34 cxp).
function Shown({ value, currency, hyper, format }) {
  const parts = hyper && hyperParts(value, currency);
  if (!parts) return <>{format(value)}<Unit currency={currency} /></>;
  return (
    <>
      {parts.whole.toLocaleString('en-US')}<Unit currency={parts.unit} />
      {parts.rest > 0 && <> {format(parts.rest)}<Unit currency={currency} /></>}
    </>
  );
}

// An amount of a region's currency (12/29). Tapping it switches between
// compressed and hyper in place (12/30: for the whole card at once, so
// `hyper` and `onToggle` come from it, StonksPage.jsx): the old figure
// rolls up and out as the new one rolls in, both in one grid cell (StonksPage.css; motion's popLayout
// would need an inline <style>, which the CSP blocks). The page's
// MotionConfig keeps only the fade for people who ask for less motion. Under 64 there's nothing to switch, so
// it's plain text.
//   format: formatPrice or formatCount (lib/stonks.js)
function StonkAmount({ value, currency, format, hyper, onToggle }) {
  const parts = hyperParts(value, currency);
  if (!parts) return <span>{format(value)}<Unit currency={currency} /></span>;
  const other = hyper ? currency : parts.unit;
  return (
    <button type="button" className="stonk-amount" onClick={onToggle}>
      <AnimatePresence initial={false}>
        <m.span key={hyper ? 'hyper' : 'plain'} className="stonk-amount__value"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
          <Shown value={value} currency={currency} hyper={hyper} format={format} />
        </m.span>
      </AnimatePresence>
      <span className="visually-hidden">, show in {other}</span>
    </button>
  );
}

export default StonkAmount;
