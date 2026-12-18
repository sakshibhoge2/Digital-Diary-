import type { Photo } from './photo.types';

export type Geometry = Pick<Photo, 'x' | 'y' | 'width' | 'height' | 'rotation'>;
export function fitPhoto(g: Geometry): Geometry {
  let { x, y, width, height, rotation } = g;
  rotation = ((rotation + 180) % 360 + 360) % 360 - 180;
  width = Math.max(45, Math.min(580, width)); height = Math.max(45, Math.min(780, height));
  const a = rotation * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  let hx = (width * c + height * s) / 2, hy = (width * s + height * c) / 2;
  const scale = Math.min(1, 299 / hx, 399 / hy);
  width = Math.max(45, width * scale); height = Math.max(45, height * scale);
  hx = (width * c + height * s) / 2; hy = (width * s + height * c) / 2;
  x = Math.max(hx, Math.min(600 - hx, x)); y = Math.max(hy, Math.min(800 - hy, y));
  return { x, y, width, height, rotation };
}
