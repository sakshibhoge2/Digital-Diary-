// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { physicalShelves, shelfForDiary } from '../src/bookshelf/physicalLayout';
import { graphemes } from '../src/bookshelf/graphemes';

describe('physical bookshelf', () => {
  for (const [width, height] of [[1920,1080],[1536,864],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]) {
    it(`keeps 0–30 grounded, full-size books at ${width} × ${height}`, () => {
      for (const count of [0, 1, 3, 7, 15, 30]) {
        const ids = Array.from({ length: count }, (_, i) => `fictional-${i}`);
        const layout = physicalShelves(ids, width, height);
        expect(layout.pages.flat().map((p) => p.id)).toEqual(ids);
        for (const page of layout.pages) for (const [i, p] of page.entries()) {
          expect(p.width).toBeGreaterThanOrEqual(44);
          expect(p.x - p.width / 2).toBeGreaterThanOrEqual(layout.left - .01);
          expect(p.x + p.width / 2).toBeLessThanOrEqual(layout.right + .01);
          expect(Math.abs(p.y + p.height / 2 - layout.base)).toBeLessThan(1);
          if (i) expect(p.x - p.width / 2).toBeGreaterThan(page[i - 1].x + page[i - 1].width / 2);
          expect(layout.pages[shelfForDiary(layout.pages, p.id)]).toBe(page);
        }
      }
    });
  }
  it('preserves dimensions and positions when more diaries are appended', () => {
    const ids = Array.from({ length: 30 }, (_, i) => `fictional-${i}`);
    const before = physicalShelves(ids.slice(0, 7), 1536, 864).pages.flat();
    const after = physicalShelves(ids, 1536, 864).pages.flat();
    expect(after.slice(0, 7)).toEqual(before);
  });
  it('keeps Indic marks and conjuncts together when wrapping cover titles', () => {
    expect(graphemes('माझी')).toEqual(['मा', 'झी']);
    expect(graphemes('प्रेम')).toEqual(['प्रे', 'म']);
  });
});
