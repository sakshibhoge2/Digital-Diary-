import { audioLoader } from './assets';
import { effects, volumeForAmbience, type Personalisation } from './settings';
import { synthesise, type Sound } from './synthesis';

// Each instance belongs to one unlocked diary or preview. No context is created
// until a user gesture explicitly activates sound.
export class DiaryAudio {
  private context: AudioContext | null = null;
  private ambient: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private sources = new Map<AudioBufferSourceNode, () => void>();
  private buffers = new Map<Sound, AudioBuffer>();
  private generation = 0;
  private enabled = false;
  async activate(settings: Personalisation['sound']) {
    if (typeof AudioContext === 'undefined') return;
    this.context ??= new AudioContext();
    const ctx = this.context;
    try { await ctx.resume(); } catch { return; }
    if (ctx !== this.context || ctx.state !== 'running') return;
    this.enabled = true;
    await this.configure(settings);
  }
  private fadeStop() {
    const old = this.ambient, ctx = this.context;
    this.ambient = null;
    if (!old || !ctx) return;
    const t = ctx.currentTime;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setTargetAtTime(0, t, .08);
    try { old.source.stop(t + .5); } catch { /* Already stopped. */ }
  }
  async configure(settings: Personalisation['sound']) {
    const ticket = ++this.generation;
    this.fadeStop();
    const volume = volumeForAmbience(settings);
    if (!this.enabled || !settings.ambient || !this.context || !volume) return;
    const ctx = this.context;
    const buffer = await this.buffer(settings.ambience);
    if (!buffer || ticket !== this.generation || this.context !== ctx) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = true;
    if (!audioLoader(settings.ambience)) source.loopStart = .03;
    gain.gain.value = 0;
    source.connect(gain).connect(ctx.destination);
    gain.gain.setTargetAtTime(volume / 100 * .35, ctx.currentTime, .12);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(); this.ambient = { source, gain };
  }
  private async buffer(name: Sound): Promise<AudioBuffer | null> {
    const ctx = this.context;
    if (!ctx) return null;
    const cached = this.buffers.get(name); if (cached) return cached;
    const loader = audioLoader(name);
    let result: AudioBuffer | null = null;
    if (loader) {
      try { result = await ctx.decodeAudioData(await (await fetch(await loader())).arrayBuffer()); }
      catch { return null; }
    } else {
      const data = synthesise(name, ctx.sampleRate);
      result = ctx.createBuffer(1, data.length, ctx.sampleRate);
      result.getChannelData(0).set(data);
    }
    if (this.context !== ctx) return null;
    if (result) this.buffers.set(name, result);
    return result;
  }
  async play(name: typeof effects[number], volume: number) {
    const ctx = this.context;
    if (!this.enabled || !ctx || ctx.state !== 'running' || !volume) return;
    const buffer = await this.buffer(name);
    if (!buffer || this.context !== ctx || !this.enabled) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; gain.gain.value = volume / 100 * .45;
    source.connect(gain).connect(ctx.destination);
    await new Promise<void>((resolve) => {
      this.sources.set(source, resolve);
      source.onended = () => { this.sources.delete(source); source.disconnect(); gain.disconnect(); resolve(); };
      source.start();
    });
  }
  dispose() {
    this.enabled = false; ++this.generation; this.fadeStop();
    for (const [source, resolve] of this.sources) { try { source.stop(); } catch { /* Already ended. */ } resolve(); }
    this.sources.clear(); this.buffers.clear();
    const ctx = this.context; this.context = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
}
