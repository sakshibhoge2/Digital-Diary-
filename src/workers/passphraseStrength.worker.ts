import { estimatePassphrase } from '../crypto/passphraseEstimator';

self.onmessage = (event: MessageEvent<unknown>) => {
  try {
    if (typeof event.data !== 'string' || event.data.length > 1024) throw new Error('Invalid input.');
    self.postMessage({ score: estimatePassphrase(event.data) });
  } catch { self.postMessage({ error: true }); }
};
