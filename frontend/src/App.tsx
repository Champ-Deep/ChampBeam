import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { applyRouteMeta, routeMeta } from './lib/routeMeta';
import { NotFoundPage } from './pages/NotFoundPage';
import { useAuth } from './lib/authClient';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { Navigation } from './components/layout/Navigation';
import { Sidebar } from './components/layout/Sidebar';
import { AssistantLauncher } from './components/AssistantDrawer';

// Route-level split: every page but auth loads on first visit. Home is split too: its composer and landing pull in motion (about 570 kB of source).
const SignInPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.SignInPage })));
const SignUpPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.SignUpPage })));
const ForgotPasswordPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage })));
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const LinksPage = lazy(() => import('./pages/LinksPage').then((m) => ({ default: m.LinksPage })));
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })));
const LinkAnalyticsPage = lazy(() => import('./pages/LinkAnalyticsPage').then((m) => ({ default: m.LinkAnalyticsPage })));
const CampaignDetailPage = lazy(() => import('./pages/CampaignDetailPage').then((m) => ({ default: m.CampaignDetailPage })));
const CampaignComparisonPage = lazy(() => import('./pages/CampaignComparisonPage').then((m) => ({ default: m.CampaignComparisonPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const FilesPage = lazy(() => import('./pages/FilesPage').then((m) => ({ default: m.FilesPage })));
const FileAnalyticsPage = lazy(() => import('./pages/FileAnalyticsPage').then((m) => ({ default: m.FileAnalyticsPage })));
const PagesPage = lazy(() => import('./pages/PagesPage').then((m) => ({ default: m.PagesPage })));
const PageAnalyticsPage = lazy(() => import('./pages/PageAnalyticsPage').then((m) => ({ default: m.PageAnalyticsPage })));
const ContentLibraryPage = lazy(() => import('./pages/ContentLibraryPage').then((m) => ({ default: m.ContentLibraryPage })));
const TeamAnalyticsPage = lazy(() => import('./pages/TeamAnalyticsPage').then((m) => ({ default: m.TeamAnalyticsPage })));
const VaultPage = lazy(() => import('./pages/VaultPage').then((m) => ({ default: m.VaultPage })));
const AcceptInvitationPage = lazy(() => import('./pages/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage })));
const AdminOrgsPage = lazy(() => import('./pages/AdminOrgsPage').then((m) => ({ default: m.AdminOrgsPage })));
import { useOrgContext } from './hooks/useOrgContext';


// ProtectedRoute and the API 401 handler both send signed-out users to /sign-in.
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  return isSignedIn ? <>{children}</> : <Navigate to="/sign-in" replace />;
}

// Requires an active organization. `team` limits to the team-analytics tier
// (admins + leaders). The backend enforces the real authorization. This just
// keeps the UI honest.
function OrgRoute({ team = false, children }: { team?: boolean; children: React.ReactNode }) {
  const { inOrg, canReport, isLoading, error } = useOrgContext();
  if (isLoading) return <p role="status">Loading workspace access…</p>;
  if (error) return <p role="alert">Workspace access could not be verified. Reload or sign in again.</p>;
  if (!inOrg) return <Navigate to="/" replace />;
  if (team && !canReport) return <div className="cb-workspace"><h1>Reporting</h1><p role="alert">Reporting access has not been granted in this workspace.</p></div>;
  return <>{children}</>;
}

// App chrome. Signed-in users get the App v2 dark sidebar with the content
// scrolling to its right; signed-out visitors keep the marketing top nav so the
// landing page reads full-width.
function Chrome({ children }: { children: React.ReactNode }) {
  const { isSignedIn, isLoaded } = useAuth();
  if (isLoaded && isSignedIn) {
    return (
      <div className="flex min-h-screen flex-col md:flex-row">
        <Sidebar />
        {/* pb-24: the last content can always scroll clear of the floating assistant button */}
        <main id="main-content" className="min-w-0 flex-1 pb-24">{children}</main>
        <AssistantLauncher isAuthenticated />
      </div>
    );
  }
  return (
    <>
      <Navigation />
      <main>{children}</main>
    </>
  );
}

/** Title, canonical and robots for the current route. */
function RouteMetaSync() {
  const { pathname } = useLocation();
  const { isLoaded, isSignedIn } = useAuth();
  useEffect(() => {
    if (!isLoaded) return;
    applyRouteMeta(routeMeta(pathname, { signedIn: !!isSignedIn, hostname: window.location.hostname }));
  }, [pathname, isLoaded, isSignedIn]);
  return null;
}

export default function App() {
  return (
    <div className="min-h-screen" style={{ background: 'var(--cb-bg)' }}>
      <RouteMetaSync />
      <AnnouncementBanner />
      <Routes>
        <Route path="/sign-in/*" element={<Suspense fallback={<p role="status">Loading…</p>}><SignInPage /></Suspense>} />
        <Route path="/sign-up/*" element={<Suspense fallback={<p role="status">Loading…</p>}><SignUpPage /></Suspense>} />
        <Route path="/forgot-password" element={<Suspense fallback={<p role="status">Loading…</p>}><ForgotPasswordPage /></Suspense>} />
        <Route path="/reset-password" element={<Suspense fallback={<p role="status">Loading…</p>}><ResetPasswordPage /></Suspense>} />
        <Route path="*" element={
          <Chrome>
            <Suspense fallback={<p role="status">Loading…</p>}>
            <Routes>
                <Route path="/" element={<HomePage />} />
                {/* /welcome retired: the home page now serves both the marketing
                    content (signed-out) and the full app (signed-in). */}
                <Route path="/welcome" element={<Navigate to="/" replace />} />
                {/* Presets moved into Settings. Redirect the old route so existing links don't 404. */}
                <Route path="/presets" element={<Navigate to="/links?tab=utm&panel=presets" replace />} />
                <Route path="/analytics" element={<ProtectedRoute><AnalyticsPage /></ProtectedRoute>} />
                <Route path="/performance" element={<Navigate to="/analytics" replace />} />
                <Route path="/links" element={<ProtectedRoute><LinksPage /></ProtectedRoute>} />
                <Route path="/projects" element={<Navigate to="/links" replace />} />
                <Route path="/projects/:projectId" element={<ProtectedRoute><ProjectDetailPage /></ProtectedRoute>} />
                <Route path="/analytics/link/:linkId" element={<ProtectedRoute><LinkAnalyticsPage /></ProtectedRoute>} />
                {/* Campaign list rolled into the Analytics "Campaigns" tab. Detail + compare views stay. */}
                <Route path="/campaigns" element={<Navigate to="/analytics?tab=campaigns" replace />} />
                <Route path="/campaigns/compare" element={<ProtectedRoute><CampaignComparisonPage /></ProtectedRoute>} />
                <Route path="/campaigns/:campaignName" element={<ProtectedRoute><CampaignDetailPage /></ProtectedRoute>} />
                <Route path="/files" element={<ProtectedRoute><FilesPage /></ProtectedRoute>} />
                <Route path="/files/:fileId/analytics" element={<ProtectedRoute><FileAnalyticsPage /></ProtectedRoute>} />
                <Route path="/pages" element={<ProtectedRoute><PagesPage /></ProtectedRoute>} />
                <Route path="/pages/:pageId/analytics" element={<ProtectedRoute><PageAnalyticsPage /></ProtectedRoute>} />
                <Route path="/vault" element={<ProtectedRoute><VaultPage /></ProtectedRoute>} />
                <Route path="/library" element={<ProtectedRoute><OrgRoute><ContentLibraryPage /></OrgRoute></ProtectedRoute>} />
                <Route path="/team" element={<ProtectedRoute><OrgRoute team><TeamAnalyticsPage /></OrgRoute></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
                <Route path="/admin/orgs" element={<ProtectedRoute><AdminOrgsPage /></ProtectedRoute>} />
                <Route path="/accept-invitation/:id" element={<AcceptInvitationPage />} />
                <Route path="*" element={<NotFoundPage />} />
            </Routes>
            </Suspense>
          </Chrome>
        } />
      </Routes>
    </div>
  );
}
