import { apiRequest } from '../services/api';
import type { AccountData, AccountPreferences, DeviceSession, StorageUsage, UnusedAttachment } from './types';
import type { Ciphertext } from '../crypto/crypto.types';

export async function accountMutation<T>(path: string, body?: object, method = 'POST', accountId?: string): Promise<T> {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf');
  return apiRequest<T>('/account' + path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
    ...(accountId ? { 'X-Expected-Account': accountId } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}
export const accountService = {
  emailStatus: (signal?: AbortSignal) => apiRequest<{ emailConfigured: boolean }>('/account/email-status', { signal }),
  get: (signal?: AbortSignal, accountId?: string) => apiRequest<AccountData>('/account', { signal, headers: accountId ? { 'X-Expected-Account': accountId } : {} }),
  profile: (accountId: string, fullName: string, profileCipher?: Ciphertext | null) => accountMutation('/profile', { fullName, ...(profileCipher === undefined ? {} : { profileCipher }) }, 'PATCH', accountId),
  preferences: (accountId: string, p: AccountPreferences) => accountMutation<{ preferences: AccountPreferences }>('/preferences', p, 'PUT', accountId),
  sessions: () => apiRequest<{ sessions: DeviceSession[] }>('/account/sessions'),
  storage: () => apiRequest<StorageUsage>('/account/storage'),
  unused: () => apiRequest<{ attachments: UnusedAttachment[] }>('/account/unused-attachments'),
};
