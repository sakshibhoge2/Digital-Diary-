import { apiRequest } from './api';
import { validateStoredEnvelope } from '../crypto/keyManagement';
import type { StoredVaultEnvelope, VaultEnvelope } from '../crypto/crypto.types';

async function mutation(accountId: string, envelope: VaultEnvelope, revision?: number, signal?: AbortSignal): Promise<StoredVaultEnvelope> {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal });
  const result = await apiRequest<{ envelope: unknown }>(revision === undefined ? '/vault/setup' : '/vault/envelope', {
    method: revision === undefined ? 'POST' : 'PUT',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'X-Expected-Account': accountId },
    body: JSON.stringify(revision === undefined ? envelope : { expectedRevision: revision, envelope }),
  });
  validateStoredEnvelope(result.envelope);
  return result.envelope;
}

export const vaultService = {
  status: (signal?: AbortSignal) => apiRequest<{ exists: boolean; revision?: number }>('/vault/status', { signal }),
  async envelope(signal?: AbortSignal) {
    const result = await apiRequest<{ envelope: unknown }>('/vault/envelope', { signal });
    validateStoredEnvelope(result.envelope);
    return result.envelope;
  },
  setup: (accountId: string, envelope: VaultEnvelope, signal?: AbortSignal) => mutation(accountId, envelope, undefined, signal),
  update: (accountId: string, envelope: VaultEnvelope, revision: number, signal?: AbortSignal) => mutation(accountId, envelope, revision, signal),
};
