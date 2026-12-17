import { validateKdf, type KdfParameters } from './crypto.types';
import { importAesKey } from './encryption';
import { utf8 } from './encoding';

export async function derivePassphraseKey(
  passphrase: string, salt: Uint8Array<ArrayBuffer>, parameters: KdfParameters, signal?: AbortSignal,
): Promise<CryptoKey> {
  validateKdf(parameters);
  if (salt.length !== 16 || !passphrase || utf8.encode(passphrase).length > 1024) throw new Error('Invalid key derivation input.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const worker = new Worker(new URL('../workers/keyDerivation.worker.ts', import.meta.url), { type: 'module' });
  const bytes = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const cleanup = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ bytes?: Uint8Array<ArrayBuffer>; error?: boolean }>) => {
      cleanup();
      if (event.data.bytes instanceof Uint8Array && event.data.bytes.length === 32) resolve(event.data.bytes);
      else reject(new Error('Key derivation failed.'));
    };
    worker.onerror = () => { cleanup(); reject(new Error('Key derivation failed.')); };
    worker.postMessage({ passphrase, salt, parameters });
  });
  try { return await importAesKey(bytes); }
  finally { bytes.fill(0); }
}
