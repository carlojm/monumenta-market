import { Suspense, lazy } from 'react';

// The landing page, downloaded only when it's visited (12/28): it carries
// motion, which the rest of the site doesn't need. Nothing shows for the
// moment it takes to arrive.
const LanderPage = lazy(() => import('./LanderPage.jsx'));

function LazyLanderPage() {
  return (
    <Suspense fallback={null}>
      <LanderPage />
    </Suspense>
  );
}

export default LazyLanderPage;
