import { blockPercent } from '../lib/coordTransform';
import { faceUrl } from '../lib/players';
import './PlayerHeads.css';

// Players on the island as small heads over a map (12/23), drawn above the
// squares. Hidden from screen readers and from the pointer: the list under
// the big map names them, and clicks still reach the squares underneath (a
// head that showed a name on hover would also catch clicks). Your own head
// (your linked name) gets a ring.
function PlayerHeads({ players, me }) {
  const mine = me?.toLowerCase();
  return (
    <div className="player-heads" aria-hidden="true">
      {players.map((p) => (
        <img key={p.name} className={`player-heads__head${p.name.toLowerCase() === mine ? ' player-heads__head--me' : ''}`}
          src={faceUrl(p.name)} alt="" style={blockPercent(p.x, p.z)} width={16} height={16} />
      ))}
    </div>
  );
}

export default PlayerHeads;
