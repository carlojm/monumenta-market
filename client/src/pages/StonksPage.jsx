import { useDeferredValue, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ChevronRight, Palette, Search } from 'lucide-react';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'motion/react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import PageTitle from '../components/PageTitle';
import StonkPlot from '../components/StonkPlot';
import StonkAmount, { Unit } from '../components/StonkAmount';
import { ChartToggle as Toggle } from '../components/ChartToggle';
import { SLIDE } from '../lib/chartMotion';
import { useResource } from '../lib/resource';
import { DESKTOP_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import {
  CUSTOM, DEFAULT_RANGE, RANGES, SIZES, chartResource, customRange, dateKey, formatChange, formatCount, formatPrice, itemLabel, sizeFits, stonksResource,
} from '../lib/stonks';
import './StonksPage.css';

// The picker's groups, in this order (each item's place within its group
// is server/data/stonk-items.json's `order`). Synthetics (Indexes and
// spreads) wait for a later version: StonkCo's recipes are still rough.
const ALL = 'All';
const GROUPS = ['Currencies', 'Currency exchange', 'Materials', 'Delve materials', 'Fragments', 'Hunts', 'Consumables', 'Other'];

// What a volume is counted in: the currency of the item's barrel. An
// exchange view's volume is its source item's, in a currency we don't know.
const volumeUnit = (item) => (item.group === 'Currency exchange' ? null : item.currency);

// An item's sprite, drawn at 2x its 16px pixels. Beside its name, so alt="".
// The list's (lazy) download as they scroll into view, not all 120 at once
// ahead of the chart's data.
function ItemIcon({ item, size, lazy = false }) {
  if (!item.icon) return <span className="stonks__icon" aria-hidden="true" />;
  return (
    <img className="stonks__icon" src={`/stonk-icons/${item.icon}`} alt="" width={size} height={size}
      loading={lazy ? 'lazy' : undefined} decoding="async" />
  );
}
const START = 'P-gold';

// When the newest trades are from: "Dec 22, 2026".
const updatedText = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const DAY = 86400;

// A range as screen readers hear it in the charts' summaries: "30d", or a
// custom one's dates ("Nov 1, 2026 to Dec 1, 2026").
const dayText = (key) => new Date(`${key}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const rangeText = (range) => (range.custom ? `${dayText(range.from)} to ${dayText(range.to)}` : range.key);

// A custom range's two dates, between the item's first trade and the newest.
// The fields aren't tied to the address while typing (a year typed digit by
// digit passes through 0002, 0020...): a date is only used once it's whole,
// in bounds, and not past the other one.
function CustomDates({ range, first, last, setOption }) {
  const pick = (end) => (e) => {
    const value = e.target.value;
    const from = end === 'from' ? value : range.from;
    const to = end === 'to' ? value : range.to;
    if (value && from >= first && to <= last && from <= to) setOption({ from, to, size: null });
  };
  return (
    <div className="stonks__dates">
      <input type="date" aria-label="From" defaultValue={range.from} min={first} max={range.to} onChange={pick('from')} />
      <input type="date" aria-label="To" defaultValue={range.to} min={range.from} max={last} onChange={pick('to')} />
    </div>
  );
}

// A price change with what it compares to ("+3.2% vs yesterday"), or
// nothing when there's no earlier price.
function Change({ value, than }) {
  const text = formatChange(value);
  return text && <span className="stonks__change">{text} vs {than}</span>;
}

// The candles' and volume bars' colors (1/1): gold and copper, the site's
// own, or green and red, for those used to them from other charts. The
// palette button under the chart steps through them. A link's own
// (?colors=green) comes first, so a shared chart looks the same; without
// one, the last one picked in this browser. Gold, the default, stays out of
// the address, like the other options. Down candles stay hollow and sold bars below the line
// in both, so neither rests on color alone.
const SCHEMES = [
  { key: 'gold', text: 'gold and copper' },
  { key: 'green', text: 'green and red' },
];
const SCHEME_KEY = 'stonk_colors';

function readScheme() {
  try {
    return SCHEMES.find((s) => s.key === localStorage.getItem(SCHEME_KEY)) ?? SCHEMES[0];
  } catch {
    return SCHEMES[0]; // storage blocked: the default
  }
}

// The picked item: its price and week, the chart's options, the chart, and
// a way to the shops selling it.
function ItemChart({ item, asOf, range, size, candles, colors, setOption }) {
  const { data, error } = useResource(chartResource(item.name, size, range));
  // While a new chart loads, the last one stays up (so the new one can
  // sweep in over it, StonkPlot), its candle size going with it. Kept in
  // state, updated as each chart arrives: React's "adjusting state while
  // rendering" pattern, no effect needed.
  const [lastChart, setLastChart] = useState(data);
  if (data && data !== lastChart) setLastChart(data);
  const chart = data ?? lastChart;
  const label = itemLabel(item);
  // Compressed or hyper (12/30): tapping either amount switches both, and
  // the hover card's numbers with them. Kept when another item is picked.
  const [hyper, setHyper] = useState(false);
  const toggleHyper = () => setHyper((h) => !h);
  const [saved, setSaved] = useState(readScheme);
  const scheme = SCHEMES.find((s) => s.key === colors) ?? saved;
  const nextScheme = () => {
    const next = SCHEMES[(SCHEMES.indexOf(scheme) + 1) % SCHEMES.length];
    setSaved(next);
    setOption({ colors: next === SCHEMES[0] ? null : next.key });
    try {
      localStorage.setItem(SCHEME_KEY, next.key);
    } catch {
      // storage blocked: kept for this visit only
    }
  };
  const seconds = SIZES.find((s) => s.key === (chart?.interval ?? size)).seconds;
  // Custom starts as the window already shown, to change from there.
  const pickRange = (key) => {
    if (key !== CUSTOM) return setOption({ range: key, size: null, from: null, to: null });
    if (range.custom) return undefined;
    const from = range.days ? dateKey(asOf - range.days * DAY) : dateKey(item.first_trade_at);
    return setOption({ range: CUSTOM, from, to: dateKey(asOf), size: null });
  };
  const points = chart?.points ?? [];
  const traded = points.some((p) => p.n > 0);
  const low = Math.min(...points.map((p) => p.l));
  const high = Math.max(...points.map((p) => p.h));
  const summary = points.length
    ? `${label} price${item.currency ? ` in ${item.currency}` : ''}, ${rangeText(range)}, ${size} candles: from ${formatPrice(points[0].o)} to ${formatPrice(points.at(-1).c)}, `
      + `between ${formatPrice(low)} and ${formatPrice(high)}`
    : '';
  const bought = points.reduce((n, p) => n + p.buy, 0);
  const sold = points.reduce((n, p) => n + p.sell, 0);
  const volumeSummary = `Volume, ${rangeText(range)}: bought ${formatCount(bought)}, sold ${formatCount(sold)}`;

  return (
    <section className={`stonks__chart stonks__chart--${scheme.key}`} aria-labelledby="stonks-item">
      <div className="stonks__head">
        <h3 id="stonks-item">
          <ItemIcon item={item} size={32} />
          {label}
        </h3>
        {/* The market, searching for the item, like the lander's "try" chips.
            An exchange view isn't an item: its search is the shops' tag. */}
        <Link className="stonks__directory" to="/market" state={{ search: item.group === 'Currency exchange' ? item.tags[0] : label, layout: 'list' }}>
          Search the directory
        </Link>
      </div>

      {/* The price leads, a step larger, with its changes beside it. */}
      <dl className="stonks__stats">
        <div className="stonks__stat-price">
          <dt>Fair Stonk Price</dt>
          <dd>
            <span className="stonks__price-now">
              <StonkAmount key={item.name} value={item.price} currency={item.currency} format={formatPrice} hyper={hyper}
                onToggle={toggleHyper} />
            </span>
            {/* Together, so on a phone they wrap under the price as a pair. */}
            <span className="stonks__changes">
              <Change value={item.change_7d} than="last week" />
              <Change value={item.change_30d} than="last month" />
            </span>
          </dd>
        </div>
        <div><dt>Trades this week</dt><dd>{formatCount(item.trades_7d)}</dd></div>
        <div><dt>Volume this week</dt><dd>
          <StonkAmount key={item.name} value={item.volume_7d} currency={volumeUnit(item)} format={formatCount} hyper={hyper}
            onToggle={toggleHyper} />
        </dd></div>
      </dl>

      <div className="stonks__options">
        <Toggle label="Range" options={[...RANGES, { key: CUSTOM, text: 'Custom' }]} value={range.key} onChange={pickRange} />
        <div className="stonks__option">
          <span id="stonks-size" className="stonks__muted">Candle size</span>
          <Toggle labelId="stonks-size" value={size} onChange={(key) => setOption({ size: key })}
            options={SIZES.map((s) => ({ key: s.key, disabled: !sizeFits(s.key, range, item) }))} />
        </div>
        <Toggle label="Chart style" value={candles ? 'candles' : 'line'} onChange={(key) => setOption({ style: key === 'candles' ? null : key })}
          options={[{ key: 'candles', text: 'Candles' }, { key: 'line', text: 'Line' }]} />
      </div>

      {/* The date row opens and closes rather than pushing the chart down at
          once, the card's 16px gap opening with it (the margins). Its 4px of
          padding, taken back by the margins once open, keeps the fields'
          focus rings inside the clipped box (StonksPage.css). */}
      <AnimatePresence initial={false}>
        {range.custom && (
          <m.div key="dates" className="stonks__dates-wrap"
            initial={{ height: 0, opacity: 0, marginTop: -16, marginBottom: 0 }}
            animate={{ height: 'auto', opacity: 1, marginTop: -4, marginBottom: -4 }}
            exit={{ height: 0, opacity: 0, marginTop: -16, marginBottom: 0 }} transition={SLIDE}>
            <CustomDates key={item.name} range={range} first={dateKey(item.first_trade_at)} last={dateKey(asOf)} setOption={setOption} />
          </m.div>
        )}
      </AnimatePresence>

      {error && <p className="stonks__empty">{error}</p>}
      {!error && data && !traded && <p className="stonks__empty">No trades in this range</p>}
      {!error && chart && traded && (
        <StonkPlot points={points} seconds={seconds} candles={candles} label={summary} volumeLabel={volumeSummary}
          unit={item.currency} volumeUnit={volumeUnit(item)} hyper={hyper} />
      )}
      {!error && !chart && <div className="stonk-plot-box" />}

      {/* What the colors mean, the colors' button, and where the numbers
          come from. */}
      <div className="stonks__foot">
        <div className="stonks__key">
          <ul className="stonks__legend" aria-hidden="true">
            <li className="stonks__legend-bought">Bought</li>
            <li className="stonks__legend-sold">Sold</li>
            {candles && <li className="stonks__legend-quiet">No trades</li>}
          </ul>
          <button type="button" className="stonks__colors" onClick={nextScheme}
            aria-label={`Colors: ${scheme.text}`} title={`Colors: ${scheme.text}`}>
            <Palette size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {asOf && <span className="stonks__muted">Last updated {updatedText(asOf)}</span>}
      </div>
    </section>
  );
}

// Every item, a category at a time, with a search box over every category
// (1/1: on phones, all at once meant scrolling all the way back up after a
// pick). On desktop, All comes first and is where it starts: every item,
// scrolling in its card beside the chart. Each is a link (/stonks/:name),
// so a chart can be shared and Back returns to the last one; the chart's
// options come along in the link.
function Picker({ items, picked }) {
  const location = useLocation();
  const [query, setQuery] = useState('');
  // The category picked, or (null) where it starts: All on desktop, the
  // shown item's own on phones (which have no All).
  const [chosen, setChosen] = useState(null);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const search = useDeferredValue(query.trim().toLowerCase());
  const matches = (item) => [item.name, item.full ?? '', ...item.tags].some((text) => text.toLowerCase().includes(search));
  const groups = GROUPS.filter((group) => items.some((item) => item.group === group));
  const chips = isDesktop ? [ALL, ...groups] : groups;
  const current = chips.includes(chosen) ? chosen : isDesktop ? ALL : picked.group;
  // Searching, or All: every category (the matches), under their names.
  const every = search || current === ALL;
  const shown = every
    ? groups.map((group) => [group, items.filter((item) => item.group === group && (!search || matches(item)))]).filter(([, list]) => list.length)
    : [[current, items.filter((item) => item.group === current)]];
  const pickGroup = (group) => {
    setChosen(group);
    setQuery('');
  };
  // A pick from a search: the chips go back to where they start, which
  // has the item (All, or its category). On a phone the list is under the chart, so the chart comes
  // back into view if it's scrolled off the top.
  const onPick = () => {
    if (search) setChosen(null);
    const chart = document.querySelector('.stonks__chart');
    if (chart && chart.getBoundingClientRect().top < 0) {
      chart.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };

  return (
    <nav className="stonks__picker" aria-label="Items">
      <label className="stonks__search">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="visually-hidden">Search items</span>
        <input type="search" value={query} placeholder="Search items" onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="stonks__groups" role="group" aria-label="Category">
        {chips.map((group) => (
          <button key={group} type="button" aria-pressed={!search && group === current} onClick={() => pickGroup(group)}>
            {group}
          </button>
        ))}
      </div>
      <div className="stonks__list">
        {!shown.length && <p className="stonks__muted stonks__none">No items found</p>}
        {shown.map(([group, list]) => (
          <section key={group} className="stonks__group" aria-label={group}>
            {every && <h3 className="stonks__group-name" aria-hidden="true">{group}</h3>}
            <ul>
              {list.map((item) => (
                <li key={item.name}>
                  <Link to={{ pathname: `/stonks/${encodeURIComponent(item.name)}`, search: location.search }}
                    aria-current={item.name === picked.name ? 'page' : undefined} className="stonks__item" onClick={onPick}>
                    <ItemIcon item={item} size={24} lazy />
                    <span className="stonks__item-name">{itemLabel(item)}</span>
                    <span className="stonks__item-price">{formatPrice(item.price)}<Unit currency={item.currency} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}

// The Stonks page (12/29): StonkCo's prices for every item they trade.
// The picked item is in the address (/stonks/P-gold), with the chart's
// options (?range=90d&size=8h&style=line&colors=green, or range=custom&from=…&to=…),
// so a chart can be shared.
function StonksPage() {
  const { data, error } = useResource(stonksResource);
  const { name } = useParams();
  const [params, setParams] = useSearchParams();
  const items = (data?.items ?? []).filter((item) => !item.synthetic).sort((a, b) => a.order - b.order);
  // With none picked (or an unknown one), Pulsating Gold, like the lander's
  // chart.
  const picked = items.find((item) => item.name === name) ?? items.find((item) => item.name === START) ?? items[0];

  // A custom range with missing or backwards dates falls back to 30d.
  const range = (params.get('range') === CUSTOM && customRange(params.get('from'), params.get('to')))
    || RANGES.find((r) => r.key === params.get('range')) || RANGES.find((r) => r.key === DEFAULT_RANGE);
  const fits = (key) => SIZES.some((s) => s.key === key) && picked && sizeFits(key, range, picked);
  const size = [params.get('size'), range.size, ...SIZES.map((s) => s.key)].find(fits) ?? range.size;
  // Candles unless the link says line (1/1, StonkCo's pick; older links'
  // style=candles still reads the same).
  const candles = params.get('style') !== 'line';
  // Options are kept in the address without adding to the history.
  const setOption = (changes) => setParams((next) => {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    return next;
  }, { replace: true });

  // LazyMotion: motion's features download separately (lib/motionFeatures.js,
  // shared with the lander). MotionConfig: animations follow the system's
  // reduce-motion setting.
  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
    <div className="page">
      <PageTitle name="Stonks" />
      <Navbar />
      <main className="stonks">
        <div className="stonks__intro">
          <h2>StonkCo Stonk Charts</h2>
          <p className="stonks__muted">
            These prices are derived from StonkCo's transaction data. TCL processes their shop logs daily and these graphs
            come directly from those transactions. Hover or tap to see info at a given time. Use arrow keys to fine scrub
            through time.
          </p>
          {/* The details, folded away (1/1): open either to read it. */}
          <div className="stonks__notes">
            <details className="stonks__note fold">
              <summary><ChevronRight size={16} aria-hidden="true" />Fair Stonk Price</summary>
              <ul>
                <li>Stonk barrels have buy/sell in set increments, so how does this chart show a decimal price?</li>
                <li>Fair Stonk Price uses the ratio of currency to materials in the active barrel.</li>
                <li>
                  If the active barrel is running low on materials, then the price is closer to the barrel above it. If
                  the active barrel is running low on currency, then the price is closer to the barrel below it.
                </li>
              </ul>
            </details>
            <details className="stonks__note fold">
              <summary><ChevronRight size={16} aria-hidden="true" />Notes on these graphs</summary>
              <ul>
                <li>The big graph shows price over time and the small graph below it shows trade volume.</li>
                <li>The data measures volume in currency moved, not materials moved. This may change in the future to show both.</li>
                <li>
                  Large price jumps may be the result of a player making a correct transaction but in the wrong barrel,
                  which are still in the data as valid trades.
                </li>
                <li>Data may not be 100% accurate. Transactions may be missing from TCL's data.</li>
              </ul>
            </details>
          </div>
        </div>
        {error && <p className="stonks__empty">{error}</p>}
        {picked && (
          <div className="stonks__layout">
            <ItemChart item={picked} asOf={data.as_of} range={range} size={size} candles={candles} colors={params.get('colors')} setOption={setOption} />
            <Picker items={items} picked={picked} />
          </div>
        )}
      </main>
      <Footer />
    </div>
    </MotionConfig>
    </LazyMotion>
  );
}

const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);

export default StonksPage;
