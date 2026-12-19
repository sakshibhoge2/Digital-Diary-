import { getShelfLayout } from './shelfLayout';

export type ShelfPosition = {
  id: string; x: number; y: number; width: number; height: number; depth: number; lean: number;
};

// Dimensions stay fixed within a viewport. A diary's proportions remain stable across shelves.
function variation(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return hash >>> 0;
}

export function physicalShelves(ids: string[], width: number, height: number) {
  const photo = getShelfLayout(width, height);
  const base = photo.imageY + photo.imageHeight * .805;
  // Keep the vase and flowers in the portrait crop, with room for books beside them.
  const imageX = width <= 740 ? -photo.imageWidth * .045 : photo.imageX;
  const left = width <= 740 ? width * .18 : Math.max(width * .045, imageX + photo.imageWidth * .19);
  const right = width <= 740 ? width * .94 : Math.min(width * .94, imageX + photo.imageWidth * .89);
  const available = Math.max(48, right - left);
  const headingBottom = photo.headingTop + photo.headingSize * 1.12 + 27;
  const maximum = Math.max(90, Math.min(height * .48, base - headingBottom - 30));
  const pages: ShelfPosition[][] = [[]];
  let used = 0;
  for (const id of ids) {
    const hash = variation(id);
    const h = maximum * (.9 + (hash % 101) / 1000);
    const w = Math.max(44, h * (.135 + ((hash >>> 8) % 51) / 1000));
    const gap = 2 + ((hash >>> 16) % 3);
    if (used && used + w > available) { pages.push([]); used = 0; }
    const lean = hash % 7 === 0 ? -.012 : hash % 11 === 0 ? .012 : 0;
    pages[pages.length - 1].push({ id, x: left + used + w / 2,
      y: base - h / 2 - Math.abs(Math.sin(lean)) * w / 2,
      width: w, height: h, depth: h * (1.6 / 2.1), lean });
    used += w + gap;
  }
  return { pages, base, left, right, available, headingTop: photo.headingTop, headingSize: photo.headingSize,
    imageWidth: photo.imageWidth, imageHeight: photo.imageHeight, imageX, imageY: photo.imageY };
}

export function shelfForDiary(pages: ShelfPosition[][], id?: string) {
  const index = id ? pages.findIndex((page) => page.some((book) => book.id === id)) : 0;
  return Math.max(0, index);
}
