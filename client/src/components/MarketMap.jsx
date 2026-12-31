import { memo, useState } from 'react';
import { Eye, EyeClosed, Footprints, NotebookPen, SlidersHorizontal } from 'lucide-react';
import { useAccount } from '../lib/account';
import { setMapSetting, useMapSettings } from '../lib/mapSettings';
import { usePlayers } from '../lib/players';
import PlayerHeads from './PlayerHeads';
import { FollowControls, FollowStart } from './FollowMode';
import { plotRect } from '../lib/coordTransform';
import { XAERO_DATE, setMapSource, useMapImage } from '../lib/mapImage';
import { timeAgo } from '../lib/reports';
import { HEAT_SCALE, NO_VISITS_COLOR, heatColor, maxRecent } from '../lib/visits';
import { MAP_CATEGORIES, SCORE_STEPS, displayName, ringColor, statusColor } from '../lib/plots';
import { RANGES, RANGE_TEXT } from '../lib/traffic';
import './MarketMap.css';

// `highlightIds`: the plots that match the search and filters (null = all).
// While searching or filtering (7.34), matches get a circle around the
// square (a bright shade of its status color, the corners touching it) and
// the rest fade out. A shop with an icon shows it in the middle of its
// square, inside a frame of its status color; a guild shop without one
// shows its tag.
// `settingsBeside` (12/29, the Map layout): the settings, the key with
// them, are a panel of their own (MapSettings, placed by App), so there's
// no board under the map and the map takes that room.
// `heatColors` (12/31, Traffic): each plot's heatmap colour (plot id ->
// colour), used in place of the 30-day one when the Mode is Visitors.
// `mode` (Traffic): { value, onChange }, a Mode of its own for the map and
// its settings instead of the saved one.
function MarketMap({ plots, highlightIds, selectedId, onSelectPlot, settingsBeside = false, heatColors = null, mode }) {
  // Shared with the settings panel (lib/mapSettings.js).
  const { squares: showSquares, players: showPlayers, icons: showIcons, colorBy, heatScale } = useMapSettings();
  const { src } = useMapImage();
  const live = usePlayers();
  const { account } = useAccount();
  const shownMode = mode?.value ?? colorBy;
  const heat = shownMode === 'visits';
  const most = heat && !heatColors ? maxRecent(plots) : 0;

  return (
    <div>
      <div className="market-map">
        <img src={src} alt="Market island map" className="market-map__image" />
        {showSquares && plots.map((plot) => {
          const dimmed = highlightIds && !highlightIds.has(plot.id);
          const matched = highlightIds && !dimmed;
          const color = !heat ? statusColor(plot) : heatColors ? heatColors.get(plot.id) : heatColor(plot, most, heatScale);
          return (
            <button
              key={plot.id}
              className={[
                'market-map__plot',
                dimmed && 'market-map__plot--dimmed',
                matched && 'market-map__plot--matched',
                plot.id === selectedId && 'market-map__plot--selected',
              ].filter(Boolean).join(' ')}
              style={{
                ...plotRect(plot.x, plot.z, plot.is_guild),
                '--plot-color': color,
                '--ring-color': ringColor(plot),
              }}
              onClick={() => onSelectPlot(plot)}
              aria-label={`${displayName(plot.shop)} (${plot.id})`}
              title={`${displayName(plot.shop)} (${plot.id})`}
            >
              {/* Icons off (12/23): the bare colours, for reading the heatmap. */}
              {!showIcons ? null : plot.shop?.icon ? (
                <img className="market-map__icon" src={plot.shop.icon} alt="" decoding="async" />
              ) : plot.shop?.guild_name && (
                // Sized to fit by its length (the CSS); the button's label already names the shop.
                <span className="market-map__tag" style={{ '--len': plot.shop.owner.length }} aria-hidden="true">
                  {plot.shop.owner}
                </span>
              )}
            </button>
          );
        })}
        {showPlayers && <PlayerHeads players={live.players} me={account?.name} />}
        {/* Following (12/28): its controls over the map's corner, unless a
            shop page is open (it has its own, pinned). */}
        {!selectedId && <FollowControls place="map" />}
      </div>
      {!settingsBeside && <MapBoard heat={heat} showSquares={showSquares} plots={plots} mode={mode} />}
    </div>
  );
}

// A two-way switch (Xaero | Dynmap, Reports | Visitors): joined buttons that
// say which one is on, in a labelled group. Pick one. An option can carry an
// icon before its word; `compact`: the icons alone, the word as the button's
// name and tooltip (the quick Mode switch by the options button).
function Switch({ label, options, value, onChange, compact = false }) {
  return (
    <div className={`map-board__switch${compact ? ' map-board__switch--compact' : ''}`} role="group" aria-label={label}>
      {options.map(([key, text, Icon]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          aria-label={compact ? text : undefined} title={compact ? text : undefined}>
          {Icon && <Icon size={compact ? 16 : 14} aria-hidden="true" />}
          {!compact && text}
        </button>
      ))}
    </div>
  );
}

// An on/off button (Plot overlay, Shop icons, Players): the switches' look,
// but standing alone, with an open or closed eye, so it reads as "each shown
// or hidden" rather than "pick one".
function Toggle({ on, onClick, disabled, children }) {
  const Icon = on ? Eye : EyeClosed;
  return (
    <button type="button" className="map-board__toggle" aria-pressed={on} onClick={onClick} disabled={disabled}>
      <Icon size={14} aria-hidden="true" />
      {children}
    </button>
  );
}

// The key for the squares' colours (12/23): a scale from one end to the
// other, and the grey that means nothing to show. Reports: the 7 status
// steps (lib/plots.js) as stripes; Visitors: the heatmap's gradient. Both
// the same size, so switching doesn't move anything; it fades in anew (the
// key changes with colorBy).
const STEPS = `linear-gradient(to right, ${SCORE_STEPS.map((s, i) => {
  const from = ((i / SCORE_STEPS.length) * 100).toFixed(2);
  const to = (((i + 1) / SCORE_STEPS.length) * 100).toFixed(2);
  return `${s.fill} ${from}% ${to}%`;
}).join(', ')})`;
const HEAT = `linear-gradient(to right, ${HEAT_SCALE.join(', ')})`;
const MODES = [['status', 'Reports', NotebookPen], ['visits', 'Visitors', Footprints]];
const HEAT_SCALES = [['log', 'Log'], ['sqrt', 'Sqrt'], ['linear', 'Linear']];
// Traffic's ranges (24h ... Lifetime).
const HEAT_RANGES = RANGES.map((key) => [key, RANGE_TEXT[key]]);
const QUIET = MAP_CATEGORIES.find((c) => c.key === 'quiet').color;

const KEYS = {
  heat: ['Less', 'More', HEAT, 'No data', NO_VISITS_COLOR],
  status: ['Inactive', 'Active', STEPS, 'Vacant', QUIET],
};

// A key word that takes the room of the longer of its two versions (the
// other mode's word sits under it, invisible), so switching modes doesn't
// move the scale or the swatch (12/28).
function KeyWord({ word, other, className }) {
  return (
    <span className={`map-board__word ${className}`}>
      <span>{word}</span>
      <span className="map-board__word-room" aria-hidden="true">{other}</span>
    </span>
  );
}

function MapKey({ heat, off }) {
  const [low, high, scale, none, noneColor] = heat ? KEYS.heat : KEYS.status;
  const [otherLow, otherHigh, , otherNone] = heat ? KEYS.status : KEYS.heat;
  return (
    <ul className={`map-board__key${off ? ' map-board__key--off' : ''}`} aria-label="Map key">
      <li>
        <KeyWord word={low} other={otherLow} className="map-board__end map-board__end--low" />
        <span className="map-board__scale" style={{ background: scale }} aria-hidden="true" />
        <span className="visually-hidden"> to </span>
        <KeyWord word={high} other={otherHigh} className="map-board__end" />
      </li>
      <li>
        <span className="map-board__swatch" style={{ background: noneColor }} aria-hidden="true" />
        <KeyWord word={none} other={otherNone} className="map-board__none" />
      </li>
    </ul>
  );
}

// Everything under the map (12/23), as one board: the key and an options
// button on one line, and the options folding open under it (closed by
// default, so the map stays the point). `mode`: Traffic's own Mode
// (MarketMap), or the saved one.
function MapBoard({ heat, showSquares, plots, mode }) {
  const [open, setOpen] = useState(false);
  const { colorBy } = useMapSettings();
  return (
    <div className="map-board">
      <div className="map-board__bar">
        <MapKey key={heat ? 'heat' : 'status'} heat={heat} off={!showSquares} />
        {/* A quick Mode switch, icons only, so it fits beside the button. */}
        <div className="map-board__quick">
          <Switch label="Mode" value={mode?.value ?? colorBy} onChange={mode?.onChange ?? pickColors} options={MODES} compact />
          <button type="button" className="map-board__options" aria-expanded={open} aria-controls="map-options"
            aria-label="Map options" title="Map options" onClick={() => setOpen((o) => !o)}>
            <SlidersHorizontal size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {open && <MapSettings id="map-options" plots={plots} mode={mode} />}
    </div>
  );
}

const pickColors = (next) => setMapSetting('colorBy', next);

// The map's settings (12/23), who's online last among them. Folded open
// under the map, or (12/29, the Map layout) on their own with the map's key
// above them (`withKey`), looking the same as the fold-out, named for
// screen readers. Reads and changes the shared settings
// (lib/mapSettings.js), so either place updates the map.
export function MapSettings({ id, plots, withKey = false, mode }) {
  const { squares: showSquares, players: showPlayers, icons: showIcons, colorBy: savedMode, heatScale, range } = useMapSettings();
  // Traffic's own Mode, or the saved one.
  const colorBy = mode?.value ?? savedMode;
  const onMode = mode?.onChange ?? pickColors;
  const { showing, dynmap } = useMapImage();
  const live = usePlayers();
  const me = useAccount().account?.name;
  const panel = (
    <div className="map-board__panel" id={id}>
      <span className="map-board__label">Mode</span>
      <div className="map-board__control">
        <Switch label="Color squares by" value={colorBy} onChange={onMode}
          options={MODES} />
        {/* What the colours mean (12/24), on its own line under the switch. */}
        <span className="map-board__note map-board__note--line">
          {colorBy === 'visits'
            ? 'Plot overlay squares are colored based on Dynmap data fetched twice a minute'
            : 'Plot overlay squares are colored based on player reported shop activity'}
        </span>
      </div>
      {/* The heatmap's range and scale (12/31), whenever the squares are
          one. The range is Traffic's too (App). */}
      {colorBy === 'visits' && (
        <>
          <span className="map-board__label">Range</span>
          <div className="map-board__control">
            <Switch label="Heatmap range" value={range} onChange={(v) => setMapSetting('range', v)}
              options={HEAT_RANGES} />
          </div>
          <span className="map-board__label">Heatmap</span>
          <div className="map-board__control">
            <Switch label="Heatmap scale" value={heatScale} onChange={(v) => setMapSetting('heatScale', v)}
              options={HEAT_SCALES} />
          </div>
        </>
      )}
      <span className="map-board__label" id={`${id}-show`}>Show</span>
      <div className="map-board__control map-board__toggles" role="group" aria-labelledby={`${id}-show`}>
        <Toggle on={showSquares} onClick={() => setMapSetting('squares', !showSquares)}>Plot overlay</Toggle>
        {/* Nothing to hide with the overlay off. */}
        <Toggle on={showIcons && showSquares} onClick={() => setMapSetting('icons', !showIcons)}
          disabled={!showSquares}>Shop icons</Toggle>
        {live.at && <Toggle on={showPlayers} onClick={() => setMapSetting('players', !showPlayers)}>Players</Toggle>}
      </div>
      <span className="map-board__label">Image</span>
      <div className="map-board__control">
        {/* Xaero | Dynmap only once there's a Dynmap image. */}
        {dynmap && <Switch label="Map image" value={showing} onChange={setMapSource}
          options={[['xaero', 'Xaero'], ['dynmap', 'Dynmap']]} />}
        <span className="map-board__note">
          {showing === 'dynmap' ? `Dynmap image updated ${timeAgo(dynmap.checked_at)}`
            : `Xaero image updated ${timeAgo(XAERO_DATE)}`}
        </span>
      </div>
      {/* Who's on the island: the heads' names, for touch screens and
          screen readers (the heads are hidden from both). Once Dynmap has
          answered. */}
      {live.at && (
        <>
          <span className="map-board__label" id={`${id}-online`}>Online</span>
          <div className="map-board__control map-board__online">
            {live.players.length ? (
              <ul aria-labelledby={`${id}-online`}>{live.players.map((p) => <li key={p.name}>{p.name}</li>)}</ul>
            ) : <span>None</span>}
          </div>
          {/* Follow mode (12/24): for a signed-in player with a linked name. */}
          {me && (
            <>
              <span className="map-board__label">Follow</span>
              <div className="map-board__control map-board__toggles">
                <FollowStart name={me} players={live.players} plots={plots} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
  if (!withKey) return panel;
  return (
    <section className="map-board map-settings" aria-label="Map settings">
      <MapKey key={colorBy} heat={colorBy === 'visits'} off={!showSquares} />
      {panel}
    </section>
  );
}

// memo: skipped when its props haven't changed (App, while typing a search).
export default memo(MarketMap);
