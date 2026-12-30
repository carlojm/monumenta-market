import { lazy } from 'react';
import { loaders } from './lib/pageLoaders.js';

// Each page's code downloads the first time it's needed (12/29), so the
// front page doesn't carry the market's map, the stonks charts or the admin
// tools. Shared parts (the navbar, React) come once, in their own files.
// lib/pageLoaders.js starts these downloads early, so a page is usually
// there before it's opened; if not, the last page stays up until it is
// (React Router's transitions), or on a first visit nothing shows (the
// Suspense in main.jsx).
export const App = lazy(loaders.market);
export const LanderPage = lazy(loaders.lander);
export const StonksPage = lazy(loaders.stonks);
export const AdminPage = lazy(loaders.admin);
export const AccountPage = lazy(loaders.account);
export const AboutPage = lazy(loaders.about);
export const ReportPage = lazy(loaders.report);
export const TermsPage = lazy(() => loaders.legal().then((mod) => ({ default: mod.TermsPage })));
export const PrivacyPage = lazy(() => loaders.legal().then((mod) => ({ default: mod.PrivacyPage })));
