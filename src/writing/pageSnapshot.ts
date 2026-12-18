// Draw only visible text into a short-lived canvas for the turning sheet.
// Nothing is encoded, persisted or transmitted.
export function snapshotPage(root: HTMLElement, rect: DOMRect): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 750; canvas.height = 1000;
  const ctx = canvas.getContext('2d');
  if (!ctx || !rect.width || !rect.height) return canvas;
  ctx.scale(canvas.width / rect.width, canvas.height / rect.height);
  const leaf = [...root.querySelectorAll<HTMLElement>('.writing-leaf')]
    .find((el) => Math.abs(el.getBoundingClientRect().left - rect.left) < 2);
  const line = parseFloat(getComputedStyle(root).getPropertyValue('--writing-line')) || 36;
  if (leaf && !leaf.classList.contains('paper-blank')) {
    ctx.fillStyle = '#9c79473b';
    for (let y = rect.height * .18 + line - 1; y < rect.height * .92; y += line) {
      if (leaf.classList.contains('paper-dotted')) {
        for (let x = rect.width * .09; x < rect.width * .91; x += 12) {
          ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill();
        }
      } else ctx.fillRect(rect.width * .09, y, rect.width * .82, 1);
    }
  }
  const title = root.querySelector<HTMLInputElement>('.entry-title');
  if (title?.value) {
    const r = title.getBoundingClientRect();
    if (r.right > rect.left && r.left < rect.right) {
      const style = getComputedStyle(title);
      ctx.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      ctx.fillStyle = style.color;
      ctx.fillText(title.value, r.left - rect.left, r.top - rect.top + parseFloat(style.fontSize) * .82);
    }
  }
  const flow = root.querySelector<HTMLElement>('.writing-flow');
  const flowLeft = flow?.getBoundingClientRect().left ?? 0;
  const scale = Number(flow?.dataset.paperScale) || 1;
  const gap = flow ? parseFloat(getComputedStyle(flow).getPropertyValue('--column-gap')) * scale : 0;
  const step = flow ? flow.getBoundingClientRect().width + gap : 0;
  const column = step ? Math.floor((rect.left + rect.width / 2 - flowLeft + gap / 2) / step) : 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let words = 0;
  while ((node = walker.nextNode()) && words < 12000) {
    const text = node.textContent || '';
    const parent = node.parentElement;
    if (!parent || !text) continue;
    const style = getComputedStyle(parent);
    const fontSize = parseFloat(style.fontSize) * (parent.closest('.writing-flow') ? scale : 1);
    ctx.font = style.fontStyle + ' ' + style.fontWeight + ' ' + fontSize + 'px ' + style.fontFamily;
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'alphabetic';
    const range = document.createRange();
    // Column order is monotonic through a text node. Limit range measurements to
    // the visible sheet even when a single pasted paragraph spans many pages.
    const lowerBound = (target: number) => {
      let lo = 0, hi = text.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        range.setStart(node!, mid); range.setEnd(node!, mid + 1);
        const x = range.getBoundingClientRect().left;
        if (Math.floor((x - flowLeft + gap / 2) / step) < target) lo = mid + 1; else hi = mid;
      }
      return lo;
    };
    const inFlow = !!step && !!parent.closest('.tiptap') && text.length > 128;
    const startOffset = inFlow ? Math.max(0, lowerBound(column) - 2) : 0;
    const endOffset = inFlow ? Math.min(text.length, lowerBound(column + 1) + 2) : text.length;
    for (const match of text.slice(startOffset, endOffset).matchAll(/\S+\s*|\s+/gu)) {
      words++;
      const start = startOffset + match.index!;
      range.setStart(node, start); range.setEnd(node, start + match[0].length);
      const boxes = [...range.getClientRects()];
      if (!boxes.some((r) => r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom)) continue;
      if (boxes.length === 1) {
        const r = boxes[0];
        ctx.fillText(match[0], r.left - rect.left, r.top - rect.top + fontSize * .82);
      } else {
        let offset = start;
        for (const char of Array.from(match[0])) {
          range.setStart(node, offset); offset += char.length; range.setEnd(node, offset);
          const r = range.getBoundingClientRect();
          if (r.right > rect.left && r.left < rect.right) ctx.fillText(char, r.left - rect.left, r.top - rect.top + fontSize * .82);
        }
      }
    }
    range.detach();
  }
  // Draw the visible paper layer into the transient sheet texture. It never leaves memory.
  for (const layer of root.querySelectorAll<HTMLCanvasElement>('.drawing-committed')) {
    const r = layer.getBoundingClientRect();
    if (r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom && layer.width && layer.height) {
      ctx.drawImage(layer, r.left - rect.left, r.top - rect.top, r.width, r.height);
    }
  }
  return canvas;
}
