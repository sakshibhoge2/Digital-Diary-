import type { Photo } from './photo.types';

// Paint the frame, image and caption together so the page-turn snapshot uses
// exactly the same artwork as the editor.
export function paintPhoto(canvas: HTMLCanvasElement, image: HTMLImageElement, photo: Photo) {
  const w = Math.round(Math.min(1200, photo.width * 2)), h = Math.round(w * photo.height / photo.width);
  canvas.width = w; canvas.height = Math.min(1600, h);
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const H = canvas.height, framed = photo.frame !== 'original' && photo.frame !== 'rounded';
  const polaroid = photo.frame === 'white' || photo.frame === 'cream';
  const inset = framed ? Math.max(3, w * .025) : 0;
  const left = framed ? inset * 1.5 : 0, top = framed ? inset : 0;
  const right = w - left, bottom = H - top;
  if (framed) {
    const paper = (offset = 0) => {
      ctx.beginPath();
      if (photo.frame !== 'torn') { ctx.rect(left, top + offset, right - left, bottom - top); return; }
      const ripple = (i: number) => (i % 3) * w * .003;
      ctx.moveTo(left, top + offset);
      for (let i = 1; i <= 24; i++) ctx.lineTo(left + (right - left) * i / 24, top + offset + ripple(i));
      for (let i = 1; i <= 18; i++) ctx.lineTo(right - ripple(i), top + offset + (bottom - top) * i / 18);
      for (let i = 23; i >= 0; i--) ctx.lineTo(left + (right - left) * i / 24, bottom + offset - ripple(i));
      for (let i = 17; i >= 0; i--) ctx.lineTo(left + ripple(i), top + offset + (bottom - top) * i / 18);
      ctx.closePath();
    };
    ctx.save(); ctx.shadowColor = 'rgba(46,29,16,.38)'; ctx.shadowBlur = w * .026;
    ctx.shadowOffsetY = w * .012; ctx.fillStyle = photo.frame === 'cream' ? '#e6d3a9' : '#f7f1e3';
    paper(); ctx.fill(); ctx.restore();
    ctx.fillStyle = photo.frame === 'cream' ? '#c8b18a' : '#d9cdb6'; paper(w * .006); ctx.fill();
    ctx.fillStyle = photo.frame === 'cream' ? '#e8d7b4' : '#f8f2e4'; paper(); ctx.fill();
    // Fine deterministic paper grain, painted locally.
    ctx.save(); paper(); ctx.clip(); ctx.fillStyle = 'rgba(116,88,49,.08)';
    for (let i = 0; i < 1800; i++) {
      const x = left + ((i * 73.137) % 1) * (right - left), y = top + ((i * 43.719) % 1) * (bottom - top);
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.restore();
  }
  const pad = framed ? w * (photo.frame === 'gold' ? .035 : .065) : 0;
  const x = left + pad, y = top + pad, iw = Math.max(1, right - left - 2 * pad);
  const ih = Math.max(1, bottom - top - 2 * pad - (polaroid ? Math.min(H * .23, w * .19) : 0));
  ctx.save(); ctx.beginPath();
  if (photo.frame === 'rounded') ctx.roundRect(x, y, iw, ih, w * .06);
  else if (photo.frame === 'torn') {
    for (let i = 0; i <= 24; i++) {
      const xx = x + iw * i / 24, yy = y + (i % 3) * w * .003;
      if (!i) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    }
    for (let i = 1; i <= 16; i++) ctx.lineTo(x + iw - (i % 3) * w * .003, y + ih * i / 16);
    for (let i = 23; i >= 0; i--) ctx.lineTo(x + iw * i / 24, y + ih - (i % 3) * w * .003);
    for (let i = 15; i >= 0; i--) ctx.lineTo(x + (i % 3) * w * .003, y + ih * i / 16);
    ctx.closePath();
  } else ctx.rect(x, y, iw, ih);
  ctx.clip();
  const [cx, cy, cw, ch] = photo.crop;
  let sx = cx * image.naturalWidth, sy = cy * image.naturalHeight;
  let sw = cw * image.naturalWidth, sh = ch * image.naturalHeight;
  const ratio = iw / ih;
  let dx = x, dy = y, dw = iw, dh = ih;
  if (photo.frame === 'original') {
    if (sw / sh > ratio) { dh = iw * sh / sw; dy += (ih - dh) / 2; }
    else { dw = ih * sw / sh; dx += (iw - dw) / 2; }
  } else if (sw / sh > ratio) { const n = sh * ratio; sx += (sw - n) / 2; sw = n; }
  else { const n = sw / ratio; sy += (sh - n) / 2; sh = n; }
  const filters = {
    original: '', vintage: 'sepia(.3) saturate(.78) contrast(.9)', warm: 'sepia(.18) saturate(1.2) hue-rotate(-9deg)',
    sepia: 'sepia(1)', mono: 'grayscale(1)', faded: 'saturate(.65) contrast(.83) brightness(1.12)',
  };
  const base = 'brightness(' + photo.brightness + '%) contrast(' + photo.contrast + '%) saturate(' + photo.saturation + '%)';
  const draw = () => ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.filter = base; draw();
  if (photo.filter !== 'original' && photo.intensity) {
    ctx.filter = base + ' ' + filters[photo.filter]; ctx.globalAlpha = photo.intensity / 100; draw();
  }
  ctx.restore();
  if (photo.frame === 'gold') {
    ctx.strokeStyle = '#a77a2d'; ctx.lineWidth = Math.max(2, w * .009); ctx.strokeRect(left + pad / 2, top + pad / 2, right - left - pad, bottom - top - pad);
  }
  if (polaroid && photo.caption) {
    const size = Math.min(w * photo.fontSize / photo.width, H * .10);
    ctx.font = size + 'px "' + photo.font + '", "Noto Serif Devanagari", Georgia, serif';
    ctx.fillStyle = photo.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const max = right - left - pad, lines: string[] = []; let line = '';
    for (const word of photo.caption.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 2), center = (y + ih + bottom) / 2;
    shown.forEach((s, i) => ctx.fillText(s, w / 2, center + (i - (shown.length - 1) / 2) * size, max));
  }
}
