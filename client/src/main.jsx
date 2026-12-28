import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import App from './App.jsx';
import AdminPage from './pages/AdminPage.jsx';
import AccountPage from './pages/AccountPage.jsx';
import AboutPage from './pages/AboutPage.jsx';
import { PrivacyPage, TermsPage } from './pages/LegalPage.jsx';
import ReportPage from './pages/ReportPage.jsx';
import LazyLanderPage from './pages/LazyLanderPage.jsx';
import AccountProvider from './components/AccountProvider.jsx';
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

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AccountProvider>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/plot/:plotId" element={<App />} />
          <Route path="/new" element={<App />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/report" element={<ReportPage />} />
          {/* The landing page while it's built (12/28): unlinked, moves to / later. */}
          <Route path="/lander" element={<LazyLanderPage />} />
        </Routes>
      </AccountProvider>
    </BrowserRouter>
  </StrictMode>,
);