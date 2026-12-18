import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { diaryService, type EncryptedDiary } from '../services/diaryService';
import { ApiError } from '../services/api';
import { decryptMetadata, encryptMetadata } from '../bookshelf/diaryCrypto';
import type { DiaryMetadata } from '../bookshelf/covers';

export type ShelfDiary = { id: string; revision: number; metadata: DiaryMetadata | null };
type Library = {
  diaries: ShelfDiary[]; loading: boolean; error: string; reload: () => void;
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

export function DiaryLibraryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { key } = useVault();
  const accountId = user?.id;
  const [diaries, setDiaries] = useState<ShelfDiary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const lifetime = useRef<AbortController | null>(null);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setDiaries([]); setLoading(true); setError('');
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
          const rows = await Promise.all(page.diaries.map((row) => readDiary(key!, accountId!, row)));
          if (controller.signal.aborted) return;
          all.push(...rows);
          cursor = page.nextCursor;
          if (cursor && cursors.has(cursor)) throw new Error('Invalid shelf cursor.');
          if (cursor) cursors.add(cursor);
        } while (cursor);
        if (!controller.signal.aborted) setDiaries(all);
      } catch (error) {
        if (!controller.signal.aborted) setError(shelfErrorMessage(error));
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
    if (signal.aborted) throw new DOMException('Locked', 'AbortError');
    setDiaries((current) => revision === undefined ? [...current.filter((d) => d.id !== id), row]
      : current.map((d) => d.id === id ? row : d));
  }, [key, accountId]);
  const value = useMemo<Library>(() => ({
    diaries, loading, error, reload, create: (id, metadata) => write(id, metadata),
    update: (diary, metadata) => write(diary.id, metadata, diary.revision),
  }), [diaries, loading, error, reload, write]);
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}
