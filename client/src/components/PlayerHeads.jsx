import { blockPercent } from '../lib/coordTransform';
import { faceUrl } from '../lib/players';
import './PlayerHeads.css';

// Players on the island as small heads over a map (12/23), drawn above the
// squares. Hidden from screen readers and from the pointer: the list under
// the big map names them, and clicks still reach the squares underneath (a
// head that showed a name on hover would also catch clicks). Your own head
// (your linked name) is in a red map pin, its tip on your block, above the
// others (12/23).
function PlayerHeads({ players, me }) {
  const mine = me?.toLowerCase();
  return (
    <div className="player-heads" aria-hidden="true">
      {players.map((p) => (
        <span key={p.name} className={`player-heads__head${p.name.toLowerCase() === mine ? ' player-heads__head--me' : ''}`}
          style={blockPercent(p.x, p.z)}>
          <img src={faceUrl(p.name)} alt="" width={16} height={16} />
        </span>
      ))}
    </div>
  );
}

export default PlayerHeads;
