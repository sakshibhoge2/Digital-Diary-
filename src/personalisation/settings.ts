import { fonts, sizes, type WritingFont } from '../writing/typography';
import { ribbonColors, type RibbonColor } from '../memories/memory.types';
import { deskCatalog } from './deskCatalog';

export const paperThemes = ['Classic ivory', 'Antique parchment', 'Warm cream', 'Blush pink', 'Sage green', 'Lavender', 'Vintage aged paper', 'Clean white', 'Midnight dark paper'] as const;
export const paperLayouts = ['Blank', 'Ruled', 'Dotted', 'Square grid', 'Wide ruled', 'College ruled'] as const;
export const embossing = ['Antique gold', 'Rose gold', 'Silver', 'Copper', 'Blind leather embossing'] as const;
export const positions = ['Upper', 'Centre', 'Lower'] as const;
export const environments = deskCatalog.map((desk) => desk.name);
export const effects = ['Opening diary', 'Closing diary', 'Turning paper', 'Pencil writing', 'Fountain pen writing', 'Placing stickers'] as const;
export const ambiences = ['Soft rainfall', 'Fireplace', 'Coffee shop', 'Gentle forest', 'Night crickets', 'Ocean waves'] as const;
export const paperColours = ['#f1dfbb', '#e6cb97', '#f2dfb4', '#eecbd0', '#cbd9bd', '#d7cce4', '#d9b982', '#ffffff', '#222838'] as const;
export const ribbonColours: Record<RibbonColor, string> = {
  burgundy: '#762c42', 'dusty-rose': '#ae6676', 'sage-green': '#748969', 'midnight-blue': '#34496b',
  'antique-gold': '#ad8542', lavender: '#907baa',
};
export type SignaturePoint = [number, number, number];
export type Signature = { version: 1; colour: string; width: number; strokes: SignaturePoint[][] };
export type Personalisation = {
  version: 1;
  cover: { owner: string; initials: string; subtitle: string; embossing: typeof embossing[number]; position: typeof positions[number] };
  ownership: { enabled: boolean; owner: boolean; signature: boolean; quotation: boolean; date: boolean; botanical: boolean; photo: boolean; quote: string; startDate: string; image?: string };
  signature: Signature;
  paper: { theme: typeof paperThemes[number]; layout: typeof paperLayouts[number]; lineColour: string; spacing: number; opacity: number; margin: number; marginLine: boolean; numbering: boolean };
  handwriting: { font: WritingFont; size: number; ink: string; letterSpacing: number; lineHeight: number; paragraphSpacing: number; alignment: 'left' | 'center' | 'right' };
  environment: typeof environments[number];
  sound: { effects: boolean; effectsVolume: number; writing: boolean; ambient: boolean; ambientVolume: number;
    ambience: typeof ambiences[number]; mutedEffects?: (typeof effects[number])[];
    effectVolumes?: Partial<Record<typeof effects[number], number>>;
    ambienceVolumes?: Partial<Record<typeof ambiences[number], number>>; mutedAmbiences?: (typeof ambiences[number])[] };
  ribbon: { colour: RibbonColor; length: number; charm: boolean; initials: boolean };
};
export function defaultPersonalisation(): Personalisation {
  return {
    version: 1, cover: { owner: '', initials: '', subtitle: '', embossing: 'Antique gold', position: 'Upper' },
    ownership: { enabled: false, owner: true, signature: true, quotation: true, date: true, botanical: true, photo: true, quote: '', startDate: '' },
    signature: { version: 1, colour: '#653c25', width: 3, strokes: [] },
    paper: { theme: 'Classic ivory', layout: 'Ruled', lineColour: '#9c7947', spacing: 36, opacity: 24, margin: 9, marginLine: false, numbering: true },
    handwriting: { font: 'Caveat', size: 24, ink: '#182b52', letterSpacing: 0, lineHeight: 1.5, paragraphSpacing: 0, alignment: 'left' },
    environment: environments[0],
    sound: { effects: false, effectsVolume: 45, writing: false, ambient: false, ambientVolume: 30, ambience: ambiences[0],
      mutedEffects: [], effectVolumes: {}, ambienceVolumes: {}, mutedAmbiences: [] },
    ribbon: { colour: 'burgundy', length: 44, charm: false, initials: false },
  };
}
const colour = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v);
const range = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const member = (v: unknown, values: readonly unknown[]) => values.includes(v);
function validVolumes(value: unknown, names: readonly string[]) {
  return value === undefined || (!!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, volume]) => names.includes(key) && range(volume, 0, 100)));
}
export function volumeForEffect(sound: Personalisation['sound'], name: typeof effects[number]) {
  return sound.mutedEffects?.includes(name) ? 0 : sound.effectsVolume * (sound.effectVolumes?.[name] ?? 100) / 100;
}
export function volumeForAmbience(sound: Personalisation['sound']) {
  return sound.mutedAmbiences?.includes(sound.ambience) ? 0 : sound.ambientVolume * (sound.ambienceVolumes?.[sound.ambience] ?? 100) / 100;
}
export function validSignature(value: unknown): value is Signature {
  if (!value || typeof value !== 'object') return false;
  const s = value as Signature;
  let count = 0;
  return s.version === 1 && colour(s.colour) && range(s.width, 1, 12) && Array.isArray(s.strokes) && s.strokes.length <= 100 &&
    s.strokes.every((stroke) => Array.isArray(stroke) && stroke.length >= 1 && (count += stroke.length) <= 4000 &&
      stroke.every((p) => Array.isArray(p) && p.length === 3 && range(p[0], 0, 1) && range(p[1], 0, 1) && range(p[2], 0, 1)));
}
export function validPersonalisation(value: unknown): value is Personalisation {
  if (!value || typeof value !== 'object') return false;
  const p = value as Personalisation;
  if (p.version !== 1 || !p.cover || !p.ownership || !p.paper || !p.handwriting || !p.sound || !p.ribbon ||
    !validSignature(p.signature)) return false;
  const c = p.cover, o = p.ownership, a = p.paper, h = p.handwriting, s = p.sound, r = p.ribbon;
  return text(c.owner, 100) && text(c.initials, 12) && text(c.subtitle, 120) && member(c.embossing, embossing) && member(c.position, positions) &&
    [o.enabled, o.owner, o.signature, o.quotation, o.date, o.botanical, o.photo].every((v) => typeof v === 'boolean') &&
    text(o.quote, 300) && text(o.startDate, 10) && (!o.startDate || /^\d{4}-\d{2}-\d{2}$/.test(o.startDate)) &&
    (o.image === undefined || (typeof o.image === 'string' && o.image.length <= 190000 && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/u.test(o.image))) &&
    member(a.theme, paperThemes) && member(a.layout, paperLayouts) && colour(a.lineColour) && range(a.spacing, 24, 60) &&
    range(a.opacity, 0, 75) && range(a.margin, 5, 18) && typeof a.marginLine === 'boolean' && typeof a.numbering === 'boolean' &&
    member(h.font, fonts) && member(h.size, sizes) && colour(h.ink) && range(h.letterSpacing, -1, 4) &&
    range(h.lineHeight, 1.2, 2.2) && range(h.paragraphSpacing, 0, 24) && member(h.alignment, ['left', 'center', 'right']) &&
    member(p.environment, environments) && typeof s.effects === 'boolean' && typeof s.writing === 'boolean' &&
    typeof s.ambient === 'boolean' && range(s.effectsVolume, 0, 100) && range(s.ambientVolume, 0, 100) &&
    (s.mutedEffects === undefined || (Array.isArray(s.mutedEffects) && new Set(s.mutedEffects).size === s.mutedEffects.length &&
      s.mutedEffects.every((v) => member(v, effects)))) &&
    (s.mutedAmbiences === undefined || (Array.isArray(s.mutedAmbiences) && new Set(s.mutedAmbiences).size === s.mutedAmbiences.length &&
      s.mutedAmbiences.every((v) => member(v, ambiences)))) && validVolumes(s.effectVolumes, effects) && validVolumes(s.ambienceVolumes, ambiences) &&
    member(s.ambience, ambiences) && member(r.colour, ribbonColors) && range(r.length, 20, 80) &&
    typeof r.charm === 'boolean' && typeof r.initials === 'boolean';
}
export function paperColour(theme: Personalisation['paper']['theme']) { return paperColours[paperThemes.indexOf(theme)] || paperColours[0]; }
export function paperSpacing(paper: Personalisation['paper']) {
  return paper.spacing * (paper.layout === 'Wide ruled' ? 1.25 : paper.layout === 'College ruled' ? .88 : 1);
}
