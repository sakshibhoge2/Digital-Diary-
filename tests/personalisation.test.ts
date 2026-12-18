// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptMetadata, encryptMetadata } from '../src/bookshelf/diaryCrypto';
import { validMetadata, type DiaryMetadata } from '../src/bookshelf/covers';
import { importAesKey } from '../src/crypto/encryption';
import { defaultPersonalisation, paperSpacing, validPersonalisation, validSignature, volumeForAmbience, volumeForEffect } from '../src/personalisation/settings';
import { coverLines, coverPositions, embossColours } from '../src/personalisation/coverDesign';
import { newEntry, validEntry } from '../src/writing/entry';
import { DiaryAudio } from '../src/personalisation/DiaryAudio';
import { synthesise } from '../src/personalisation/synthesis';
import { ambienceFiles, effectFiles, environmentFiles, environmentLoader, environmentThumbnail } from '../src/personalisation/assets';
import { deskCatalog } from '../src/personalisation/deskCatalog';

describe('diary personalisation', () => {
  it('keeps legacy metadata valid and independent defaults isolated', () => {
    expect(validMetadata({ title: 'Legacy', cover: 'rose' })).toBe(true);
    const a = defaultPersonalisation(), b = defaultPersonalisation();
    a.cover.owner = 'Synthetic owner'; a.paper.layout = 'Square grid';
    expect(b.cover.owner).toBe(''); expect(b.paper.layout).toBe('Ruled');
    expect(validPersonalisation(a)).toBe(true); expect(validPersonalisation(b)).toBe(true);
  });
  it('encrypts private settings and binds them to the account and diary', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const a = defaultPersonalisation();
    a.cover.owner = 'Synthetic owner'; a.cover.initials = 'SO'; a.ownership.quote = 'Private quotation';
    a.signature.strokes = [[[.1, .2, .5], [.3, .4, .8]]];
    const metadata: DiaryMetadata = { title: 'Private title', cover: 'emerald', personalisation: a };
    const payload = await encryptMetadata(key, 'account', 'diary-a', metadata);
    expect(JSON.stringify(payload)).not.toContain('Private');
    expect(JSON.stringify(payload)).not.toContain('Synthetic');
    const row = { ...payload, diaryId: 'diary-a', revision: 1 };
    expect(await decryptMetadata(key, 'account', row)).toEqual(metadata);
    await expect(decryptMetadata(key, 'account', { ...row, diaryId: 'diary-b' })).rejects.toThrow();
    await expect(decryptMetadata(key, 'other', row)).rejects.toThrow();
    const other = { title: 'Other', cover: 'black' as const, personalisation: defaultPersonalisation() };
    const second = await encryptMetadata(key, 'account', 'diary-b', other);
    expect(await decryptMetadata(key, 'account', { ...second, diaryId: 'diary-b', revision: 1 })).toEqual(other);
  });
  it('validates signatures and restores vector points without accepting invalid values', () => {
    const p = defaultPersonalisation();
    p.signature.strokes = [[[.1, .2, .4], [.2, .4, .8]]];
    expect(validSignature(JSON.parse(JSON.stringify(p.signature)))).toBe(true);
    expect(validSignature({ ...p.signature, strokes: [[[2, 0, .5]]] })).toBe(false);
    expect(validPersonalisation({ ...p, paper: { ...p.paper, opacity: 100 } })).toBe(false);
    expect(validPersonalisation({ ...p, ownership: { ...p.ownership, image: 'https://example.test/photo' } })).toBe(false);
    const entry = newEntry('2026-01-01', p);
    entry.content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'signature', attrs: { signature: p.signature } }] }] };
    expect(validEntry(entry)).toBe(true);
  });
  it('keeps cover choices and layout defaults consistent without rewriting rich text', () => {
    const p = defaultPersonalisation();
    p.cover = { ...p.cover, owner: 'Owner', initials: 'OD', subtitle: 'Notes', position: 'Lower', embossing: 'Silver' };
    expect(coverLines('Title', p)).toEqual(['Title', 'OD', 'Owner', 'Notes']);
    expect(coverPositions[p.cover.position]).toBeGreaterThan(coverPositions.Upper);
    expect(embossColours[p.cover.embossing]).toHaveLength(2);
    p.paper.layout = 'Wide ruled'; expect(paperSpacing(p.paper)).toBe(45);
    p.paper.layout = 'College ruled'; expect(paperSpacing(p.paper)).toBeLessThan(36);
    p.handwriting.font = 'Kalam'; p.handwriting.size = 28; p.handwriting.ink = '#123456';
    const entry = newEntry('2026-01-01', p);
    expect(entry.preferences).toEqual({ font: 'Kalam', size: 28, ink: '#123456' });
    entry.content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Private', marks: [{ type: 'bold' }] }] }] };
    const before = structuredClone(entry);
    p.handwriting.font = 'Caveat'; p.paper.margin = 15;
    expect(entry).toEqual(before); expect(validEntry(entry)).toBe(true);
  });
  it('provides a thumbnail for every desk and lazy loaders for the seven alternate photographs', () => {
    expect(environmentFiles).toHaveLength(8); expect(effectFiles).toHaveLength(6); expect(ambienceFiles).toHaveLength(6);
    expect(environmentLoader(deskCatalog[0].name)).toBeUndefined();
    for (const [index, desk] of deskCatalog.entries()) {
      expect(environmentThumbnail(desk.name)).toBeTruthy();
      if (index) expect(environmentLoader(desk.name)).toBeTypeOf('function');
    }
  });
  it('generates distinct bounded sound beds with a continuous loop boundary', () => {
    const rain = synthesise('Soft rainfall', 8000), ocean = synthesise('Ocean waves', 8000);
    expect(rain.length).toBe(64000); expect(rain).not.toEqual(ocean);
    expect(rain.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= .8)).toBe(true);
    const overlap = Math.floor(8000 * .03);
    expect(rain[rain.length - 1]).toBeCloseTo(rain[overlap - 1], 5);
    expect(synthesise('Turning paper', 8000).length).toBeLessThan(rain.length);
  });
  it('keeps individual sound volumes and mutes independent', () => {
    const p = defaultPersonalisation();
    p.sound.effectVolumes = { 'Turning paper': 40 };
    p.sound.ambienceVolumes = { 'Soft rainfall': 50 };
    p.sound.mutedEffects = ['Opening diary'];
    expect(volumeForEffect(p.sound, 'Turning paper')).toBe(18);
    expect(volumeForEffect(p.sound, 'Opening diary')).toBe(0);
    expect(volumeForEffect(p.sound, 'Closing diary')).toBe(45);
    expect(volumeForAmbience(p.sound)).toBe(15);
    p.sound.mutedAmbiences = ['Soft rainfall'];
    expect(volumeForAmbience(p.sound)).toBe(0);
    p.sound.ambience = 'Fireplace'; expect(volumeForAmbience(p.sound)).toBe(30);
    expect(validPersonalisation(p)).toBe(true);
    expect(validPersonalisation({ ...p, sound: { ...p.sound, effectVolumes: { 'Turning paper': 101 } } })).toBe(false);
  });
});

class FakeSource {
  static all: FakeSource[] = [];
  stopped = false; onended: (() => void) | null = null; buffer: unknown; loop = false;
  constructor() { FakeSource.all.push(this); }
  connect() { return { connect: () => {} }; } disconnect() {} start() {} stop() { this.stopped = true; }
}
class FakeContext {
  static all: FakeContext[] = [];
  state = 'suspended'; sampleRate = 8000; currentTime = 0; destination = {};
  constructor() { FakeContext.all.push(this); }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
  createBuffer(_channels: number, length: number) { const data = new Float32Array(length); return { getChannelData: () => data }; }
  createBufferSource() { return new FakeSource(); }
  createGain() { return { gain: { value: 0, cancelScheduledValues() {}, setTargetAtTime() {} }, connect: () => {}, disconnect() {} }; }
}
afterEach(() => { vi.unstubAllGlobals(); FakeContext.all = []; FakeSource.all = []; });
it('creates audio only after activation and stops sources on lock/disposal', async () => {
  vi.stubGlobal('AudioContext', FakeContext);
  const audio = new DiaryAudio(), sound = { ...defaultPersonalisation().sound, ambient: true };
  await audio.play('Opening diary', 50); expect(FakeContext.all).toHaveLength(0);
  await audio.activate(sound);
  const playing = audio.play('Turning paper', 50);
  await Promise.resolve(); await Promise.resolve();
  audio.dispose(); await playing;
  expect(FakeContext.all[0].state).toBe('closed');
  expect(FakeSource.all.every((source) => source.stopped)).toBe(true);
});
