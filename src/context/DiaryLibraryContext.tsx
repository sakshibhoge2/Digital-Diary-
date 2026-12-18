import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { diaryService, type EncryptedDiary } from '../services/diaryService';
import { ApiError } from '../services/api';
import { decryptMetadata, encryptMetadata } from '../bookshelf/diaryCrypto';
import type { DiaryMetadata } from '../bookshelf/covers';
import { personalisationStore } from '../personalisation/storage';

export type ShelfDiary = { id: string; revision: number; metadata: DiaryMetadata | null };
type Library = {
  diaries: ShelfDiary[]; loading: boolean; error: string; offline: boolean; reload: () => void;
  create: (id: string, metadata: DiaryMetadata) => Promise<void>;
  update: (diary: ShelfDiary, metadata: DiaryMetadata) => Promise<void>;
};
const LibraryContext = createContext<Library | null>(null);

function shelfErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'DATABASE_UNAVAILABLE': return 'The database is temporarily unavailable. Please try again.';
      case 'DATABASE_INDEX_MISSING': return 'The bookshelf service needs maintenance. Please try again later.';
      case 'SERVICE_UNAVAILABLE': return 'The bookshelf service is temporarily unavailable. Please try again.';
      case 'NETWORK_ERROR': return 'Unable to reach the server. Check your connection and try again.';
      case 'UNAUTHENTICATED': return 'Your session has expired. Please sign in again.';
      case 'INVALID_RESPONSE': return 'The server returned an invalid bookshelf response. Please try again.';
      default: return 'The bookshelf request was rejected. Please try again.';
    }
  }
  return 'Unable to load your bookshelf. Please try again.';
}
export function useDiaryLibrary() {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('Diary library must be unlocked.');
  return value;
}
export async function readDiary(key: CryptoKey, accountId: string, row: EncryptedDiary): Promise<ShelfDiary> {
  let metadata: DiaryMetadata | null = null;
  try { metadata = await decryptMetadata(key, accountId, row); } catch { /* Keep unreadable records intact. */ }
  return { id: row.diaryId, revision: row.revision, metadata };
}
async function syncDraft(key: CryptoKey, account: string, row: ShelfDiary, signal: AbortSignal): Promise<ShelfDiary> {
  const draft = await personalisationStore.get(key, account, row.id).catch(() => null);
  if (!draft || !row.metadata || signal.aborted) return row;
  if (JSON.stringify(draft.metadata) === JSON.stringify(row.metadata)) {
    await personalisationStore.remove(account, row.id, draft.token).catch(() => {});
  } else if (draft.revision === row.revision) {
    try {
      const payload = await encryptMetadata(key, account, row.id, draft.metadata);
      if (signal.aborted) return row;
      const result = await diaryService.update(account, row.id, row.revision, payload, signal);
      const updated = await readDiary(key, account, result.diary);
      await personalisationStore.cache(account, result.diary).catch(() => {});
      await personalisationStore.remove(account, row.id, draft.token).catch(() => {});
      return updated;
    } catch { /* Preserve the draft for retry or explicit conflict resolution. */ }
  }
  return row;
}

export function DiaryLibraryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { key } = useVault();
  const accountId = user?.id;
  const [diaries, setDiaries] = useState<ShelfDiary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [version, setVersion] = useState(0);
  const lifetime = useRef<AbortController | null>(null);
  const identity = useRef<{ key: CryptoKey | null; account?: string }>({ key: null });
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  useEffect(() => {
    if (!key || !accountId) return;
    let running = false;
    const online = async () => {
      const signal = lifetime.current?.signal;
      if (!signal || signal.aborted || running) return;
      running = true;
      try {
        const all: ShelfDiary[] = [];
        const seen = new Set<string>();
        let cursor: string | null = null;
        do {
          const page = await diaryService.list(cursor, signal);
          for (const envelope of page.diaries) {
            void personalisationStore.cache(accountId, envelope).catch(() => {});
            const row = await readDiary(key, accountId, envelope);
            all.push(await syncDraft(key, accountId, row, signal));
          }
          cursor = page.nextCursor;
          if (cursor && seen.has(cursor)) throw new Error('Invalid shelf cursor.');
          if (cursor) seen.add(cursor);
        } while (cursor && !signal.aborted);
        if (signal.aborted) return;
        setDiaries((current) => {
          const merged = new Map(current.map((row) => [row.id, row]));
          for (const row of all) if (!merged.has(row.id) || merged.get(row.id)!.revision <= row.revision) merged.set(row.id, row);
          return [...merged.values()];
        });
        setOffline(false);
      } catch { /* Keep the active editor and encrypted drafts intact. */ }
      finally { running = false; }
    };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [key, accountId]);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    if (identity.current.key !== key || identity.current.account !== accountId) {
      identity.current = { key, account: accountId };
      setDiaries([]);
    }
    setLoading(true); setError(''); setOffline(false);
    async function load() {
      if (!key || !accountId) {
        setError(!accountId ? 'Please sign in to view your bookshelf.' : 'Unlock your vault to view your bookshelf.');
        setLoading(false);
        return;
      }
      try {
        const all: ShelfDiary[] = [];
        const cursors = new Set<string>();
        let cursor: string | null = null;
        do {
          const page = await diaryService.list(cursor, controller.signal);
          for (const row of page.diaries) void personalisationStore.cache(accountId!, row).catch(() => {});
          const rows = await Promise.all(page.diaries.map((row) => readDiary(key!, accountId!, row)));
          if (controller.signal.aborted) return;
          all.push(...rows);
          cursor = page.nextCursor;
          if (cursor && cursors.has(cursor)) throw new Error('Invalid shelf cursor.');
          if (cursor) cursors.add(cursor);
        } while (cursor);
        // Replay only against the revision on which the encrypted draft was based.
        for (let i = 0; i < all.length && !controller.signal.aborted; i++) {
          all[i] = await syncDraft(key!, accountId!, all[i], controller.signal);
        }
        if (!controller.signal.aborted) setDiaries(all);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && ['NETWORK_ERROR', 'SERVICE_UNAVAILABLE', 'DATABASE_UNAVAILABLE'].includes(error.code)) {
          const cached = await personalisationStore.cached(accountId!).catch(() => [] as EncryptedDiary[]);
          if (controller.signal.aborted) return;
          if (cached.length) {
            const rows = await Promise.all(cached.map((row) => readDiary(key!, accountId!, row)));
            if (!controller.signal.aborted) { setDiaries(rows); setOffline(true); }
          } else setError(shelfErrorMessage(error));
        } else setError(shelfErrorMessage(error));
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [key, accountId, version]);

  const write = useCallback(async (id: string, metadata: DiaryMetadata, revision?: number) => {
    const signal = lifetime.current?.signal;
    if (!key || !accountId || !signal || signal.aborted) throw new DOMException('Locked', 'AbortError');
    const payload = await encryptMetadata(key, accountId, id, metadata);
    if (signal.aborted) throw new DOMException('Locked', 'AbortError');
    const { diary } = revision === undefined
      ? await diaryService.create(accountId, id, payload, signal)
      : await diaryService.update(accountId, id, revision, payload, signal);
    if (signal.aborted) throw new DOMException('Locked', 'AbortError');
    const row = await readDiary(key, accountId, diary);
    void personalisationStore.cache(accountId, diary).catch(() => {});
    if (signal.aborted) throw new DOMException('Locked', 'AbortError');
    setDiaries((current) => revision === undefined ? [...current.filter((d) => d.id !== id), row]
      : current.map((d) => d.id === id ? row : d));
  }, [key, accountId]);
  const value = useMemo<Library>(() => ({
    diaries, loading, error, offline, reload, create: (id, metadata) => write(id, metadata),
    update: (diary, metadata) => write(diary.id, metadata, diary.revision),
  }), [diaries, loading, error, offline, reload, write]);
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}
