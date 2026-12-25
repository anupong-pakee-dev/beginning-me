import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, type AuthConfig, type User } from './lib/api';
import { applyLocale } from './i18n';

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Set when sign-in goes through note_me. */
  sso: AuthConfig['sso'];
  /** Trial accounts with sample data are on offer. */
  demo: boolean;
  /** The server can send emails; without it there is no verification or password reset. */
  sendsEmail: boolean;
  /** True after "sign out" on this page: don't sign straight back in through note_me. */
  signedOut: boolean;
  setUser(u: User | null): void;
  refresh(): Promise<void>;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sso, setSso] = useState<AuthConfig['sso'] | undefined>(undefined);
  const [demo, setDemo] = useState(false);
  const [sendsEmail, setSendsEmail] = useState(true);
  const [signedOut, setSignedOut] = useState(false);

  const setUser = useCallback((u: User | null) => {
    setUserState(u);
    if (u) void applyLocale(u.locale); // the account's saved language wins once signed in
  }, []);

  const refresh = useCallback(async () => {
    try {
      setUser((await api.me()).user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setUser(null);
      else throw e;
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setSignedOut(true);
    setUserState(null);
  }, []);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
    api
      .authConfig()
      .then((c) => {
        setDemo(c.demo);
        setSendsEmail(c.email);
        setSso(c.sso);
      })
      .catch(() => setSso(null));
  }, [refresh]);

  return (
    <Ctx.Provider value={{ user, loading: loading || sso === undefined, sso: sso ?? null, demo, sendsEmail, signedOut, setUser, refresh, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
