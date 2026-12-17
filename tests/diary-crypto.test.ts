// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { encryptMetadata, decryptMetadata } from '../src/bookshelf/diaryCrypto';
import { importAesKey } from '../src/crypto/encryption';
import { fromBase64Url, toBase64Url } from '../src/crypto/encoding';
import { getShelfLayout, BOOK_IMAGE, SHELF_IMAGE } from '../src/bookshelf/shelfLayout';
import { coverIds, validMetadata } from '../src/bookshelf/covers';

describe('encrypted diary metadata', () => {
  it('round-trips all covers and Unicode titles with fresh IVs and context binding', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const id = crypto.randomUUID();
    for (const cover of coverIds) {
      const metadata = { title: 'माझी डायरी · मेरी कहानी', cover };
      const first = await encryptMetadata(key, 'account-a', id, metadata);
      const second = await encryptMetadata(key, 'account-a', id, metadata);
      expect(first.iv).not.toBe(second.iv);
      const row = { ...first, diaryId: id, revision: 1 };
      expect(await decryptMetadata(key, 'account-a', row)).toEqual(metadata);
      await expect(decryptMetadata(key, 'account-b', row)).rejects.toThrow();
      await expect(decryptMetadata(key, 'account-a', { ...row, diaryId: crypto.randomUUID() })).rejects.toThrow();
      const bytes = fromBase64Url(first.encryptedMetadata);
      bytes[bytes.length - 1] ^= 1;
      await expect(decryptMetadata(key, 'account-a', { ...row, encryptedMetadata: toBase64Url(bytes) })).rejects.toThrow();
    }
  });
  it('rejects invalid titles and covers', () => {
    expect(validMetadata({ title: 'a'.repeat(61), cover: 'rose' })).toBe(false);
    expect(validMetadata({ title: 'Test', cover: 'unknown' })).toBe(false);
    expect(validMetadata({ title: ' Test ', cover: 'rose' })).toBe(false);
  });
});
it('anchors books to the rendered photograph at every viewport size', () => {
  for (const [w, h] of [[1920,1080],[1536,864],[1366,768],[1280,720],[768,1024],[390,844],[360,800],[2560,1080]]) {
    const l = getShelfLayout(w, h);
    expect(l.imageY + l.imageHeight * SHELF_IMAGE.front).toBeCloseTo(l.anchor);
    expect(l.bookTop + l.bookHeight * BOOK_IMAGE.base).toBeCloseTo(l.anchor);
    expect(l.bookTop + l.bookHeight * BOOK_IMAGE.ribbon).toBeLessThanOrEqual(h);
    expect(l.solidWidth * l.count + l.gap * (l.count - 1)).toBeLessThanOrEqual(l.available + .001);
    expect(l.left).toBeGreaterThanOrEqual(0);
    expect(l.left + l.available).toBeLessThanOrEqual(w);
  }
});
