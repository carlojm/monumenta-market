import { MessageSquare } from 'lucide-react';
import { m } from 'motion/react';
import { feedFor } from '../lib/feed';
import { cardNames } from '../lib/plots';
import { plotsResource, useResource } from '../lib/resource';
import { timeAgo } from '../lib/reports';
import './RecentComments.css';

const SHOWN = 3;
const MIN_LENGTH = 15; // a one-word "nice" doesn't show what comments are for

// The same loader the What's new page uses (lib/feed.js), so following the
// section's link there finds the comments already loaded.
const comments = feedFor(null, ['comments']);

// Each card rises in a beat after the one above it.
const CARD = {
  hidden: { opacity: 0, y: 16 },
  shown: (i) => ({ opacity: 1, y: 0, transition: { duration: 0.45, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] } }),
};

// The lander's comment section (12/28): the newest few real comments, as
// quotes under their shop's name, without who wrote them. Long ones are
// cut at three lines (CSS); a screen reader still reads them whole.
function RecentComments() {
  const feed = useResource(comments).data;
  const plots = useResource(plotsResource).data;
  const recent = (feed?.entries ?? [])
    .filter((e) => e.comment.body.trim().length >= MIN_LENGTH)
    .slice(0, SHOWN);
  // Only once they've loaded, so the cards are there when the list scrolls
  // into view and starts them (whileInView fires once).
  if (!recent.length) return null;
  const byId = new Map(plots.map((p) => [p.id, p]));
  return (
    <m.ul className="recent-comments" initial="hidden" whileInView="shown" viewport={{ once: true, amount: 0.3 }}>
      {recent.map((e, i) => (
        <m.li key={e.comment.id} className="recent-comments__card" variants={CARD} custom={i}>
          <figure>
            {/* What's new's comment symbol, each card's in another of the
                lander's colors (RecentComments.css). */}
            <div className="recent-comments__body">
              <MessageSquare size={16} strokeWidth={1.75} aria-hidden="true" className="recent-comments__icon" />
              <blockquote><p>{e.comment.body}</p></blockquote>
            </div>
            <figcaption>
              <span>
                {cardNames(byId.get(e.plot_id)?.shop).title}{' '}
                <span className="recent-comments__plot">{e.plot_id}</span>
              </span>
              <span className="recent-comments__muted">{timeAgo(e.comment.created_at)}</span>
            </figcaption>
          </figure>
        </m.li>
      ))}
    </m.ul>
  );
}

export default RecentComments;
