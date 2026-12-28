import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { ConfirmHost } from './components/ConfirmDialog';
import { Layout } from './components/Layout';
import { Loading } from './components/Loading';
import { ConnectionNotices, Notices } from './components/Notices';
import { loadChunk } from './lib/loadChunk';
import { NotFound } from './pages/NotFound';
import { Dashboard } from './pages/Dashboard';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage } from './pages/AuthPages';
import { Privacy } from './pages/Privacy';
import { Sakura } from './pages/Sakura';
import { Savings } from './pages/Savings';
import { Settings } from './pages/Settings';

// Recharts is most of the bundle: load it only when the chart page opens.
const Charts = lazy(() => loadChunk(() => import('./pages/Charts')).then((m) => ({ default: m.Charts })));

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading size="page" />;
  return user ? children : <Navigate to="/login" replace />;
}

function GuestOnly({ children, passwordOnly }: { children: ReactNode; passwordOnly?: boolean }) {
  const { user, loading, sso } = useAuth();
  if (loading) return <Loading size="page" />;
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
        <ConfirmHost />
        <Notices />
        <ConnectionNotices />
      </BrowserRouter>
    </AuthProvider>
  );
}
