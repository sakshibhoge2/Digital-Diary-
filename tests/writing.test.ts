// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importAesKey } from '../src/crypto/encryption';
import { newEntry, openEntry, sealEntry, validEntry, type EncryptedEntry } from '../src/writing/entry';
import { EntrySaver } from '../src/writing/EntrySaver';
import { ApiError } from '../src/services/api';
import { getSchema } from '@tiptap/core';
import { writingExtensions } from '../src/writing/editorExtensions';

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), get: vi.fn(), put: vi.fn(), remove: vi.fn() }));
vi.mock('../src/services/entryService', () => ({ entryService: mocks }));
vi.mock('../src/writing/drafts', () => ({ drafts: mocks }));
afterEach(() => { vi.clearAllMocks(); });
const key = () => importAesKey(crypto.getRandomValues(new Uint8Array(32)));
const row = (id: string, c: { ciphertext: string; iv: string }, revision: number): EncryptedEntry =>
  ({ entryId: id, encryptedPayload: c.ciphertext, iv: c.iv, encryptionVersion: 1, revision });

describe('private writing', () => {
  it('accepts the editor schema with formatting and rejects malformed structures', () => {
    const schema = getSchema(writingExtensions);
    const marks = [schema.marks.bold.create(), schema.marks.italic.create(), schema.marks.underline.create(),
      schema.marks.strike.create(), schema.marks.highlight.create({ color: '#F1D78A' }),
      schema.marks.textStyle.create({ fontFamily: 'Kalam', fontSize: '26px', color: '#832D3B' })];
    const content = schema.nodes.doc.create(null, schema.nodes.paragraph.create({ textAlign: 'center' },
      [schema.text('मराठी हिंदी 🌼', marks), schema.nodes.hardBreak.create()])).toJSON();
    expect(validEntry({ ...newEntry(), content })).toBe(true);
    expect(validEntry({ ...newEntry(), content: { type: 'doc', content: [{ type: 'paragraph', content: [null] }] } })).toBe(false);
    expect(validEntry({ ...newEntry(), content: { type: 'doc', content: [{ type: 'text', text: 'invalid' }] } })).toBe(false);
  });
  it('binds the complete structured document to account, diary and entry', async () => {
    const k = await key(), doc = { ...newEntry(), title: 'माझी डायरी 🌼',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'नमस्ते' }] }] } };
    expect(validEntry(doc)).toBe(true);
    const a = await sealEntry(k, 'account', 'diary', 'entry', doc);
    const b = await sealEntry(k, 'account', 'diary', 'entry', doc);
    expect(a.iv).not.toBe(b.iv);
    expect(await openEntry(k, 'account', 'diary', row('entry', a, 1))).toEqual(doc);
    await expect(openEntry(k, 'other', 'diary', row('entry', a, 1))).rejects.toThrow();
    await expect(openEntry(k, 'account', 'other', row('entry', a, 1))).rejects.toThrow();
    await expect(openEntry(k, 'account', 'diary', row('other', a, 1))).rejects.toThrow();
    expect(validEntry({ ...doc, content: { type: 'doc', content: [{ type: 'image', attrs: { src: 'https://example.test' } }] } })).toBe(false);
  });
  it('serializes writes and preserves newer edits while a request is in flight', async () => {
    const k = await key(), initial = { ...newEntry(), title: 'First' };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    mocks.create.mockImplementation(async (_a, _d, id, c) => { await gate; return { entry: row(id, c, 1) }; });
    mocks.update.mockImplementation(async (_a, _d, id, rev, c) => ({ entry: row(id, c, rev + 1) }));
    const saver = new EntrySaver({ key: k, account: 'a', diary: 'd', entry: 'e', revision: 0, document: initial });
    saver.change(initial);
    const first = saver.save();
    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    saver.change({ ...initial, title: 'Second' });
    const second = saver.save();
    release();
    expect(await first).toBe(true); expect(await second).toBe(true);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][3]).toBe(1);
    expect(saver.dirty).toBe(false); saver.dispose();
  });
  it('retains conflicts until explicitly resolved', async () => {
    const k = await key(), doc = { ...newEntry(), title: 'Private' };
    const remoteCipher = await sealEntry(k, 'a', 'd', 'e', { ...doc, title: 'Remote' });
    mocks.update.mockRejectedValueOnce(new ApiError('REVISION_CONFLICT', 'Conflict'));
    mocks.get.mockResolvedValue({ entry: row('e', remoteCipher, 3) });
    const saver = new EntrySaver({ key: k, account: 'a', diary: 'd', entry: 'e', revision: 1, document: doc });
    saver.change(doc);
    expect(await saver.save()).toBe(false); expect(saver.snapshot()).toBe('conflict');
    expect(saver.dirty).toBe(true);
    mocks.update.mockResolvedValueOnce({ entry: row('e', remoteCipher, 4) });
    await saver.keepMine();
    expect(mocks.update.mock.calls[1][3]).toBe(3);
    expect(saver.dirty).toBe(false); saver.dispose();
  });
  it('recognizes an identical committed document encrypted with a different IV', async () => {
    const k = await key(), doc = { ...newEntry(), title: 'Recovered' };
    const remote = await sealEntry(k, 'a', 'd', 'e', doc);
    mocks.update.mockRejectedValueOnce(new ApiError('REVISION_CONFLICT', 'Conflict'));
    mocks.get.mockResolvedValueOnce({ entry: row('e', remote, 2) });
    const saver = new EntrySaver({ key: k, account: 'a', diary: 'd', entry: 'e', revision: 1, document: doc });
    saver.change(doc);
    expect(await saver.save()).toBe(true);
    expect(saver.snapshot()).toBe('saved');
    expect(saver.dirty).toBe(false);
    saver.dispose();
  });
});
