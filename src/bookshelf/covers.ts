import chestnut from '../assets/images/cover-chestnut.webp?url';
import emerald from '../assets/images/cover-emerald.webp?url';
import burgundy from '../assets/images/cover-burgundy.webp?url';
import midnight from '../assets/images/cover-midnight.webp?url';
import black from '../assets/images/cover-black.webp?url';
import ivory from '../assets/images/cover-ivory.webp?url';
import rose from '../assets/images/cover-rose.webp?url';
import background from '../assets/images/bookshelf-background.webp?url';
import { validPersonalisation, type Personalisation } from '../personalisation/settings';

export const covers = { chestnut, emerald, burgundy, midnight, black, ivory, rose } as const;
export type CoverId = keyof typeof covers;
export const coverIds = Object.keys(covers) as CoverId[];
export const shelfBackground = background;
export const coverLabels: Record<CoverId, string> = {
  chestnut: 'Chestnut', emerald: 'Emerald', burgundy: 'Burgundy', midnight: 'Midnight',
  black: 'Black', ivory: 'Ivory', rose: 'Rose',
};
export type DiaryMetadata = { title: string; cover: CoverId; personalisation?: Personalisation };
export function validMetadata(value: unknown): value is DiaryMetadata {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return Object.keys(m).every((k) => ['title', 'cover', 'personalisation'].includes(k)) && typeof m.title === 'string' &&
    m.title.trim() === m.title && Array.from(m.title).length >= 1 && Array.from(m.title).length <= 60 &&
    typeof m.cover === 'string' && Object.hasOwn(covers, m.cover) &&
    (m.personalisation === undefined || validPersonalisation(m.personalisation));
}
