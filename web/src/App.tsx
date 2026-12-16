import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { ConnectionNotices, Notices } from './components/Notices';
import { NotFound } from './pages/NotFound';
import { Dashboard } from './pages/Dashboard';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage } from './pages/AuthPages';
import { Privacy } from './pages/Privacy';
import { Sakura } from './pages/Sakura';
import { Savings } from './pages/Savings';
import { Settings } from './pages/Settings';
import { ssoStartUrl } from './lib/api';

// Recharts is most of the bundle: load it only when the chart page opens.
const Charts = lazy(() => import('./pages/Charts').then((m) => ({ default: m.Charts })));

function Loading() {
  const { t } = useTranslation();
  return <p className="center muted">{t('common.loading')}</p>;
}

/** Signed in at note_me already? Then this comes straight back signed in, without a click. */
function SsoRedirect() {
  const loc = useLocation();
  useEffect(() => {
    window.location.assign(ssoStartUrl(loc.pathname + loc.search));
  }, []);
  return <Loading />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, sso, signedOut } = useAuth();
  if (loading) return <Loading />;
  if (user) return children;
  return sso && !signedOut ? <SsoRedirect /> : <Navigate to="/login" replace />;
}

function GuestOnly({ children, passwordOnly }: { children: ReactNode; passwordOnly?: boolean }) {
  const { user, loading, sso } = useAuth();
  if (loading) return <Loading />;
  if (user) return <Navigate to="/" replace />;
  // With note_me sign-in, sign-up and password reset happen at note_me.
  return passwordOnly && sso ? <Navigate to="/login" replace /> : children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/register" element={<GuestOnly passwordOnly><RegisterPage /></GuestOnly>} />
          <Route path="/forgot-password" element={<GuestOnly passwordOnly><ForgotPasswordPage /></GuestOnly>} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="/charts" element={<Suspense fallback={<Loading />}><Charts /></Suspense>} />
            <Route path="/savings" element={<Savings />} />
            <Route path="/sakura" element={<Sakura />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        <Notices />
        <ConnectionNotices />
      </BrowserRouter>
    </AuthProvider>
  );
}
