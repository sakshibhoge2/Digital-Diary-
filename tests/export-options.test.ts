import { describe, expect, it } from 'vitest';
import { selectEntries } from '../src/export/options';

const entries = [
  { id: 'a', title: 'Spring', date: '2024-03-01', favourite: true },
  { id: 'b', title: 'Summer', date: '2024-06-30', favourite: false },
  { id: 'c', title: 'Winter', date: '2023-12-31', favourite: true },
  { id: 'd', title: 'Undated', date: '', favourite: false },
];
describe('PDF selection', () => {
  it('supports complete, individual, selected and favourite entries', () => {
    expect(selectEntries(entries, 'all', new Set(), '', '', '')).toHaveLength(4);
    expect(selectEntries(entries, 'individual', new Set(['b']), '', '', '').map((x) => x.id)).toEqual(['b']);
    expect(selectEntries(entries, 'selected', new Set(['a', 'c']), '', '', '').map((x) => x.id)).toEqual(['a', 'c']);
    expect(selectEntries(entries, 'favourites', new Set(), '', '', '').map((x) => x.id)).toEqual(['a', 'c']);
  });
  it('uses inclusive valid dates and excludes unknown dates from periods', () => {
    const ids = new Set<string>();
    expect(selectEntries(entries, 'range', ids, '2024-03-01', '2024-06-30', '').map((x) => x.id)).toEqual(['a', 'b']);
    expect(selectEntries(entries, 'range', ids, '2024-02-31', '2024-06-30', '')).toEqual([]);
    expect(selectEntries(entries, 'month', ids, '', '', '2024-03').map((x) => x.id)).toEqual(['a']);
    expect(selectEntries(entries, 'year', ids, '', '', '2024').map((x) => x.id)).toEqual(['a', 'b']);
  });
});
