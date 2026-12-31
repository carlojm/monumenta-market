// Link previews (1/1): chat apps (Discord, …) read a page's og: tags
// without running its JavaScript, so the server fills them in for pages
// that have their own preview: a Stonks chart, with its image. Every other
// page keeps index.html's own title.
import { listItems } from '../lib/stonks.js';
import { OPTION_KEYS } from './stonks.js';

// Attribute-safe text.
const attr = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The preview for an address, or null. `origin`: "https://…", for the
// image's full address (chat apps need it whole).
export function pageMeta(pathname, query, origin) {
  const stonk = pathname.match(/^\/stonks(?:\/([^/]+))?\/?$/);
  if (stonk) {
    let name = 'P-gold'; // the page's own start
    try { if (stonk[1]) name = decodeURIComponent(stonk[1]); } catch { return null; }
    const { items, as_of: asOf } = listItems();
    const item = items.find((x) => x.name === name && !x.synthetic);
    if (!item) return null;
    const keep = new URLSearchParams();
    for (const key of OPTION_KEYS) if (typeof query[key] === 'string') keep.set(key, query[key]);
    // The newest trade's time: a new day's trades make a new address, so
    // chat apps don't keep showing yesterday's image.
    keep.set('v', String(asOf));
    // Only the small site name over the image (1/1): the image itself says
    // the item, price, change, range and date, big. No title, no description.
    return {
      site: 'lofy x StonkCo',
      image: `${origin}/og/stonks/${encodeURIComponent(name)}.png?${keep}`,
    };
  }
  return null;
}

// index.html with a preview's tags added. Its <title> comes out: with no
// og:title, chat apps fall back to it, and the page sets its own tab title
// once it loads (PageTitle), so only those apps ever read it.
export function withMeta(html, meta) {
  const tags = [
    ['og:site_name', meta.site],
    ['og:image', meta.image],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
  ].map(([property, content]) => `<meta property="${property}" content="${attr(content)}">`);
  // Discord and others show a big image only with this.
  tags.push('<meta name="twitter:card" content="summary_large_image">');
  return html
    .replace(/\s*<title>[^<]*<\/title>/, '')
    .replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
}
