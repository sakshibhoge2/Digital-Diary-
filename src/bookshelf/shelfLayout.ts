// Measured in the supplied 1672 × 941 photograph and 1070 × 1470 covers.
export const SHELF_IMAGE = { width: 1672, height: 941, surfaceStart: 748 / 941, front: 805 / 941 };
export const BOOK_IMAGE = { aspect: 1070 / 1470, left: 0.08, width: 0.825, base: 0.832, ribbon: 0.978 };

export function getShelfLayout(width: number, height: number) {
  const w = Math.max(1, width), h = Math.max(1, height);
  const scale = Math.max(w / SHELF_IMAGE.width, h / SHELF_IMAGE.height);
  const imageWidth = SHELF_IMAGE.width * scale, imageHeight = SHELF_IMAGE.height * scale;
  const imageX = (w - imageWidth) / 2, imageY = Math.min(0, h - imageHeight);
  const anchor = imageY + imageHeight * SHELF_IMAGE.front;
  const left = Math.max(w * .045, imageX + imageWidth * .15);
  const right = Math.min(w * .955, imageX + imageWidth * .915);
  const available = Math.max(1, right - left);
  const headingTop = Math.max(72, Math.min(anchor * .19, 180));
  const headingSize = Math.max(32, Math.min(76, w * .055));
  const headingBottom = headingTop + headingSize * 1.12 + 27;
  const gap = Math.max(12, Math.min(36, available * .025));
  const maxCount = w < 600 ? 2 : w < 1200 ? 3 : 4;
  const count = Math.max(2, Math.min(maxCount, Math.floor((available + gap) / (145 + gap))));
  const maxBookHeight = Math.max(80, Math.min(
    (anchor - headingBottom - 18) / BOOK_IMAGE.base,
    (h - anchor - 5) / (BOOK_IMAGE.ribbon - BOOK_IMAGE.base),
  ));
  const solidWidth = Math.min((available - gap * (count - 1)) / count,
    maxBookHeight * BOOK_IMAGE.aspect * BOOK_IMAGE.width);
  const bookHeight = Math.max(1, solidWidth / (BOOK_IMAGE.aspect * BOOK_IMAGE.width));
  return { imageWidth, imageHeight, imageX, imageY, anchor, left, available, headingTop, headingSize,
    count, gap, solidWidth, bookHeight, imageBookWidth: bookHeight * BOOK_IMAGE.aspect,
    bookTop: anchor - bookHeight * BOOK_IMAGE.base };
}
