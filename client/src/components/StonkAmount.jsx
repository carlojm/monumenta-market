import { useState } from 'react';
import { AnimatePresence, m } from 'motion/react';

// Each region's compressed currency, and its hyper form (worth 64).
const HYPER = { cxp: 'hxp', ccs: 'hcs', ar: 'har' };
const PER_HYPER = 64;

// A currency, as its own 16px sprite; screen readers hear the abbreviation.
export function Unit({ currency }) {
  if (!currency) return null;
  return <img className="stonks__unit" src={`/stonk-icons/currency-${currency}.png`} alt={currency} title={currency} width={16} height={16} />;
}

// The same amount, in compressed currency (30,946 cxp) or in hyper with the
// rest (483 hxp 34 cxp). Rest under a hundredth is left off.
function Shown({ value, currency, hyper, format }) {
  if (!hyper) return <>{format(value)}<Unit currency={currency} /></>;
  const whole = Math.floor(value / PER_HYPER);
  const rest = value - whole * PER_HYPER;
  return (
    <>
      {whole.toLocaleString('en-US')}<Unit currency={HYPER[currency]} />
      {rest >= 0.005 && <> {format(rest)}<Unit currency={currency} /></>}
    </>
  );
}

// An amount of a region's currency (12/29). Tapping it switches between
// compressed and hyper in place: the old figure rolls up and out as the new
// one rolls in, both in one grid cell (StonksPage.css; motion's popLayout
// would need an inline <style>, which the CSP blocks). The page's
// MotionConfig keeps only the fade for people who ask for less motion. Under 64 there's nothing to switch, so
// it's plain text.
//   format: formatPrice or formatCount (lib/stonks.js)
function StonkAmount({ value, currency, format }) {
  const [hyper, setHyper] = useState(false);
  if (!HYPER[currency] || value < PER_HYPER) return <span>{format(value)}<Unit currency={currency} /></span>;
  const other = hyper ? currency : HYPER[currency];
  return (
    <button type="button" className="stonk-amount" onClick={() => setHyper(!hyper)}>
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
