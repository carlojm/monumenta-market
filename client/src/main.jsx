import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import AccountProvider from './components/AccountProvider.jsx';
import {
  AboutPage, AccountPage, AdminPage, App, LanderPage, PrivacyPage, ReportPage, StonksPage, TermsPage,
} from './lazyPages.js';
import { setUpFrame } from './lib/frame.js';
import { prefetchPages } from './lib/pageLoaders.js';
import './index.css';
import './App.css';

// iPhones and iPads zoom the page into a text field whose text looks smaller
// than 16px when it's tapped (at any Safari zoom level), and don't zoom back.
// maximum-scale=1 stops that, and iOS still lets people pinch to zoom. Only
// on iOS: Android browsers would block pinch zoom too, and they don't do the
// tap zoom anyway. (iPads report themselves as Macs, but with a touch screen.)
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (ios) {
  document.querySelector('meta[name="viewport"]')
    .setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1');
}

setUpFrame();
prefetchPages();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AccountProvider>
        <Suspense fallback={null}>
        <Routes>
          {/* The landing page is the front door (12/29); the market has its
              own address. Shop links stay short (/plot/:id), and so does /new. */}
          <Route path="/" element={<LanderPage />} />
          <Route path="/market" element={<App />} />
          <Route path="/plot/:plotId" element={<App />} />
          <Route path="/new" element={<App />} />
          <Route path="/traffic" element={<App />} />
          <Route path="/traffic/:place" element={<App />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/stonks" element={<StonksPage />} />
          <Route path="/stonks/:name" element={<StonksPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/report" element={<ReportPage />} />
          {/* Its address while it was built; anyone with the old link lands on it. */}
          <Route path="/lander" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </AccountProvider>
    </BrowserRouter>
  </StrictMode>,
);