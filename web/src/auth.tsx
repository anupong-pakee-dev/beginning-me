import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, type AuthConfig, type User } from './lib/api';
import { applyLocale } from './i18n';

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Set when accounts are shared with note_me. */
  sso: AuthConfig['sso'];
  /** Trial accounts with sample data are on offer. */
  demo: boolean;
  /** The server can send emails; without it there is no verification or password reset. */
  sendsEmail: boolean;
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
    <Ctx.Provider value={{ user, loading: loading || sso === undefined, sso: sso ?? null, demo, sendsEmail, setUser, refresh, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
