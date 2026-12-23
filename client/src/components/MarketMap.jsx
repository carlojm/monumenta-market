import { memo, useState } from 'react';
import { Eye, EyeOff, Users } from 'lucide-react';
import { useAccount } from '../lib/account';
import { usePlayers } from '../lib/players';
import PlayerHeads from './PlayerHeads';
import { plotRect } from '../lib/coordTransform';
import { setMapSource, useMapImage } from '../lib/mapImage';
import { timeAgo } from '../lib/reports';
import { HEAT_SCALE, NO_VISITS_COLOR, heatColor, maxRecent } from '../lib/visits';
import { displayName, ringColor, statusColor, MAP_CATEGORIES } from '../lib/plots';
import './MarketMap.css';

// Remembered per browser, so someone who prefers the plain map keeps it.
const OVERLAY_KEY = 'map_overlay';
const PLAYERS_KEY = 'map_players'; // the players' heads (12/23), on by default
const COLORS_KEY = 'map_colors'; // 'visits' for the heatmap (12/23); status otherwise

function readColors() {
  try {
    return localStorage.getItem(COLORS_KEY) === 'visits' ? 'visits' : 'status';
  } catch {
    return 'status';
  }
}

function readSetting(key) {
  try {
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}

function saveSetting(key, on) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // storage blocked: the setting just won't be remembered
  }
}

// `highlightIds`: the plots that match the search and filters (null = all).
// While searching or filtering (7.34), matches get a circle around the
// square (a bright shade of its status color, the corners touching it) and
// the rest fade out. A shop with an icon shows it in the middle of its
// square, inside a frame of its status color; a guild shop without one
// shows its tag.
function MarketMap({ plots, highlightIds, selectedId, onSelectPlot }) {
  const [showSquares, setShowSquares] = useState(() => readSetting(OVERLAY_KEY));
  const [showPlayers, setShowPlayers] = useState(() => readSetting(PLAYERS_KEY));
  const { src, showing, dynmap } = useMapImage();
  const live = usePlayers();
  const { account } = useAccount();
  const [colorBy, setColorBy] = useState(readColors);
  const heat = colorBy === 'visits';
  const most = heat ? maxRecent(plots) : 0;
  const pickColors = (next) => {
    setColorBy(next);
    try {
      localStorage.setItem(COLORS_KEY, next);
    } catch {
      // storage blocked: the pick just won't be remembered
    }
  };

  const toggleSquares = () => {
    setShowSquares(!showSquares);
    saveSetting(OVERLAY_KEY, !showSquares);
  };
  const togglePlayers = () => {
    setShowPlayers(!showPlayers);
    saveSetting(PLAYERS_KEY, !showPlayers);
  };

  return (
    <div>
      <div className="market-map">
        <img src={src} alt="Market island map" className="market-map__image" />
        {showSquares && plots.map((plot) => {
          const dimmed = highlightIds && !highlightIds.has(plot.id);
          const matched = highlightIds && !dimmed;
          const color = heat ? heatColor(plot, most) : statusColor(plot);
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
              {plot.shop?.icon ? (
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
      </div>
      <ul className={`market-map__legend${showSquares ? '' : ' market-map__legend--off'}`}>
        {heat ? (
          // The heatmap's key: fewer to more visitors in the last 30 days.
          <>
            <li className="market-map__legend-item">
              Fewer
              <span className="market-map__heat" style={{ background: `linear-gradient(to right, ${HEAT_SCALE.join(', ')})` }} />
              More
            </li>
            <li className="market-map__legend-item">
              <span className="market-map__swatch" style={{ background: NO_VISITS_COLOR }} />
              No visitors
            </li>
          </>
        ) : MAP_CATEGORIES.map((c) => (
          <li key={c.key} className="market-map__legend-item">
            <span className="market-map__swatch" style={{ background: c.color }} />
            {c.label}
          </li>
        ))}
        <li>
          {/* "Hide" / "Show" (12/21: short, so it stays on the legend's row);
              screen readers hear "Hide squares" / "Show squares". The label
              says the state, so no aria-pressed as well. */}
          <button type="button" className="market-map__toggle" onClick={toggleSquares}>
            {showSquares ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            {showSquares ? 'Hide' : 'Show'}<span className="visually-hidden"> squares</span>
          </button>
        </li>
        {live.at && (
          <li>
            {/* Players' heads (12/23): "Hide players" in full, since a bare
                "Hide" beside the squares' one would be ambiguous. */}
            <button type="button" className="market-map__toggle" onClick={togglePlayers}>
              <Users size={14} aria-hidden="true" />
              {showPlayers ? 'Hide players' : 'Show players'}
            </button>
          </li>
        )}
      </ul>
      {/* Who's on the island (12/23): the heads' names, for touch screens and
          screen readers (the heads themselves are hidden from both). Only once
          Dynmap has answered. */}
      {live.at && (
        <details className="market-map__players">
          <summary>Players on the island ({live.players.length})</summary>
          {live.players.length ? (
            <ul>{live.players.map((p) => <li key={p.name}>{p.name}</li>)}</ul>
          ) : <p>Nobody on the island right now.</p>}
          <p className="market-map__players-note">Updates live from Dynmap</p>
        </details>
      )}
      <div className="market-map__source">
        {/* Square colours (12/23): status, or the heatmap of visitors in the
            last 30 days. Here until it finds a better home. */}
        <div className="market-map__switch" role="group" aria-label="Color squares by">
          {[['status', 'Status'], ['visits', 'Visitors']].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={colorBy === key} onClick={() => pickColors(key)}>{label}</button>
          ))}
        </div>
        {/* Xaero | Dynmap (12/23, while testing the Dynmap image): only once
            there is one. Under Dynmap, how fresh it is. */}
        {dynmap && (
          <div className="market-map__switch" role="group" aria-label="Map image">
            {[['xaero', 'Xaero'], ['dynmap', 'Dynmap']].map(([key, label]) => (
              <button key={key} type="button" aria-pressed={showing === key} onClick={() => setMapSource(key)}>{label}</button>
            ))}
          </div>
        )}
        {dynmap && showing === 'dynmap' && <span>Dynmap image, updated {timeAgo(dynmap.checked_at)}</span>}
      </div>
    </div>
  );
}

// memo: skipped when its props haven't changed (App, while typing a search).
export default memo(MarketMap);
