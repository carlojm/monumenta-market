// Each page's code, as its own download (12/29). The pages themselves are
// in lazyPages.js; this file starts their downloads early, so moving
// between pages doesn't wait on the network:
// - the page being opened starts at once, alongside React (main.jsx)
// - a link's page starts when a pointer goes over it, a finger touches it
//   or the keyboard reaches it: usually it's there by the click
// - once the browser is idle, the pages people go to next (not the admin
//   tools; the Stonks charts not on a slow connection), unless the visitor
//   saves data
// Asking twice is fine: the browser downloads each file once.
export const loaders = {
  lander: () => import('../pages/LanderPage.jsx'),
  market: () => import('../App.jsx'),
  stonks: () => import('../pages/StonksPage.jsx'),
  about: () => import('../pages/AboutPage.jsx'),
  account: () => import('../pages/AccountPage.jsx'),
  admin: () => import('../pages/AdminPage.jsx'),
  report: () => import('../pages/ReportPage.jsx'),
  legal: () => import('../pages/LegalPage.jsx'),
};

// Which page an address opens (the routes in main.jsx).
function pageFor(path) {
  if (path === '/') return 'lander';
  if (path === '/market' || path === '/new' || path.startsWith('/plot/')) return 'market';
  if (path === '/stonks' || path.startsWith('/stonks/')) return 'stonks';
  if (path === '/terms' || path === '/privacy') return 'legal';
  const page = path.slice(1);
  return ['about', 'account', 'admin', 'report'].includes(page) ? page : null;
}

const started = new Set();
function load(page) {
  if (!page || started.has(page)) return;
  started.add(page);
  loaders[page]().catch(() => started.delete(page)); // offline: try again next time
}

export const prefetch = (path) => load(pageFor(path));

// Links on this site ("/..."), wherever they are, as soon as someone heads
// for one. One listener for the whole page, not one per link.
function onIntent(event) {
  const link = event.target.closest?.('a[href^="/"]');
  if (link) prefetch(new URL(link.href).pathname);
}

export function prefetchPages() {
  prefetch(location.pathname);
  for (const type of ['pointerover', 'touchstart', 'focusin']) {
    document.addEventListener(type, onIntent, { passive: true });
  }
  // Idle downloads: none for a visitor saving data, and the Stonks charts
  // (the biggest, about 100KB) only without a slow connection (only Chrome
  // says; the others get them).
  const connection = navigator.connection;
  if (connection?.saveData) return;
  const slow = /2g|3g/.test(connection?.effectiveType ?? '');
  const idle = window.requestIdleCallback ?? ((run) => setTimeout(run, 2000));
  idle(() => ['market', 'lander', 'about', ...(slow ? [] : ['stonks'])].forEach(load));
}
