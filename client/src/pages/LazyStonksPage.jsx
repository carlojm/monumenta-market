import { Suspense, lazy } from 'react';

// The Stonks page, downloaded only when it's visited (12/29): its charts
// use Observable Plot (and d3), which the rest of the site doesn't need.
const StonksPage = lazy(() => import('./StonksPage.jsx'));

function LazyStonksPage() {
  return (
    <Suspense fallback={null}>
      <StonksPage />
    </Suspense>
  );
}

export default LazyStonksPage;
