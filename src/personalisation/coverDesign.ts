import { defaultPersonalisation, type Personalisation } from './settings';
export const embossColours: Record<Personalisation['cover']['embossing'], [string, string]> = {
  'Antique gold': ['#ffe2a0', '#bb873c'], 'Rose gold': ['#ffd7c4', '#b96f64'],
  Silver: ['#f3f4f0', '#858c8f'], Copper: ['#f7b087', '#a85d38'],
  'Blind leather embossing': ['#976b50', '#4b2b1b'],
};
export const coverPositions = { Upper: .335, Centre: .49, Lower: .63 } as const;
export function coverDesign(settings?: Personalisation) { return settings?.cover ?? defaultPersonalisation().cover; }
export function coverLines(title: string, settings?: Personalisation) {
  const c = coverDesign(settings);
  return [title, c.initials, c.owner, c.subtitle].filter(Boolean);
}
export function coverCssPosition(settings: Personalisation) {
  return (0.024 + .808 * coverPositions[settings.cover.position]) * 100;
}
