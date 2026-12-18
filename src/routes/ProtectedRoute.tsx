import { Navigate } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading, loggingOut, verifySession, sessionUnavailable, retrySession } = useAuth();
  const [verifiedId, setVerifiedId] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userId = user?.id;
  useEffect(() => {
    if (loading || loggingOut || !userId) return;
    const controller = new AbortController();
    void verifySession(controller.signal).then((valid) => {
      if (controller.signal.aborted) return;
      setUnavailable(valid === 'unavailable');
      if (valid === 'valid') setVerifiedId(userId);
    });
    return () => controller.abort();
  }, [loading, loggingOut, userId, verifySession, attempt]);
  useEffect(() => {
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);
  if (loggingOut) return null;
  if (!loading && !user && sessionUnavailable) return <div className="auth-restoring" role="status">
    Unable to verify your session. <button onClick={retrySession}>Retry</button>
  </div>;
  if (user && verifiedId !== user.id && unavailable) return <div className="auth-restoring" role="status">
    Unable to verify your session. <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
  </div>;
  if (loading || (user && verifiedId !== user.id)) return <div className="auth-restoring" role="status">Opening your library…</div>;
  return user ? children : <Navigate to="/login" replace />;
}
