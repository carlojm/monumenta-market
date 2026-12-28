import { useNavigate } from 'react-router-dom';
import { LocateFixed, RefreshCw, Store } from 'lucide-react';
import { endFollow, findMe, openShopHere, plotHere, refreshFollow, startFollow, useFollow } from '../lib/follow';
import './FollowMode.css';

// Follow mode's controls (12/24, lib/follow.js).

// While following: a refresh that reads your position now (then rests for
// 15 seconds) and End follow, side by side in the heatmap's gold. `place`:
// 'page', pinned over the top left of a shop page while it scrolls; 'map'
// (12/28), over the top left of the big map, so it shows with the options
// closed; otherwise in the map options.
export function FollowControls({ place }) {
  const { following, cooling } = useFollow();
  if (!following) return null;
  const controls = (
    <div className="follow-controls">
      <button type="button" className="follow-controls__refresh" onClick={refreshFollow} disabled={cooling}
        aria-label="Fetch my position now" title="Fetch my position now">
        <RefreshCw size={16} aria-hidden="true" />
      </button>
      <button type="button" className="follow-controls__end" onClick={endFollow}>End follow</button>
    </div>
  );
  if (place === 'page') return <div className="follow-controls__pin">{controls}</div>;
  if (place === 'map') return <div className="follow-controls__map">{controls}</div>;
  return controls;
}

// In the map options, under Online: Start Follow Mode, for a signed-in
// player with a linked name, greyed out until they're on the island; and
// Open Shop I'm In (12/24), once, greyed out unless they're standing in a
// plot. While following, the controls instead. `name`: theirs; `players`:
// the live list.
export function FollowStart({ name, players, plots }) {
  const navigate = useNavigate();
  const { following } = useFollow();
  if (following) return <FollowControls />;
  const here = !!findMe(players, name);
  const inPlot = !!plotHere(players, name, plots);
  return (
    <>
      <button type="button" className="map-board__toggle" disabled={!here} aria-describedby="follow-start-note"
        onClick={() => startFollow({ name, plots, navigate })}>
        <LocateFixed size={14} aria-hidden="true" />
        Start Follow Mode
      </button>
      <button type="button" className="map-board__toggle" disabled={!inPlot}
        onClick={() => openShopHere({ name, plots, navigate })}>
        <Store size={14} aria-hidden="true" />
        Open Shop I'm In
      </button>
      <span className="map-board__note map-board__note--line" id="follow-start-note">
        {here ? 'Shop pages will auto open based on your fetched position' : 'Join the market island to start'}
      </span>
    </>
  );
}
