// server/lib/motd.js
//
// A shop's MOTD (7.31): the rules shared by its routes (routes/motd.js) and
// the plot list.

export const MOTD_MAX = 40; // characters (as the browser counts them: an emoji is usually 2)
export const MOTD_DAYS = 7;
export const MOTD_PER_DAY = 5; // posts per shop

// Plain text on one line: control characters (line breaks, tabs) become
// spaces; the ends are trimmed. Spaces inside are kept (for ASCII art).
export const cleanMotd = (text) => (typeof text === 'string'
  ? text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : ''); // eslint-disable-line no-control-regex

const parseUtc = (s) => new Date(`${s.replace(' ', 'T')}Z`);

// The shop's MOTD while it shows: { text, posted_at, expires_at }, else null.
export function liveMotd(shop) {
  if (!shop?.motd || !shop.motd_posted_at) return null;
  const posted = parseUtc(shop.motd_posted_at);
  const expires = new Date(posted.getTime() + MOTD_DAYS * 24 * 60 * 60 * 1000);
  if (expires <= new Date()) return null;
  return { text: shop.motd, posted_at: posted.toISOString(), expires_at: expires.toISOString() };
}

// For the shop's own people: the MOTD as it is, live or not, so the page can
// offer "Post again". { text, posted_at, expires_at, live } or null.
export function motdForOwners(shop) {
  if (!shop?.motd) return null;
  const live = liveMotd(shop);
  if (live) return { ...live, live: true };
  const posted = shop.motd_posted_at ? parseUtc(shop.motd_posted_at) : null;
  return {
    text: shop.motd, live: false, posted_at: posted?.toISOString() ?? null,
    expires_at: posted ? new Date(posted.getTime() + MOTD_DAYS * 24 * 60 * 60 * 1000).toISOString() : null,
  };
}
