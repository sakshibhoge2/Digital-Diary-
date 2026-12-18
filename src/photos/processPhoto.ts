import { MAX_SOURCE, processImage, type ProcessedPhoto } from './imageProcessing';

export async function processPhoto(file: Blob, signal: AbortSignal): Promise<ProcessedPhoto> {
  if (!file.size || file.size > MAX_SOURCE) throw new Error('Images must be 20 MB or smaller.');
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return processImage(bytes);
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
    const abort = () => { finish(); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ result?: ProcessedPhoto; error?: string }>) => {
      finish(); if (event.data.result) resolve(event.data.result); else reject(new Error(event.data.error || 'Image processing failed.'));
    };
    worker.onerror = () => { finish(); reject(new Error('Image processing failed in the browser.')); };
    worker.postMessage(bytes, [bytes]);
  });
}
