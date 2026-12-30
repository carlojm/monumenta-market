import { lazy } from 'react';

// Each page's code downloads the first time it's visited (12/29), so the
// front page doesn't carry the market's map, the stonks charts or the admin
// tools. Shared parts (the navbar, React) come once, in their own files.
// For the moment a page takes to arrive, nothing shows (the Suspense in
// main.jsx).
export const App = lazy(() => import('./App.jsx'));
export const LanderPage = lazy(() => import('./pages/LanderPage.jsx'));
export const StonksPage = lazy(() => import('./pages/StonksPage.jsx'));
export const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
export const AccountPage = lazy(() => import('./pages/AccountPage.jsx'));
export const AboutPage = lazy(() => import('./pages/AboutPage.jsx'));
export const ReportPage = lazy(() => import('./pages/ReportPage.jsx'));
export const TermsPage = lazy(() => import('./pages/LegalPage.jsx').then((mod) => ({ default: mod.TermsPage })));
export const PrivacyPage = lazy(() => import('./pages/LegalPage.jsx').then((mod) => ({ default: mod.PrivacyPage })));
