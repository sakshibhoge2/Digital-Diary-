import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authService } from '../services/authService';
import { ApiError } from '../services/api';
import type { AuthUser, LoginData, RegisterData } from '../types/auth';

export type SessionVerification = 'valid' | 'invalid' | 'unavailable';
type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  loggingOut: boolean;
  sessionExpiresAt: number | null;
  login: (data: LoginData) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  verifySession: (signal: AbortSignal, expectedId?: string) => Promise<SessionVerification>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);

  useEffect(() => {
    const expired = () => { setUser(null); setSessionExpiresAt(null); };
    window.addEventListener('dear-diary-session-expired', expired);
    return () => window.removeEventListener('dear-diary-session-expired', expired);
  }, []);

  useEffect(() => {
    if (location.pathname === '/') setLoggingOut(false);
  }, [location.pathname]);

  useEffect(() => {
    const controller = new AbortController();
    authService.me(controller.signal)
      .then(({ user: restored, sessionExpiresAt: expiry }) => {
        if (!controller.signal.aborted) { setUser(restored); setSessionExpiresAt(expiry); }
      })
      .catch(() => { if (!controller.signal.aborted) setUser(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const login = useCallback(async (data: LoginData) => {
    const result = await authService.login(data);
    setSessionExpiresAt(null);
    setUser(result.user);
  }, []);
  const register = useCallback(async (data: RegisterData) => {
    const result = await authService.register(data);
    setSessionExpiresAt(null);
    setUser(result.user);
  }, []);
  const verifySession = useCallback(async (signal: AbortSignal, expectedId?: string): Promise<SessionVerification> => {
    try {
      const result = await authService.me(signal);
      if (signal.aborted) return 'unavailable';
      setUser(result.user);
      setSessionExpiresAt(result.sessionExpiresAt);
      return !expectedId || result.user.id === expectedId ? 'valid' : 'invalid';
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
        setUser(null); setSessionExpiresAt(null); return 'invalid';
      }
      return 'unavailable';
    }
  }, []);
  const logout = useCallback(async () => {
    setLoggingOut(true);
    try { await authService.logout(); }
    catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') {
        setLoggingOut(false);
        throw error;
      }
    }
    navigate('/', { replace: true });
    setUser(null);
    setSessionExpiresAt(null);
  }, [navigate]);
  const value = useMemo(() => ({ user, loading, loggingOut, sessionExpiresAt, login, register, logout, verifySession }), [user, loading, loggingOut, sessionExpiresAt, login, register, logout, verifySession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
