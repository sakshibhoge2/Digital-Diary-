// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { importAesKey } from '../src/crypto/encryption';
import { encryptPhoto, decryptPhoto } from '../src/photos/attachmentCrypto';
import { imageHeader } from '../src/photos/imageProcessing';
import { validPhotos, type Photo } from '../src/photos/photo.types';
import { newEntry, validEntry } from '../src/writing/entry';
import { mapPhotos, PhotoHistory } from '../src/photos/photoLayout';
import { fitPhoto } from '../src/photos/geometry';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { processPhoto } from '../src/photos/processPhoto';

function png(width: number, height: number) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  bytes.set([73, 72, 68, 82], 12);
  const v = new DataView(bytes.buffer); v.setUint32(16, width); v.setUint32(20, height);
  return bytes;
}
function sample(): Photo {
  return { id: crypto.randomUUID(), attachmentId: crypto.randomUUID(),
    anchor: { position: 1, pageOffset: 0, page: 0, x: 300, y: 400, kind: 'page' },
    x: 300, y: 400, width: 200, height: 250, rotation: 15, crop: [0, 0, 1, 1], frame: 'cream',
    filter: 'vintage', brightness: 100, contrast: 100, saturation: 100, intensity: 100,
    caption: 'माझी आठवण 🌼', font: 'Caveat', ink: '#653C25', fontSize: 24, layer: 'front', locked: false };
}
describe('encrypted scrapbook', () => {
  it('checks signatures and dimensions before decoding', () => {
    expect(imageHeader(png(1920, 1080))).toEqual({ type: 'image/png', width: 1920, height: 1080 });
    expect(() => imageHeader(png(10000, 10000))).toThrow();
    expect(() => imageHeader(png(0, 2))).toThrow();
    expect(() => imageHeader(new Uint8Array([1, 2, 3]))).toThrow();
    const jpeg = new Uint8Array([255, 216, 255, 192, 0, 8, 8, 0, 20, 0, 30, 0]);
    expect(imageHeader(jpeg)).toEqual({ type: 'image/jpeg', width: 30, height: 20 });
    const webp = new Uint8Array(30);
    webp.set([...Buffer.from('RIFF')], 0); webp.set([...Buffer.from('WEBPVP8X')], 8);
    webp[24] = 99; webp[27] = 49;
    expect(imageHeader(webp)).toEqual({ type: 'image/webp', width: 100, height: 50 });
  });
  it('rejects oversized files before decoding', async () => {
    await expect(processPhoto(new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]), new AbortController().signal))
      .rejects.toThrow('20 MB');
  });
  it('binds independently encrypted images and thumbnails to every identifier and purpose', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const context = { account: 'a', diary: 'd', entry: 'e' }, id = crypto.randomUUID();
    const bytes = new Uint8Array([1, 8, 9, 10]).buffer;
    const full = await encryptPhoto(key, bytes, context, id, 'photo');
    const thumb = await encryptPhoto(key, bytes, context, id, 'thumbnail');
    const again = await encryptPhoto(key, bytes, context, id, 'photo');
    expect(full.iv).not.toBe(thumb.iv); expect(full.iv).not.toBe(again.iv);
    expect([...new Uint8Array(await (await decryptPhoto(key, full.data, full.iv, context, id, 'photo')).arrayBuffer())]).toEqual([8, 9, 10]);
    for (const changed of [{ ...context, account: 'b' }, { ...context, diary: 'other' }, { ...context, entry: 'other' }]) {
      await expect(decryptPhoto(key, full.data, full.iv, changed, id, 'photo')).rejects.toThrow();
    }
    await expect(decryptPhoto(key, full.data, full.iv, context, crypto.randomUUID(), 'photo')).rejects.toThrow();
    await expect(decryptPhoto(key, full.data, full.iv, context, id, 'thumbnail')).rejects.toThrow();
  });
  it('validates private layout and keeps transformation history', () => {
    const photo = sample(), doc = { ...newEntry(), photos: { version: 1 as const, items: [photo] } };
    expect(validPhotos(doc.photos)).toBe(true); expect(validEntry(doc)).toBe(true);
    expect(validPhotos({ version: 1, items: [photo, photo] })).toBe(false);
    expect(validPhotos({ version: 1, items: [{ ...photo, crop: [.8, 0, .8, 1] }] })).toBe(false);
    expect(validPhotos({ version: 1, items: [{ ...photo, width: NaN }] })).toBe(false);
    const history = new PhotoHistory(); history.commit([photo]);
    const moved = [{ ...photo, x: 350 }]; expect(history.undo(moved)).toEqual([photo]);
    expect(history.redo([photo])).toEqual(moved);
  });
  it('maps text anchors and keeps rotated photos within the paper', () => {
    const photo = sample(); photo.anchor = { ...photo.anchor, kind: 'text', position: 4 };
    const mapped = mapPhotos([photo], new Mapping([new StepMap([2, 0, 3])]));
    expect(mapped[0].anchor.position).toBe(7);
    const removed = mapPhotos([photo], new Mapping([new StepMap([2, 5, 0])]));
    expect(removed[0].anchor.detached).toBe(true);
    const g = fitPhoto({ x: 0, y: 800, width: 250, height: 300, rotation: 45 });
    const extent = (g.width + g.height) / Math.sqrt(2) / 2;
    expect(g.x).toBeGreaterThanOrEqual(extent - .001);
    expect(g.y).toBeLessThanOrEqual(800 - extent + .001);
  });
});
