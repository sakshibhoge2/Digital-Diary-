import * as THREE from 'three';
import type { CoverId } from './covers';
import type { Personalisation } from '../personalisation/settings';
import { coverDesign, coverLines, coverPositions, embossColours } from '../personalisation/coverDesign';
import { graphemes } from './graphemes';

// The supplied image includes transparent margins and a hanging ribbon.
export function makeCoverArtwork(source: THREE.Texture, title: string, cover: CoverId, settings?: Personalisation) {
  const image = source.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = 900; canvas.height = 1210;
  const ctx = canvas.getContext('2d');
  if (!ctx) return source.clone();
  const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
  ctx.drawImage(image, w * .08, h * .024, w * .825, h * .808, 0, 0, canvas.width, canvas.height);
  const latin = /\p{Script=Latin}/u.test(title) && !/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Z}]/u.test(title);
  const family = latin ? '"Great Vibes", cursive' : '"Noto Serif Devanagari", "Kohinoor Devanagari", Mangal, Georgia, serif';
  const wrap = (size: number) => {
    ctx.font = '500 ' + size + 'px ' + family;
    const lines: string[] = [];
    let line = '';
    for (const word of title.split(/\s+/u)) {
      const candidate = line ? line + ' ' + word : word;
      if (ctx.measureText(candidate).width <= 640) { line = candidate; continue; }
      if (line) { lines.push(line); line = ''; }
      for (const char of graphemes(word)) {
        if (line && ctx.measureText(line + char).width > 640) { lines.push(line); line = ''; }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  let size = 86, lines = wrap(size);
  while ((lines.length > 3 || lines.length * size * 1.15 > 300) && size > 28) {
    size -= 3; lines = wrap(size);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (settings) {
    const c = coverDesign(settings);
    const [light, shade] = embossColours[c.embossing];
    const y = canvas.height * coverPositions[c.position];
    const lines = coverLines(title, settings);
    const sizes = lines.map((_, i) => i ? 30 : 76);
    const total = sizes.reduce((sum, n) => sum + n * 1.15, 0);
    const gradient = ctx.createLinearGradient(0, y - total / 2, 0, y + total / 2);
    gradient.addColorStop(0, light); gradient.addColorStop(1, shade);
    ctx.fillStyle = gradient; ctx.shadowColor = shade; ctx.shadowBlur = 2; ctx.shadowOffsetY = 2;
    let top = y - total / 2;
    lines.forEach((line, i) => {
      const size = sizes[i];
      ctx.font = (i ? '500 ' : '400 ') + size + 'px ' + (i ? 'Georgia, serif' : family);
      ctx.fillText(line, 490, top + size * .58, 690);
      top += size * 1.15;
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    return texture;
  }
  const dark = cover === 'ivory' || cover === 'rose';
  ctx.shadowColor = dark ? '#f8e7b5' : '#291403'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 2;
  const gold = ctx.createLinearGradient(0, 200, 0, 550);
  gold.addColorStop(0, dark ? '#80531d' : '#ffe2a0');
  gold.addColorStop(1, dark ? '#67431a' : '#bb873c');
  ctx.fillStyle = gold;
  lines.forEach((line, i) => ctx.fillText(line, 490, 405 + (i - (lines.length - 1) / 2) * size * 1.15));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  return texture;
}
