import { processImage } from './imageProcessing';

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const result = await processImage(event.data);
    self.postMessage({ result }, { transfer: [result.photo, result.thumbnail] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Image processing failed.' });
  }
};
