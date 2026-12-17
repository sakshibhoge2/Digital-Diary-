import type { JSONContent } from '@tiptap/core';
import { fonts, newEntry, sizes, validEntry } from './entry';

function colour(value: string): string | undefined {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toUpperCase();
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(value);
  if (!rgb || rgb.slice(1).some((n) => Number(n) > 255)) return undefined;
  return '#' + rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
}
// Parse in an inert template and construct only known editor nodes and marks.
// No clipboard elements or attributes are inserted into the live document.
export function clipboardHtml(html: string): JSONContent[] | null {
  if (!html || html.length > 1_000_000) return null;
  const template = document.createElement('template');
  template.innerHTML = html;
  const blocks: JSONContent[] = [];
  let inline: JSONContent[] = [];
  let align: string | undefined;
  let count = 0;
  const finish = () => {
    if (!inline.length) return;
    blocks.push({ type: 'paragraph', ...(align ? { attrs: { textAlign: align } } : {}), content: inline });
    inline = []; align = undefined;
  };
  type Mark = NonNullable<JSONContent['marks']>[number];
  function visit(node: Node, inherited: Mark[], depth: number) {
    if (++count > 100000 || depth > 50) throw new Error();
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent || '').replace(/[\t\r\n ]+/g, ' ');
      if (!text.trim() && !inline.length) return;
      if (text) inline.push({ type: 'text', text, ...(inherited.length ? { marks: inherited } : {}) });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName.toLowerCase();
    if (['script', 'style', 'iframe', 'object', 'svg', 'math', 'template', 'noscript'].includes(tag)) return;
    if (tag === 'br') { inline.push({ type: 'hardBreak' }); return; }
    const block = ['p', 'div', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag);
    if (block) {
      finish();
      if (['left', 'center', 'right'].includes(node.style.textAlign)) align = node.style.textAlign;
    }
    const blockStart = blocks.length;
    const marks = inherited.map((mark) => ({ ...mark, ...(mark.attrs ? { attrs: { ...mark.attrs } } : {}) }));
    const add = (type: string, attrs?: Record<string, string>) => {
      const index = marks.findIndex((mark) => mark.type === type);
      if (index >= 0) marks.splice(index, 1);
      marks.push({ type, ...(attrs ? { attrs } : {}) });
    };
    if (['b', 'strong'].includes(tag) || node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600) add('bold');
    if (['i', 'em'].includes(tag) || node.style.fontStyle === 'italic') add('italic');
    const decoration = node.style.textDecoration + ' ' + node.style.textDecorationLine;
    if (tag === 'u' || decoration.includes('underline')) add('underline');
    if (['s', 'del', 'strike'].includes(tag) || decoration.includes('line-through')) add('strike');
    const highlight = colour(node.style.backgroundColor);
    if (tag === 'mark' || highlight) add('highlight', { color: highlight || '#F1D78A' });
    const styles: Record<string, string> = {};
    const font = fonts.find((f) => node.style.fontFamily.split(',')[0].trim().replace(/["']/g, '').toLowerCase() === f.toLowerCase());
    if (font) styles.fontFamily = font;
    if (sizes.some((s) => node.style.fontSize === s + 'px')) styles.fontSize = node.style.fontSize;
    const ink = colour(node.style.color);
    if (ink) styles.color = ink;
    if (Object.keys(styles).length) {
      const previous = marks.find((mark) => mark.type === 'textStyle')?.attrs || {};
      add('textStyle', { ...previous, ...styles });
    }
    for (const child of node.childNodes) visit(child, marks, depth + 1);
    if (block) {
      if (!inline.length && blocks.length === blockStart && tag === 'p') blocks.push({ type: 'paragraph' });
      finish(); align = undefined;
    }
  }
  try {
    for (const node of template.content.childNodes) visit(node, [], 0);
    finish();
    const content: JSONContent = { type: 'doc', content: blocks };
    const hasText = blocks.some((block) => block.content?.some((node) => node.type === 'text' && node.text?.trim()));
    return hasText && validEntry({ ...newEntry(), content }) ? blocks : null;
  } catch { return null; }
}
