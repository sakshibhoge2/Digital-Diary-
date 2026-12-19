import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useAccountPreferences } from '../account/PreferencesContext';

const CHANNEL = 'dear-diary-vault-lock';
type Unlocked = { key: CryptoKey; accountId: string };
type VaultContextValue = {
  isUnlocked: boolean;
  key: CryptoKey | null;
  lockEpoch: number;
  beginUnlock: () => number;
  isCurrentTicket: (ticket: number) => boolean;
  unlock: (key: CryptoKey, accountId: string, ticket: number) => Promise<boolean>;
  lock: () => void;
};
export const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { user, loggingOut, sessionExpiresAt, verifySession } = useAuth();
  const { preferences } = useAccountPreferences();
  const idleMs = preferences.autoLockMinutes * 60_000;
  const [unlocked, setUnlocked] = useState<Unlocked | null>(null);
  const [lockEpoch, setLockEpoch] = useState(0);
  const currentId = useRef(user?.id);
  currentId.current = user?.id;
  const generation = useRef(0);
  const lastActivity = useRef(Date.now());
  const previousId = useRef(user?.id);
  const channel = useRef<BroadcastChannel | null>(null);

  const clear = useCallback((broadcast: boolean) => {
    generation.current += 1;
    setLockEpoch((epoch) => epoch + 1);
    setUnlocked(null);
    if (!broadcast) return;
    if (channel.current) channel.current.postMessage('lock');
    else {
      try { localStorage.setItem(CHANNEL, String(Date.now()) + ':' + Math.random()); } catch { /* Storage may be disabled. */ }
    }
  }, []);
  const lock = useCallback(() => clear(true), [clear]);
  const beginUnlock = useCallback(() => generation.current, []);
  const isCurrentTicket = useCallback((ticket: number) => generation.current === ticket, []);
  const unlock = useCallback(async (key: CryptoKey, accountId: string, ticket: number) => {
    const valid = await verifySession(new AbortController().signal, accountId);
    if (valid !== 'valid' || currentId.current !== accountId || generation.current !== ticket) return false;
    lastActivity.current = Date.now();
    setUnlocked({ key, accountId });
    return true;
  }, [verifySession]);

  useEffect(() => {
    let connection: BroadcastChannel | null = null;
    try { connection = new BroadcastChannel(CHANNEL); } catch { /* Use storage events where available. */ }
    channel.current = connection;
    if (connection) connection.onmessage = (event) => { if (event.data === 'lock') clear(false); };
    const storage = (event: StorageEvent) => { if (event.key === CHANNEL) clear(false); };
    const expired = () => clear(true);
    const pagehide = () => clear(false);
    const pageshow = (event: PageTransitionEvent) => { if (event.persisted) clear(false); };
    window.addEventListener('storage', storage);
    window.addEventListener('dear-diary-session-expired', expired);
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', pageshow);
    return () => {
      connection?.close();
      channel.current = null;
      window.removeEventListener('storage', storage);
      window.removeEventListener('dear-diary-session-expired', expired);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('pageshow', pageshow);
    };
  }, [clear]);

  useEffect(() => {
    if (loggingOut) clear(true);
    else if (previousId.current !== user?.id) clear(Boolean(previousId.current));
    previousId.current = user?.id;
  }, [user?.id, loggingOut, clear]);

  useEffect(() => {
    if (!user || !sessionExpiresAt) return;
    const timer = setTimeout(lock, Math.max(0, sessionExpiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [user?.id, sessionExpiresAt, lock]);

  const active = !!unlocked && unlocked.accountId === user?.id && !loggingOut;
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;
    const controller = new AbortController();
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (Date.now() - lastActivity.current >= idleMs) lock();
        else schedule();
      }, Math.max(0, idleMs - (Date.now() - lastActivity.current)));
    };
    const activity = () => {
      if (Date.now() - lastActivity.current >= idleMs) { lock(); return; }
      lastActivity.current = Date.now();
      schedule();
    };
    const pointerMove = () => { if (Date.now() - lastActivity.current >= 1000) activity(); };
    const check = async () => {
      if (document.visibilityState === 'hidden' || checking) return;
      if (Date.now() - lastActivity.current >= idleMs || (sessionExpiresAt && Date.now() >= sessionExpiresAt)) {
        lock(); return;
      }
      checking = true;
      const valid = await verifySession(controller.signal, unlocked!.accountId);
      checking = false;
      // A temporary network failure must not discard an active writing session.
      // Known expiry, inactivity and confirmed account changes still lock immediately.
      if (valid === 'invalid' && !controller.signal.aborted) lock();
    };
    schedule();
    const interval = setInterval(() => { void check(); }, 60_000);
    const visible = () => {
      document.documentElement.classList.toggle('privacy-screen-hidden', preferences.hidePreviews && document.visibilityState === 'hidden');
      if (document.visibilityState === 'hidden' && preferences.lockOnHidden) { lock(); return; }
      if (document.visibilityState === 'visible') void check();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((event) => window.addEventListener(event, activity, { passive: true }));
    window.addEventListener('pointermove', pointerMove, { passive: true });
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearInterval(interval);
      events.forEach((event) => window.removeEventListener(event, activity));
      window.removeEventListener('pointermove', pointerMove);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', visible);
      document.documentElement.classList.remove('privacy-screen-hidden');
    };
  }, [active, unlocked, sessionExpiresAt, verifySession, lock, idleMs, preferences.lockOnHidden, preferences.hidePreviews]);

  const value = useMemo(() => ({
    isUnlocked: active, key: active ? unlocked!.key : null, lockEpoch, beginUnlock, isCurrentTicket, unlock, lock,
  }), [active, unlocked, lockEpoch, beginUnlock, isCurrentTicket, unlock, lock]);
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}
