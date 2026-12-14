import { wordDiff } from '../lib/wordDiff';
import './DiffText.css';

// Text with its changes marked: removed words struck through, added words
// highlighted. Color isn't the only cue: there's the strike, and screen
// readers hear "Removed:" and "Added:".
function DiffText({ before, after }) {
  return (
    <p className="diff-text">
      {wordDiff(before ?? '', after ?? '').map((part, i) => (
        part.type === 'removed' ? (
          <del key={i}><span className="visually-hidden">Removed: </span>{part.text}</del>
        ) : part.type === 'added' ? (
          <ins key={i}><span className="visually-hidden">Added: </span>{part.text}</ins>
        ) : part.text
      ))}
    </p>
  );
}

// The whole text before and after (7.21), for reviewing a suggestion: the
// old text with its removed words struck through, then the new text with
// its added words marked. Side by side where there's room. Text that was
// empty shows only the new; text being emptied says so.
export function DiffBeforeAfter({ before, after }) {
  const parts = wordDiff(before ?? '', after ?? '');
  const side = (keep, Mark, word) => parts.filter((p) => p.type === 'same' || p.type === keep).map((p, i) => (
    p.type === 'same' ? p.text : <Mark key={i}><span className="visually-hidden">{word}: </span>{p.text}</Mark>
  ));
  return (
    <div className="diff-split">
      {before && (
        <div className="diff-split__side">
          <span className="diff-split__label">Before</span>
          <p className="diff-text">{side('removed', 'del', 'Removed')}</p>
        </div>
      )}
      <div className="diff-split__side">
        {before && <span className="diff-split__label">After</span>}
        {after ? <p className="diff-text">{side('added', 'ins', 'Added')}</p> : <p className="diff-split__empty">(empty)</p>}
      </div>
    </div>
  );
}

export default DiffText;
