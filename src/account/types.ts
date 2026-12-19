import type { Ciphertext } from '../crypto/crypto.types';
import type { CoverId } from '../bookshelf/covers';
import type { WritingFont } from '../writing/typography';

export type AccountPreferences = {
  defaultCover: CoverId; defaultFont: WritingFont; dateFormat: 'long' | 'day-first' | 'month-first' | 'iso';
  weekStart: 'monday' | 'sunday'; sound: boolean; reducedMotion: boolean; language: 'en' | 'hi';
  autoLockMinutes: 1 | 5 | 10 | 15 | 30; lockOnHidden: boolean; hidePreviews: boolean;
};
export const defaultAccountPreferences: AccountPreferences = {
  defaultCover: 'chestnut', defaultFont: 'Caveat', dateFormat: 'long', weekStart: 'monday',
  sound: false, reducedMotion: false, language: 'en', autoLockMinutes: 10, lockOnHidden: false, hidePreviews: true,
};
export type AccountProfile = { fullName: string; email: string; verified: boolean; createdAt: string;
  cipher: Ciphertext | null; lastBackupAt: string | null };
export type PrivateProfile = { bio: string; photo: string };
export type AccountData = { profile: AccountProfile; preferences: AccountPreferences; emailConfigured: boolean };
export type DeviceSession = { handle: string; browser: string; os: string; device: string; createdAt: string; lastSeenAt: string; current: boolean };
export type StorageUsage = { diaries: number; entries: number; photographs: number; entryBytes: number; attachmentBytes: number; otherBytes: number; totalBytes: number };
export type UnusedAttachment = { attachmentId: string; diaryId: string; entryId: string; abandonedAt: string };
