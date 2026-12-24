import { useNavigate } from 'react-router-dom';
import { LocateFixed, RefreshCw } from 'lucide-react';
import { endFollow, findMe, refreshFollow, startFollow, useFollow } from '../lib/follow';
import './FollowMode.css';

// Follow mode's controls (12/24, lib/follow.js).

// While following: a refresh that reads your position now (then rests for
// 10 seconds) and End follow, side by side in the heatmap's gold. `over`: on a shop page, pinned over the top
// left of the card while it scrolls; otherwise in the map options.
export function FollowControls({ over = false }) {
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
  return over ? <div className="follow-controls__pin">{controls}</div> : controls;
}

// In the map options, under Online: Start Follow Mode, for a signed-in
// player with a linked name, greyed out until they're on the island; while
// following, the controls instead. `name`: theirs; `players`: the live list.
export function FollowStart({ name, players, plots }) {
  const navigate = useNavigate();
  const { following } = useFollow();
  if (following) return <FollowControls />;
  const here = !!findMe(players, name);
  return (
    <>
      <button type="button" className="map-board__toggle" disabled={!here} aria-describedby="follow-start-note"
        onClick={() => startFollow({ name, plots, navigate })}>
        <LocateFixed size={14} aria-hidden="true" />
        Start Follow Mode
      </button>
      <span className="map-board__note" id="follow-start-note">
        {here ? 'Shop pages will auto open based on your fetched position' : 'Join the market island to start'}
      </span>
    </>
  );
}
