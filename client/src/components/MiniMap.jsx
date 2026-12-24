import { useCallback, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { MAP_SIZE, blockOffset, plotCenter, plotRect } from '../lib/coordTransform';
import { useAccount } from '../lib/account';
import { useMapImage } from '../lib/mapImage';
import { boostPlayers, usePlayers } from '../lib/players';
import PlayerHeads from './PlayerHeads';
import { displayName, ringColor, statusColor } from '../lib/plots';
import './MiniMap.css';

const SUPPORTS_CLOSEDBY = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

// How many blocks across the mini-map shows: the plot and its neighbors.
const VIEW_BLOCKS = 45;

// Players on the island, in the popup's whole-island view (12/23): always
// shown there, since Locate is for finding your way. When you're on the
// island, a line runs from you to the shop's circle, in its colour.
function LivePlayers({ here }) {
  const live = usePlayers();
  const { account } = useAccount();
  const mine = account?.name?.toLowerCase();
  const me = mine && live.players.find((p) => p.name.toLowerCase() === mine);
  return (
    <>
      {me && <Route from={blockOffset(me.x, me.z)} to={plotCenter(here.x, here.z, here.is_guild)} plot={here} />}
      <PlayerHeads players={live.players} me={account?.name} />
    </>
  );
}

// The circle around the shop in the whole-island view, in blocks from the
// plot's centre to its outside: about the same for both sizes of plot
// (12/23: twice the plot was far too big round a guild plot). Placed on the
// map in blocks, like the squares, so the line below meets it exactly.
const ringRadius = (plot) => (plot.is_guild ? 17 : 14);
function Ring({ plot }) {
  const c = plotCenter(plot.x, plot.z, plot.is_guild);
  const r = ringRadius(plot);
  return (
    <span className="mini-map__ring" style={{
      left: `${((c.x - r) / MAP_SIZE.width) * 100}%`,
      top: `${((c.z - r) / MAP_SIZE.height) * 100}%`,
      width: `${((2 * r) / MAP_SIZE.width) * 100}%`,
      height: `${((2 * r) / MAP_SIZE.height) * 100}%`,
      '--ring-color': ringColor(plot),
    }} />
  );
}

// The line from you to the shop (in blocks, over the whole map): from your
// pin's tip to the outside of the shop's circle. Both are drawn over the
// line (MiniMap.css), so its rounded ends tuck under them and it joins
// both. Nothing when you're inside the circle.
function Route({ from, to, plot }) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const radius = ringRadius(plot);
  if (length <= radius) return null;
  const a = from;
  const b = { x: from.x + (dx / length) * (length - radius), z: from.z + (dz / length) * (length - radius) };
  return (
    <svg className="mini-map__route" viewBox={`0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`} preserveAspectRatio="none"
      aria-hidden="true">
      <line x1={a.x} y1={a.z} x2={b.x} y2={b.z} className="mini-map__route-edge" />
      <line x1={a.x} y1={a.z} x2={b.x} y2={b.z} className="mini-map__route-line" style={{ stroke: ringColor(plot) }} />
    </svg>
  );
}

// The island map with every plot's square in its status color, and a circle
// around `here` (the plot being looked at). `crop`: only the blocks around
// it, centered on it (the mini-map); otherwise the whole island.
function MapView({ plots, here, crop = false }) {
  const { src } = useMapImage();
  let style;
  if (crop) {
    // The whole map, scaled so VIEW_BLOCKS fill the box, moved so the plot
    // is in the middle.
    const c = plotCenter(here.x, here.z, here.is_guild);
    style = {
      width: `${(MAP_SIZE.width / VIEW_BLOCKS) * 100}%`,
      height: `${(MAP_SIZE.height / VIEW_BLOCKS) * 100}%`,
      left: `${50 - (c.x / VIEW_BLOCKS) * 100}%`,
      top: `${50 - (c.z / VIEW_BLOCKS) * 100}%`,
    };
  }
  return (
    <div className={`mini-map__map${crop ? ' mini-map__map--crop' : ''}`} style={style}>
      <img src={src} alt="" className="mini-map__image" />
      {plots.map((p) => (
        <span key={p.id} className={`mini-map__plot${p.id === here.id ? ' mini-map__plot--here' : ''}`}
          style={{ ...plotRect(p.x, p.z, p.is_guild), '--plot-color': statusColor(p), '--ring-color': ringColor(p) }} />
      ))}
      {!crop && <Ring plot={here} />}
      {!crop && <LivePlayers here={here} />}
    </div>
  );
}

// The phone card's mini-map (12/21): the plot and its surroundings, beside
// the shop's icon. Tapping it opens the whole island in a popup, with the
// same circle (later: where you are, from Dynmap).
function MiniMap({ plot, plots }) {
  const [open, setOpen] = useState(false);
  const name = displayName(plot.shop);
  // A ref callback: shows the popup as a modal when it appears.
  const popupMounted = useCallback((dialog) => { dialog?.showModal(); }, []);
  // A tap outside closes it. closedby="any" does that where it's supported;
  // elsewhere (Safari) a click on the dialog itself but outside its box
  // landed on the backdrop.
  const closeOnBackdrop = (e) => {
    if (SUPPORTS_CLOSEDBY || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close();
  };
  return (
    <>
      {/* Opening it reads players every 3 seconds for the next 30 (12/23). */}
      <button type="button" className="mini-map" onClick={() => { setOpen(true); boostPlayers(); }} aria-label={`Locate ${name} on the map`}
        title="Locate on the map">
        <MapView plots={plots} here={plot} crop />
        <span className="mini-map__expand" aria-hidden="true"><Maximize2 size={12} /></span>
      </button>
      {open && (
        <dialog ref={popupMounted} className="mini-map__popup" aria-label={`${name} on the map`} closedby="any"
          onClose={() => setOpen(false)} onClick={closeOnBackdrop}>
          <div className="mini-map__popup-head">
            <span className="mini-map__popup-title">
              <strong>{name}</strong>
              <span className="mini-map__popup-where">{plot.id} at {plot.x}, {plot.z}</span>
            </span>
            <button type="button" className="plot-detail__icon-button" aria-label="Close" title="Close"
              onClick={(e) => e.currentTarget.closest('dialog').close()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="mini-map__whole">
            <MapView plots={plots} here={plot} />
          </div>
        </dialog>
      )}
    </>
  );
}

export default MiniMap;
