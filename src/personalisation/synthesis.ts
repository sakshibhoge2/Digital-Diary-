import { ambiences, effects } from './settings';
export type Sound = typeof effects[number] | typeof ambiences[number];
// Locally generated sound beds. These contain no microphone recordings.
export function synthesise(name: Sound, rate: number): Float32Array {
  const ambient = (ambiences as readonly string[]).includes(name);
  const index = ambient ? ambiences.indexOf(name as typeof ambiences[number]) : effects.indexOf(name as typeof effects[number]);
  const seconds = ambient ? 8 : [.8, .65, .7, .35, .38, .5][index];
  const samples = new Float32Array(Math.ceil(rate * seconds));
  let seed = 193 + index * 71, low = 0, mid = 0;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const tau = 2 * Math.PI;
  const events = Array.from({ length: ambient ? 30 : 8 }, () => ({
    at: random() * seconds, frequency: 300 + random() * 1700, duration: .015 + random() * .12,
  }));
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate, phase = t / seconds, noise = random() * 2 - 1;
    low += .025 * (noise - low); mid += .22 * (noise - mid);
    const hiss = noise - mid;
    let value = 0;
    if (ambient) {
      const wave = .5 + .5 * Math.sin(tau * phase * 3);
      if (index === 0) value = .17 * hiss + .28 * mid + .08 * low; // rainfall
      if (index === 1) value = .34 * low + .04 * mid; // fireplace
      if (index === 2) value = .16 * mid + .05 * Math.sin(tau * 137 * t) * (1 + Math.sin(tau * phase * 11)); // café
      if (index === 3) value = .14 * mid + .13 * low; // forest
      if (index === 4) value = .08 * mid + .09 * Math.sin(tau * 3100 * t) *
        Math.max(0, Math.sin(tau * phase * 23)) ** 9; // crickets
      if (index === 5) value = (.1 * hiss + .36 * mid + .4 * low) * (.2 + .8 * wave ** 2); // surf
    } else {
      const envelope = Math.sin(Math.PI * phase) ** 2;
      const movement = .45 + .55 * Math.sin(tau * phase * (index + 2)) ** 2;
      value = envelope * ((.23 + index * .025) * hiss + .28 * mid + .1 * low) * movement;
      if (index < 2) value += .2 * Math.sin(tau * (index ? 70 : 95) * t) * Math.exp(-t * 22);
    }
    samples[i] = Math.max(-.8, Math.min(.8, value));
  }
  if (ambient) {
    if (index === 0 || index === 1 || index === 3) for (const event of events) {
      const start = Math.floor(event.at * rate), end = Math.min(samples.length, start + Math.ceil(event.duration * rate));
      for (let i = start; i < end; i++) {
        const dt = (i - start) / rate, envelope = Math.sin(Math.PI * dt / event.duration) ** 2;
        const pulse = index === 1 ? (random() * 2 - 1) * .38
          : index === 3 ? .12 * Math.sin(tau * (event.frequency * dt + 1200 * dt * dt)) : .08;
        samples[i] = Math.max(-.8, Math.min(.8, samples[i] + envelope * pulse));
      }
    }
    // Crossfade the end into the start. The player loops from the end of the overlap.
    const overlap = Math.min(Math.floor(rate * .03), Math.floor(samples.length / 4));
    for (let i = 0; i < overlap; i++) {
      const f = i / Math.max(1, overlap - 1), j = samples.length - overlap + i;
      samples[j] = samples[j] * (1 - f) + samples[i] * f;
    }
  }
  return samples;
}
