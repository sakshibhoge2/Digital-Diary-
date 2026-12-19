import * as THREE from 'three';
import type { CoverId } from './covers';
import type { Personalisation } from '../personalisation/settings';
import { embossColours } from '../personalisation/coverDesign';

export const leatherColours: Record<CoverId, string> = {
  chestnut: '#63321d', emerald: '#234b37', burgundy: '#682b35', midnight: '#26374c',
  black: '#292725', ivory: '#c1a57e', rose: '#9b6059',
};
const bands: Record<CoverId, number[]> = {
  chestnut: [.09, .11, .89, .91], emerald: [.085, .115, .88, .91],
  burgundy: [.08, .105, .14, .86, .895], midnight: [.095, .12, .88, .905],
  black: [.075, .11, .89, .925], ivory: [.09, .12, .88, .91], rose: [.08, .115, .855, .895],
};
export function spineBands(cover: CoverId) { return bands[cover]; }

export function spineTexture(image: HTMLImageElement, title: string, cover: CoverId, settings?: Personalisation) {
  const canvas = document.createElement('canvas');
  canvas.width = 192; canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = leatherColours[cover]; ctx.fillRect(0, 0, 192, 1024);
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
  // Sample the unadorned leather from the matching supplied cover photograph.
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.translate(0, (i + (i % 2)) * 256); if (i % 2) ctx.scale(1, -1);
    ctx.drawImage(image, iw * .29, ih * .16, iw * .36, ih * .19, 0, 0, 192, 256); ctx.restore();
  }
  const shade = ctx.createLinearGradient(0, 0, 192, 0);
  shade.addColorStop(0, 'rgba(22,9,3,.58)'); shade.addColorStop(.19, 'rgba(18,8,3,.16)');
  shade.addColorStop(.48, 'rgba(255,220,155,.10)'); shade.addColorStop(.81, 'rgba(16,7,3,.10)');
  shade.addColorStop(1, 'rgba(20,8,3,.60)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, 192, 1024);
  const [gold, dark] = cover === 'ivory' || cover === 'rose'
    ? ['#98642d', '#593616'] : embossColours[settings?.cover.embossing ?? 'Antique gold'];
  for (const fraction of spineBands(cover)) {
    const y = fraction * 1024;
    ctx.fillStyle = 'rgba(24,10,3,.65)'; ctx.fillRect(7, y + 3, 178, 5);
    const foil = ctx.createLinearGradient(0, y, 0, y + 4);
    foil.addColorStop(0, gold); foil.addColorStop(1, dark);
    ctx.fillStyle = foil; ctx.fillRect(7, y, 178, 4);
  }
  ctx.strokeStyle = 'rgba(230,183,107,.52)'; ctx.lineWidth = 2; ctx.setLineDash([5, 6]);
  for (const x of [12, 180]) { ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, 1004); ctx.stroke(); }
  ctx.setLineDash([]);
  // Rotate the shaped run as a whole. Indic vowel signs and conjuncts stay together.
  ctx.save(); ctx.translate(96, 505); ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const family = '"Cormorant Garamond", "Noto Serif Devanagari", Georgia, serif';
  let size = 70;
  do { ctx.font = '600 ' + size + 'px ' + family; if (ctx.measureText(title).width <= 670) break; size -= 2; } while (size > 22);
  ctx.shadowColor = 'rgba(30,12,3,.8)'; ctx.shadowOffsetY = 2; ctx.shadowBlur = 2;
  const foil = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  foil.addColorStop(0, gold); foil.addColorStop(1, dark);
  ctx.fillStyle = foil; ctx.fillText(title, 0, 0, 680); ctx.restore();
  if (settings?.cover.initials) {
    ctx.fillStyle = gold; ctx.font = '600 29px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(settings.cover.initials, 96, 864, 120);
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

export function pageEdgeTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e8d8b9'; ctx.fillRect(0, 0, 512, 128);
  for (let x = 0; x < 512; x += 3) {
    ctx.fillStyle = x % 9 ? 'rgba(119,88,55,.21)' : 'rgba(255,249,228,.72)';
    ctx.fillRect(x, 0, 1, 128);
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function curvedSpineGeometry() {
  const geometry = new THREE.PlaneGeometry(1, 1, 24, 32);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i);
    // Round the four tips of the leather without changing the full-height binding.
    if (Math.abs(x) > .40 && Math.abs(y) > .482) {
      const dx = (Math.abs(x) - .40) / .10, dy = (Math.abs(y) - .482) / .018;
      const length = Math.hypot(dx, dy);
      if (length > 1) positions.setY(i, Math.sign(y) * (.482 + .018 * dy / length));
    }
    positions.setZ(i, .16 * Math.cos(x * Math.PI));
  }
  positions.needsUpdate = true; geometry.computeVertexNormals();
  return geometry;
}
