import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authService } from '../services/authService';
import { ApiError } from '../services/api';
import type { AuthUser, LoginData, RegisterData } from '../types/auth';

export type SessionVerification = 'valid' | 'invalid' | 'unavailable';
type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  sessionUnavailable: boolean;
  retrySession: () => void;
  loggingOut: boolean;
  sessionExpiresAt: number | null;
  login: (data: LoginData) => Promise<AuthUser>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  forgetSession: () => void;
  verifySession: (signal: AbortSignal, expectedId?: string) => Promise<SessionVerification>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const retrySession = useCallback(() => { setLoading(true); setRestoreAttempt((n) => n + 1); }, []);
  const [loggingOut, setLoggingOut] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);

  useEffect(() => {
    const expired = () => { setUser(null); setSessionExpiresAt(null); setSessionUnavailable(false); };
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
        if (!controller.signal.aborted) { setUser(restored); setSessionExpiresAt(expiry); setSessionUnavailable(false); }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setUser(null);
        setSessionUnavailable(!(error instanceof ApiError && error.code === 'UNAUTHENTICATED'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [restoreAttempt]);

  const login = useCallback(async (data: LoginData) => {
    const result = await authService.login(data);
    setSessionExpiresAt(null);
    setSessionUnavailable(false);
    setUser(result.user);
    return result.user;
  }, []);
  const register = useCallback(async (data: RegisterData) => {
    const result = await authService.register(data);
    setSessionExpiresAt(null);
    setSessionUnavailable(false);
    setUser(result.user);
  }, []);
  const verifySession = useCallback(async (signal: AbortSignal, expectedId?: string): Promise<SessionVerification> => {
    try {
      const result = await authService.me(signal);
      if (signal.aborted) return 'unavailable';
      setUser(result.user);
      setSessionUnavailable(false);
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
  const forgetSession = useCallback(() => {
    setUser(null); setSessionExpiresAt(null); setSessionUnavailable(false);
    navigate('/login', { replace: true });
  }, [navigate]);
  const value = useMemo(() => ({ user, loading, sessionUnavailable, retrySession, loggingOut, sessionExpiresAt, login, register, logout, forgetSession, verifySession }), [user, loading, sessionUnavailable, retrySession, loggingOut, sessionExpiresAt, login, register, logout, forgetSession, verifySession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
