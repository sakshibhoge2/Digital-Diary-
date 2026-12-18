// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { importAesKey } from '../src/crypto/encryption';
import { mapAnchored } from '../src/studio/scrapbook';
import { calendarKey, dateParts, daysInMonth, localCalendarDate, monthCells, onThisDay, searchEntry, shiftMonth } from '../src/memories/calendar';
import { validMemory, type Bookmark } from '../src/memories/memory.types';
import { newEntry, openEntry, sealEntry, validEntry, type EncryptedEntry } from '../src/writing/entry';
import { EntrySaver } from '../src/writing/EntrySaver';

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), get: vi.fn(), put: vi.fn(), remove: vi.fn() }));
vi.mock('../src/services/entryService', () => ({ entryService: mocks }));
vi.mock('../src/writing/drafts', () => ({ drafts: mocks }));
const bookmark = (): Bookmark => ({ id: crypto.randomUUID(), name: 'माझी आठवण', color: 'sage-green',
  anchor: { position: 5, pageOffset: 0, page: 0, x: 120, y: 200, kind: 'text' } });
const sample = () => ({ ...newEntry('2024-02-29'), title: 'पावसाची आठवण',
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A quiet garden. नमस्ते' }] }] },
  memory: { version: 1 as const, mood: 'happy' as const, weather: 'rainy' as const, favourite: true, bookmarks: [bookmark()] } });
const row = (c: { ciphertext: string; iv: string }, revision = 1): EncryptedEntry =>
  ({ entryId: 'entry', encryptedPayload: c.ciphertext, iv: c.iv, encryptionVersion: 1, revision });

describe('local calendar', () => {
  it('handles Gregorian leap years, year boundaries and Monday-first grids', () => {
    expect([1900, 2000, 2024, 2100].map((y) => daysInMonth(y, 2))).toEqual([28, 29, 29, 28]);
    expect(dateParts('2023-02-29')).toBeNull();
    expect(dateParts('2024-02-29')).toEqual([2024, 2, 29]);
    expect(dateParts('0000-01-01')).toBeNull();
    expect(shiftMonth(2024, 1, -1)).toEqual([2023, 12]);
    expect(shiftMonth(2024, 12, 1)).toEqual([2025, 1]);
    expect(monthCells(2024, 2).filter(Boolean)).toHaveLength(29);
    expect(monthCells(2024, 2).slice(0, 4)).toEqual([null, null, null, 1]);
    expect(calendarKey(7, 2, 3)).toBe('0007-02-03');
    expect(localCalendarDate(7, 2, 3).getFullYear()).toBe(7);
  });
  it('uses local dates on either side of UTC midnight', () => {
    const script = "import {localDate} from './src/memories/calendar.ts'; console.log(localDate(new Date('2024-03-01T00:30:00Z')))";
    const inZone = (TZ: string) => execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script],
      { env: { ...process.env, TZ }, encoding: 'utf8' }).trim();
    expect(inZone('America/Los_Angeles')).toBe('2024-02-29');
    expect(inZone('Asia/Kolkata')).toBe('2024-03-01');
  });
  it('returns only actual earlier anniversaries, including leap days', () => {
    const entries = ['2020-02-29', '2024-02-29', '2028-02-29', '2023-02-28', ''].map((date) =>
      ({ document: { ...newEntry(date), title: date } }));
    expect(onThisDay(entries, '2024-02-29').map((e) => e.document.date)).toEqual(['2020-02-29']);
    expect(onThisDay(entries, '')).toEqual([]);
  });
});
describe('private memory metadata', () => {
  it('searches Unicode text, captions, dates, moods, bookmarks and favourites locally', () => {
    const doc = sample();
    const photo = { caption: 'वसंत का फूल' };
    const searchable = { ...doc, photos: { version: 1 as const, items: [photo] } } as unknown as typeof doc;
    for (const query of ['garden', 'नमस्ते', 'पावसाची', 'वसंत का फूल', '2024-02-29', '२०२४-०२-२९',
      'happy', 'खुश', 'माझी आठवण', 'favourite', 'बारिश']) expect(searchEntry(searchable, query)).toBe(true);
    expect(searchEntry(searchable, 'private missing')).toBe(false);
  });
  it('validates metadata and maps ribbon anchors through edits', () => {
    const b = bookmark(), mapping = new Mapping();
    mapping.appendMap(new StepMap([2, 0, 3]));
    expect(mapAnchored([b], mapping)[0].anchor.position).toBe(8);
    expect(validMemory({ version: 1, bookmarks: [b] })).toBe(true);
    expect(validMemory({ version: 1, bookmarks: [b, b] })).toBe(false);
    expect(validMemory({ version: 1, mood: 'invented' })).toBe(false);
    expect(validMemory({ version: 1, bookmarks: [{ ...b, anchor: { ...b.anchor, x: NaN } }] })).toBe(false);
    expect(validEntry(sample())).toBe(true);
  });
  it('round-trips private metadata and preserves unknown dates on old entries', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32))), doc = sample();
    const cipher = await sealEntry(key, 'account', 'diary', 'entry', doc);
    expect(cipher.ciphertext).not.toContain(doc.title);
    expect(cipher.ciphertext).not.toContain(doc.memory.bookmarks[0].name);
    expect(await openEntry(key, 'account', 'diary', row(cipher))).toEqual(doc);
    await expect(openEntry(key, 'other', 'diary', row(cipher))).rejects.toThrow();
    const { date: _date, ...old } = newEntry('2020-01-01');
    const legacy = await sealEntry(key, 'account', 'diary', 'entry', old);
    const restored = await openEntry(key, 'account', 'diary', row(legacy));
    expect(restored.date).toBe('');
    expect(restored.memory).toBeUndefined();
    expect(validEntry(restored)).toBe(true);
  });
  it('retains memory metadata in encrypted conflict recovery', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32))), doc = sample();
    const remote = await sealEntry(key, 'a', 'd', 'entry', { ...doc, title: 'remote' });
    const { ApiError } = await import('../src/services/api');
    mocks.update.mockRejectedValueOnce(new ApiError('REVISION_CONFLICT', 'Conflict'));
    mocks.get.mockResolvedValueOnce({ entry: row(remote, 2) });
    const saver = new EntrySaver({ key, account: 'a', diary: 'd', entry: 'entry', revision: 1, document: doc });
    saver.change(doc);
    expect(await saver.save()).toBe(false);
    expect(saver.snapshot()).toBe('conflict');
    expect(saver.dirty).toBe(true);
    saver.dispose();
    vi.clearAllMocks();
  });
});
