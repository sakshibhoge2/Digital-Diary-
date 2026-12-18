// @vitest-environment node
import { describe, expect, it, vi, afterEach } from 'vitest';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { simplifyPoints, StrokeCapture } from '../src/drawing/FreehandEngine';
import { DrawingHistory, mapStrokes } from '../src/drawing/DrawingHistory';
import { eraseDrawings } from '../src/drawing/eraser';
import { validDrawings } from '../src/drawing/validation';
import { materializePage } from '../src/drawing/anchors';
import type { DrawingStroke, ProjectedStroke } from '../src/drawing/drawing.types';
import { hasWriting, newEntry, openEntry, sealEntry, validEntry } from '../src/writing/entry';
import { importAesKey } from '../src/crypto/encryption';
import { EntrySaver } from '../src/writing/EntrySaver';

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), get: vi.fn(), put: vi.fn(), remove: vi.fn() }));
vi.mock('../src/services/entryService', () => ({ entryService: mocks }));
vi.mock('../src/writing/drafts', () => ({ drafts: mocks }));
afterEach(() => { vi.clearAllMocks(); });
function stroke(id = 'one'): DrawingStroke {
  return { id, anchor: { position: 8, pageOffset: 0, page: 0, x: 54, y: 144 }, tool: 'pencil',
    color: '#202020', width: 3, opacity: .8, seed: 37, points: [[50, 250, .3], [250, 250, .8]] };
}
const projection = (s: DrawingStroke): ProjectedStroke => ({ stroke: s, page: 0, dx: 0, dy: 0 });

describe('private drawings', () => {
  it('uses pen pressure and a velocity fallback and simplifies without losing corners', () => {
    const pen = new StrokeCapture(); pen.add(0, 0, 1, .2, 'pen'); pen.add(20, 0, 2, .9, 'pen');
    expect(pen.finish().map((p) => p[2])).toEqual([.2, .9]);
    const mouse = new StrokeCapture(); mouse.add(0, 0, 1, .5, 'mouse'); mouse.add(100, 0, 11, .5, 'mouse');
    expect(mouse.finish()[1][2]).toBeLessThan(mouse.finish()[0][2]);
    expect(simplifyPoints([[0, 0, .5], [1, 0, .5], [2, 0, .5], [3, 8, .5]])).toHaveLength(3);
  });
  it('erases only the selected page and supports partial and whole strokes', () => {
    const a = stroke(), b = stroke('other'), all = [a, b];
    const path: [number, number, number][] = [[150, 230, 1], [150, 270, 1]];
    let n = 0;
    const partial = eraseDrawings(all, [projection(a)], path, 10, 'partial', () => String(++n));
    expect(partial).toHaveLength(3); expect(partial.at(-1)).toBe(b);
    expect(partial[0].points.at(-1)![0]).toBeLessThan(140);
    expect(partial[1].points[0][0]).toBeGreaterThan(160);
    expect(eraseDrawings(all, [projection(a)], path, 10, 'stroke')).toEqual([b]);
    expect(eraseDrawings(all, [], path, 10, 'partial')).toBe(all);
  });
  it('maps anchors through earlier text edits and preserves bounded undo and redo', () => {
    const original = [stroke()], mapping = new Mapping([new StepMap([2, 0, 5])]);
    const moved = mapStrokes(original, mapping);
    expect(moved[0].anchor.position).toBe(13); expect(original[0].anchor.position).toBe(8);
    const removed = mapStrokes(original, new Mapping([new StepMap([3, 10, 0])]));
    expect(removed[0].anchor.detached).toBe(true);
    const history = new DrawingHistory(); history.commit(original); history.map(mapping);
    const undo = history.undo([])!; expect(undo[0].anchor.position).toBe(13);
    expect(history.redo(undo)).toEqual([]); history.clear(); expect(history.canUndo()).toBe(false);
    for (let i = 0; i < 40; i++) history.commit(original);
    let count = 0; while (history.undo(original)) count++; expect(count).toBe(30);
  });
  it('maps text highlights and only materializes requested page fragments', () => {
    const marked: DrawingStroke = { ...stroke(), tool: 'highlighter', anchor: { ...stroke().anchor, kind: 'text' },
      textRange: { end: 14, offset: 12 } };
    const mapped = mapStrokes([marked], new Mapping([new StepMap([2, 0, 5])]));
    expect(mapped[0].anchor.position).toBe(13); expect(mapped[0].textRange?.end).toBe(19);
    const a = { ...marked, id: 'a:line:0', textRange: undefined, anchor: { ...marked.anchor, kind: 'page' as const } };
    const b = { ...a, id: 'a:line:1', anchor: { ...a.anchor, page: 1, pageOffset: 1 } };
    const views = [{ ...projection(a), sourceId: 'one' }, { ...projection(b), page: 1, sourceId: 'one' }];
    const all = [marked, stroke('other')];
    expect(materializePage(all, views, 0, new Set()).strokes).toBe(all);
    const result = materializePage(all, views, 0);
    expect(result.strokes).toHaveLength(3); expect(result.projected.map((p) => p.page)).toEqual([0, 1]);
    expect(result.strokes[2]).toBe(all[1]);
  });
  it('validates optional versioned drawings and encrypts them with the existing entry envelope', async () => {
    const old = newEntry(), doc = { ...old, drawings: { version: 1 as const, strokes: [stroke()] } };
    expect(validEntry(old)).toBe(true); expect(validEntry(doc)).toBe(true); expect(hasWriting(doc)).toBe(true);
    expect(validDrawings({ version: 2, strokes: [] })).toBe(false);
    expect(validDrawings({ version: 1, strokes: [{ ...stroke(), points: [[999, 2, .5]] }] })).toBe(false);
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const cipher = await sealEntry(key, 'account', 'diary', 'entry', doc);
    expect(JSON.stringify(cipher)).not.toContain('250');
    const row = { entryId: 'entry', encryptedPayload: cipher.ciphertext, iv: cipher.iv, encryptionVersion: 1 as const, revision: 1 };
    expect(await openEntry(key, 'account', 'diary', row)).toEqual(doc);
    await expect(openEntry(key, 'other', 'diary', row)).rejects.toThrow();
  });
  it('keeps oversized work in the encrypted draft path without sending it to the API', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const doc = { ...newEntry(), drawings: { version: 1 as const, strokes: [{ ...stroke(),
      points: Array.from({ length: 60000 }, (_, i): [number, number, number] => [i % 600, i % 800, .5]) }] } };
    const saver = new EntrySaver({ key, account: 'a', diary: 'd', entry: 'e', revision: 0, document: doc });
    saver.change(doc); expect(await saver.save()).toBe(false); expect(saver.failureReason).toBe('size');
    expect(mocks.put).toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled(); expect(saver.dirty).toBe(true);
    saver.dispose();
  });
});
