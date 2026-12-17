// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { vaultService } from '../src/services/vaultService';
import type { VaultEnvelope } from '../src/crypto/crypto.types';

afterEach(() => vi.unstubAllGlobals());
it('sends only the encrypted envelope and revision to vault endpoints', async () => {
  const bytes = (length: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(length))).toString('base64url');
  const envelope: VaultEnvelope = {
    encryptionVersion: 1, kdfAlgorithm: 'argon2id',
    kdfParameters: { memoryKiB: 65536, iterations: 3, parallelism: 1 },
    salt: bytes(16), encryptedMasterKey: bytes(48), masterKeyIV: bytes(12),
    recoveryEncryptedMasterKey: bytes(48), recoveryIV: bytes(12),
  };
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
    url.endsWith('/auth/csrf') ? { csrfToken: 'synthetic-csrf' } : { envelope: { ...envelope, revision: 1 } },
  ), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  await vaultService.setup('account-a', envelope);
  await vaultService.update('account-a', envelope, 1);
  const bodies = fetchMock.mock.calls.map((call) => (call as unknown as [string, RequestInit?])[1]?.body).filter(Boolean);
  expect(bodies.map((body) => JSON.parse(String(body)))).toEqual([envelope, { expectedRevision: 1, envelope }]);
  expect(fetchMock.mock.calls.map((call) => call[0]).every((url) => /\/(auth\/csrf|vault\/(setup|envelope))$/u.test(url))).toBe(true);
});
