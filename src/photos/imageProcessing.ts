export const MAX_SOURCE = 20 * 1024 * 1024;
export const MAX_PHOTO = 3 * 1024 * 1024;
export const MAX_THUMB = 128 * 1024;
const MAX_PIXELS = 40_000_000;
type Format = 'image/jpeg' | 'image/png' | 'image/webp';
export type ProcessedPhoto = { photo: ArrayBuffer; thumbnail: ArrayBuffer; reduced: boolean; width: number; height: number };

export function imageHeader(bytes: Uint8Array): { type: Format; width: number; height: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (i: number, n: number) => String.fromCharCode(...bytes.subarray(i, i + n));
  let type: Format, width = 0, height = 0;
  if (bytes.length >= 24 && bytes[0] === 137 && ascii(1, 3) === 'PNG' &&
      bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10 && ascii(12, 4) === 'IHDR') {
    type = 'image/png'; width = v.getUint32(16); height = v.getUint32(20);
  } else if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) {
    type = 'image/jpeg';
    for (let i = 2; i + 3 < bytes.length;) {
      if (bytes[i++] !== 255) throw new Error('Invalid JPEG image.');
      while (i < bytes.length && bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > bytes.length) break;
      const length = v.getUint16(i);
      if (length < 2 || i + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
        height = v.getUint16(i + 3); width = v.getUint16(i + 5); break;
      }
      i += length;
    }
  } else if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    type = 'image/webp';
    const u24 = (i: number) => bytes[i] | bytes[i + 1] << 8 | bytes[i + 2] << 16;
    const chunk = ascii(12, 4);
    if (chunk === 'VP8X') { width = 1 + u24(24); height = 1 + u24(27); }
    else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      width = v.getUint16(26, true) & 0x3fff; height = v.getUint16(28, true) & 0x3fff;
    } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const bits = v.getUint32(21, true); width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
    }
  } else throw new Error('Choose a JPEG, PNG or WebP image.');
  if (!width || !height || width > 24000 || height > 24000 || width * height > MAX_PIXELS) {
    throw new Error('Image dimensions exceed the 40 megapixel limit or are invalid.');
  }
  return { type, width, height };
}

type Surface = OffscreenCanvas | HTMLCanvasElement;
function surface(w: number, h: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
async function encode(c: Surface, quality: number): Promise<Blob> {
  const blob = 'convertToBlob' in c ? await c.convertToBlob({ type: 'image/webp', quality })
    : await new Promise<Blob>((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error('Image encoding failed.')), 'image/webp', quality));
  if (!['image/webp', 'image/png', 'image/jpeg'].includes(blob.type)) throw new Error('Image encoding is unavailable.');
  return blob;
}
async function pack(blob: Blob): Promise<ArrayBuffer> {
  const code = ({ 'image/webp': 1, 'image/png': 2, 'image/jpeg': 3 } as Record<string, number>)[blob.type];
  const data = new Uint8Array(await blob.arrayBuffer()), result = new Uint8Array(data.length + 1);
  result[0] = code; result.set(data, 1); return result.buffer;
}
export async function processImage(input: ArrayBuffer): Promise<ProcessedPhoto> {
  if (!input.byteLength || input.byteLength > MAX_SOURCE) throw new Error('Images must be 20 MB or smaller.');
  const header = imageHeader(new Uint8Array(input));
  const bitmap = await createImageBitmap(new Blob([input], { type: header.type }), { imageOrientation: 'from-image' });
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_PIXELS ||
      !((bitmap.width === header.width && bitmap.height === header.height) ||
        (bitmap.width === header.height && bitmap.height === header.width))) throw new Error('Invalid decoded image dimensions.');
    let edge = Math.min(1920, Math.max(bitmap.width, bitmap.height)), quality = .83, photo: Blob | undefined;
    const draw = (longEdge: number) => {
      const scale = longEdge / Math.max(bitmap.width, bitmap.height);
      const c = surface(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
      const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!ctx) throw new Error('Image processing is unavailable.');
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, c.width, c.height); return c;
    };
    for (let attempt = 0; attempt < 12; attempt++) {
      const c = draw(edge); photo = await encode(c, quality); c.width = 1; c.height = 1;
      if (photo.size + 1 <= MAX_PHOTO) break;
      if (quality > .65) quality -= .08; else { edge = Math.max(1, Math.floor(edge * .8)); quality = .83; }
    }
    if (!photo || photo.size + 1 > MAX_PHOTO) throw new Error('The optimized image is too large.');
    let thumb: Blob | undefined, thumbEdge = Math.min(256, edge);
    for (let i = 0; i < 6; i++) {
      const c = draw(thumbEdge); thumb = await encode(c, .8); c.width = 1; c.height = 1;
      if (thumb.size + 1 <= MAX_THUMB) break;
      thumbEdge = Math.max(1, Math.floor(thumbEdge * .75));
    }
    if (!thumb || thumb.size + 1 > MAX_THUMB) throw new Error('The thumbnail is too large.');
    return { photo: await pack(photo), thumbnail: await pack(thumb), reduced: edge < Math.max(bitmap.width, bitmap.height),
      width: Math.max(1, Math.round(bitmap.width * edge / Math.max(bitmap.width, bitmap.height))),
      height: Math.max(1, Math.round(bitmap.height * edge / Math.max(bitmap.width, bitmap.height))) };
  } finally { bitmap.close(); }
}
