import { BrowserRouter, Routes, Route, useLocation } from './lib/router.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeProvider.jsx';
import { ToastProvider } from './context/ToastProvider.jsx';
import { ConfirmProvider } from './context/ConfirmProvider.jsx';
import { NotificationsProvider } from './context/NotificationsProvider.jsx';
import { DataProvider } from './context/DataContext.jsx';
import { MaintenanceProvider, useMaintenance } from './context/MaintenanceProvider.jsx';
import AppShell from './components/Layout/AppShell.jsx';
import OfflineIndicator from './components/Layout/OfflineIndicator.jsx';
import MaintenancePage from './pages/public/MaintenancePage.jsx';
import {
  RequireAuth,
  RequireRole,
  RequirePerm,
  IndexRedirect,
  LoginRoute,
  LandingRoute,
} from './components/guards/index.jsx';

import LoginPage from './pages/LoginPage/LoginPage.jsx';
import LandingPage from './pages/public/LandingPage.jsx';
import PrivacyPolicy from './pages/public/PrivacyPolicy.jsx';
import TermsOfService from './pages/public/TermsOfService.jsx';
import SchedulePage from './pages/SchedulePage/SchedulePage.jsx';
import LessonTrackerPage from './pages/LessonTrackerPage/LessonTrackerPage.jsx';
import AccountsPage from './pages/AccountsPage/AccountsPage.jsx';
import StudentsPage from './pages/StudentsPage/StudentsPage.jsx';
import ReportsPage from './pages/ReportsPage/ReportsPage.jsx';
import RemainingClassesPage from './pages/RemainingClassesPage/RemainingClassesPage.jsx';

// Pages that remain reachable during maintenance (so anyone can still see the
// landing/legal pages and devpau can log in).
const MAINTENANCE_ALLOWED = new Set(['/', '/login', '/privacy', '/terms']);

// When maintenance is ON, show the maintenance page to EVERYONE except devpau —
// for every route. /login stays reachable so devpau can sign in to toggle it off.
// Rendered directly (not a redirect) so it can't race the auth guard, and the URL
// is preserved for when maintenance ends.
function AppBody() {
  const { maintenance, ready } = useMaintenance();
  const { isMasterAdmin } = useAuth();
  const loc = useLocation();
  const devpau = isMasterAdmin();
  if (!devpau) {
    // Show maintenance immediately when we know (or last knew) it's on — no flash.
    // Public pages stay reachable during maintenance (landing, login, legal pages).
    if (maintenance && !MAINTENANCE_ALLOWED.has(loc.pathname)) return <MaintenancePage />;
    // Status not yet confirmed: hold first paint behind a tiny splash so the
    // target page never flashes before a possible redirect to maintenance.
    if (!ready) {
      return (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
          <span className="spinner" aria-label="Loading"></span>
        </div>
      );
    }
  }
  return (
    <Routes>
      {/* Public — accessible without login (landing + legal pages
          are reachable for the Google Drive app verification). */}
      <Route
        path="/"
        element={
          <LandingRoute>
            <LandingPage />
          </LandingRoute>
        }
      />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route
        path="/login"
        element={
          <LoginRoute>
            <LoginPage />
          </LoginRoute>
        }
      />

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          {/* Both roles */}
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/lesson-tracker" element={<LessonTrackerPage />} />

          {/* Admin only */}
          <Route element={<RequireRole role="admin" />}>
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/reports" element={<ReportsPage />} />

            {/* Admin + view_classes permission */}
            <Route element={<RequirePerm permKey="view_classes" />}>
              <Route
                path="/remaining-classes/*"
                element={<RemainingClassesPage />}
              />
            </Route>
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<IndexRedirect />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <NotificationsProvider>
              <DataProvider>
                <MaintenanceProvider>
                <OfflineIndicator />
                <BrowserRouter>
                <AppBody />
                </BrowserRouter>
                </MaintenanceProvider>
              </DataProvider>
            </NotificationsProvider>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
