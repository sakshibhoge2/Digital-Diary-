// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clipboardHtml } from '../src/writing/clipboard';
import { newEntry, validEntry } from '../src/writing/entry';

describe('clipboard conversion', () => {
  it('preserves supported formatting while dropping active elements and attributes', () => {
    const blocks = clipboardHtml('<p style="text-align:center"><strong>नमस्कार 🌼</strong> <span style="color:rgb(131, 45, 59);font-size:26px">hello</span><script>alert(1)</script><img src="https://example.invalid/x" onerror="alert(1)"></p><p><em>Next</em><br>line</p>');
    expect(blocks).not.toBeNull();
    expect(validEntry({ ...newEntry(), content: { type: 'doc', content: blocks! } })).toBe(true);
    const json = JSON.stringify(blocks);
    expect(json).toContain('bold');
    expect(json).toContain('italic');
    expect(json).toContain('#832D3B');
    expect(json).toContain('center');
    expect(json).not.toMatch(/script|onerror|example\.invalid|alert/);
  });
  it('falls back to plain text when HTML contains only unsafe elements', () => {
    expect(clipboardHtml('<img src="https://example.invalid/x"><script>bad()</script>')).toBeNull();
  });
});
