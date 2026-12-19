import type { Mood, Weather } from './memory.types';

// Embedded SVGs keep the selected mood and weather off the network.
const files = import.meta.glob<string>('../assets/memories/*.svg', { eager: true, query: '?raw', import: 'default' });
const images = Object.fromEntries(Object.entries(files).map(([path, svg]) =>
  [path.split('/').pop()!.replace('.svg', ''), 'data:image/svg+xml,' + encodeURIComponent(svg)]));
export function memoryIllustrationUrl(mood?: Mood, weather?: Weather) {
  return mood ? images['mood-' + mood] : weather ? images['weather-' + weather] : undefined;
}
export function MemoryIllustration({ mood, weather, className = '' }: { mood?: Mood; weather?: Weather; className?: string }) {
  const src = memoryIllustrationUrl(mood, weather);
  return src ? <img className={'memory-illustration ' + className} src={src} alt="" draggable={false} /> : null;
}
