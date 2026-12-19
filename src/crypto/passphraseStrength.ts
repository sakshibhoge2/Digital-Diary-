// The local dictionaries are loaded only when setting or changing a passphrase.
// Run the estimate off the UI thread and terminate it on cancellation.
export function estimatePassphraseAsync(passphrase: string, signal?: AbortSignal): Promise<number> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  const worker = new Worker(new URL('../workers/passphraseStrength.worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const cleanup = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ score?: number }>) => {
      cleanup();
      if (Number.isInteger(event.data.score) && event.data.score! >= 0 && event.data.score! <= 4) resolve(event.data.score!);
      else reject(new Error('Passphrase assessment failed.'));
    };
    worker.onerror = () => { cleanup(); reject(new Error('Passphrase assessment failed.')); };
    worker.postMessage(passphrase);
  });
}
