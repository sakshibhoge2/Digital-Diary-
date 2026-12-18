import type { EntryDocument } from '../writing/entry';
import type { Bookmark, MemoryMetadata, RibbonColor } from './memory.types';

export const memoryViews = ['calendar', 'memories', 'index', 'search', 'favourites', 'bookmarks', 'details'] as const;
export type MemoryView = 'writing' | typeof memoryViews[number];
export type MemoryEntry = { id: string; document: EntryDocument | null };
export type MemoryJump = { bookmark: string; nonce: number };
export type MemoryNavigation = {
  view: MemoryView; date: string; entries: MemoryEntry[]; currentId: string; jump: MemoryJump | null;
  vaultKey: CryptoKey; account: string; diary: string;
  onView: (view: MemoryView) => void; onDate: (date: string) => void;
  onOpen: (id: string, bookmark?: string) => void; onNew: (date: string) => void;
};
export type MemoryActions = {
  update: (memory: MemoryMetadata) => void;
  addBookmark: (name: string, color: RibbonColor, slot: number) => void;
  updateBookmark: (id: string, patch: Partial<Pick<Bookmark, 'name' | 'color'>>) => void;
  removeBookmark: (id: string) => void;
};
