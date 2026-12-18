// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { assetFor, catalog, collections } from '../src/studio/catalog';
import { validDecorations, type Decoration } from '../src/studio/decoration.types';
import { mapAnchored, nextOrder, reorderScrapbook, ScrapbookHistory, sortScrapbook } from '../src/studio/scrapbook';
import { newEntry, validEntry, hasWriting, sealEntry, openEntry } from '../src/writing/entry';
import { importAesKey } from '../src/crypto/encryption';
import type { Photo } from '../src/photos/photo.types';

const anchor = { position: 3, pageOffset: 0, page: 0, x: 300, y: 400, kind: 'text' as const };
function sticker(): Decoration {
  return { id: crypto.randomUUID(), assetId: catalog[0].id, anchor: { ...anchor }, x: 300, y: 400,
    width: 130, height: 160, rotation: 15, flipX: false, flipY: true, opacity: .7, layer: 'front', locked: false };
}
function photo(): Photo {
  return { id: crypto.randomUUID(), attachmentId: crypto.randomUUID(), anchor: { ...anchor }, x: 300, y: 400,
    width: 200, height: 200, rotation: 0, crop: [0, 0, 1, 1], frame: 'white', filter: 'original',
    brightness: 100, contrast: 100, saturation: 100, intensity: 100, caption: '', font: 'Caveat',
    ink: '#653C25', fontSize: 24, layer: 'front', locked: false };
}
describe('vintage stationery', () => {
  it('resolves the complete stable catalog and validates every collection', () => {
    expect(catalog).toHaveLength(48);
    expect(collections).toHaveLength(12);
    expect(new Set(catalog.map((a) => a.id)).size).toBe(48);
    for (const asset of catalog) {
      expect(assetFor(asset.id)).toBe(asset);
      expect(asset.url).toBeTruthy();
      expect(asset.path).not.toMatch(/^\/|\.\./);
      expect(validDecorations({ version: 1, items: [{ ...sticker(), assetId: asset.id }] })).toBe(true);
    }
  });
  it('accepts legacy entries and rejects unknown IDs, duplicates and unsafe transforms', () => {
    const d = sticker();
    expect(validEntry(newEntry())).toBe(true);
    expect(validEntry({ ...newEntry(), decorations: { version: 1, items: [d] } })).toBe(true);
    expect(hasWriting({ ...newEntry(), decorations: { version: 1, items: [d] } })).toBe(true);
    for (const patch of [{ assetId: 'https://example.test/a.png' }, { width: NaN }, { x: -1 },
      { opacity: 0 }, { rotation: 900 }, { order: -1 }, { flipX: 'true' }, { anchor: { ...anchor, position: 0 } }]) {
      expect(validDecorations({ version: 1, items: [{ ...d, ...patch }] })).toBe(false);
    }
    expect(validDecorations({ version: 1, items: [d, d] })).toBe(false);
  });
  it('maps anchors, handles deleted text and maintains mixed layer history', () => {
    const d = sticker(), p = photo(), mapping = new Mapping([new StepMap([2, 0, 5])]);
    expect(mapAnchored([d], mapping)[0].anchor.position).toBe(8);
    expect(mapAnchored([d], new Mapping([new StepMap([2, 3, 0])]))[0].anchor.detached).toBe(true);
    const initial = { photos: [p], decorations: [d] };
    const changed = reorderScrapbook(initial, d.id, -1);
    expect(sortScrapbook(changed.photos, changed.decorations).map((v) => v.item.id)).toEqual([d.id, p.id]);
    expect(nextOrder(changed, 'front')).toBeGreaterThan(changed.photos[0].order!);
    const history = new ScrapbookHistory();
    history.commit(initial); history.map(mapping);
    const restored = history.undo(changed)!;
    expect(restored.decorations[0].anchor.position).toBe(8);
    expect(history.redo(restored)).toEqual(changed);
    expect(reorderScrapbook({ photos: [p], decorations: [{ ...d, locked: true }] }, d.id, -1).decorations[0].locked).toBe(true);
    const elsewhere = { ...sticker(), order: 1500 }, first = { ...d, order: 2000 }, last = { ...sticker(), order: 3000 };
    const onPage = reorderScrapbook({ photos: [{ ...p, order: 1000 }], decorations: [elsewhere, first, last] },
      first.id, -1, new Set([p.id, first.id, last.id]));
    expect(sortScrapbook(onPage.photos, onPage.decorations).filter((v) => v.item.id !== elsewhere.id).map((v) => v.item.id))
      .toEqual([first.id, p.id, last.id]);
  });
  it('round trips placements inside the encrypted entry', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const d = sticker(), entry = { ...newEntry(), decorations: { version: 1 as const, items: [d] } };
    const sealed = await sealEntry(key, 'account', 'diary', 'entry', entry);
    expect(JSON.stringify(sealed)).not.toContain(d.assetId);
    const opened = await openEntry(key, 'account', 'diary', { entryId: 'entry', encryptedPayload: sealed.ciphertext,
      iv: sealed.iv, encryptionVersion: 1, revision: 1 });
    expect(opened).toEqual(entry);
  });
});
