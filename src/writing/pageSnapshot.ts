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
  const rootStyle = getComputedStyle(root);
  const personal = leaf?.classList.contains('personal-paper');
  const line = parseFloat(rootStyle.getPropertyValue(personal ? '--personal-line-spacing' : '--writing-line')) || 36;
  const margin = personal ? (parseFloat(rootStyle.getPropertyValue('--paper-margin')) || 9) / 100 : .09;
  if (personal) {
    ctx.save();
    ctx.globalAlpha = leaf?.classList.contains('personal-paper--dark') ? .94 : .38;
    ctx.fillStyle = rootStyle.getPropertyValue('--paper-tint') || '#f1dfbb';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.restore();
  }
  if (leaf && !leaf.classList.contains('paper-blank')) {
    ctx.fillStyle = personal ? rootStyle.getPropertyValue('--paper-line') || '#9c7947' : '#9c7947';
    ctx.globalAlpha = personal ? (parseFloat(rootStyle.getPropertyValue('--paper-opacity')) || 0) / 100 : .24;
    for (let y = rect.height * .18 + line - 1; y < rect.height * .92; y += line) {
      if (leaf.classList.contains('paper-dotted')) {
        for (let x = rect.width * margin; x < rect.width * (1 - margin); x += 12) {
          ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill();
        }
      } else ctx.fillRect(rect.width * margin, y, rect.width * (1 - margin * 2), 1);
    }
    if (leaf.classList.contains('paper-square-grid')) {
      for (let x = rect.width * margin; x < rect.width * (1 - margin); x += line) {
        ctx.fillRect(x, rect.height * .18, 1, rect.height * .74);
      }
    }
    if (personal && rootStyle.getPropertyValue('--personal-margin-line').trim() === '1px') {
      ctx.fillRect(rect.width * margin, rect.height * .18, 1, rect.height * .74);
    }
    ctx.globalAlpha = 1;
  }
  const visible = (el: Element) => getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  function drawScrapbook(layer: 'back' | 'front') {
    for (const item of root.querySelectorAll<HTMLElement>('.photo-page--' + layer + ' .photo-item')) {
      const page = item.parentElement?.getBoundingClientRect();
      const image = item.querySelector<HTMLCanvasElement | HTMLImageElement>('.photo-art, .decoration-art');
      if (!page || !image || !visible(item) || page.right <= rect.left || page.left >= rect.right ||
        (image instanceof HTMLImageElement && (!image.complete || !image.naturalWidth))) continue;
      const x = Number(item.dataset.itemX), y = Number(item.dataset.itemY);
      const w = Number(item.dataset.itemWidth) * page.width / 600, h = Number(item.dataset.itemHeight) * page.height / 800;
      if (!Number.isFinite(x + y + w + h) || !w || !h) continue;
      ctx!.save();
      ctx!.translate(page.left - rect.left + x * page.width / 600, page.top - rect.top + y * page.height / 800);
      ctx!.rotate(Number(item.dataset.itemRotation) * Math.PI / 180);
      ctx!.globalAlpha = Number(item.dataset.itemOpacity) || 1;
      if (image instanceof HTMLImageElement) ctx!.scale(image.dataset.flipX === 'true' ? -1 : 1, image.dataset.flipY === 'true' ? -1 : 1);
      ctx!.drawImage(image, -w / 2, -h / 2, w, h); ctx!.restore();
    }
  }
  drawScrapbook('back');
  const title = root.querySelector<HTMLInputElement>('.entry-title');
  if (title?.value && visible(title)) {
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
    if (!parent || !text || !visible(parent) || parent.closest('.photo-item, select')) continue;
    const style = getComputedStyle(parent);
    const memoryLeaf = parent.closest<HTMLElement>('.memory-leaf')?.getBoundingClientRect();
    if (memoryLeaf) {
      ctx.save(); ctx.beginPath();
      ctx.rect(memoryLeaf.left - rect.left, memoryLeaf.top - rect.top, memoryLeaf.width, memoryLeaf.height); ctx.clip();
    }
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
    if (memoryLeaf) ctx.restore();
  }
  for (const image of root.querySelectorAll<HTMLImageElement>('.memory-pages img')) {
    if (!visible(image) || !image.complete || !image.naturalWidth) continue;
    const r = image.getBoundingClientRect(), leaf = image.closest('.memory-leaf')?.getBoundingClientRect();
    if (!leaf || r.right <= rect.left || r.left >= rect.right || r.bottom <= leaf.top || r.top >= leaf.bottom) continue;
    ctx.save(); ctx.beginPath();
    ctx.rect(leaf.left - rect.left, leaf.top - rect.top, leaf.width, leaf.height); ctx.clip();
    ctx.drawImage(image, r.left - rect.left, r.top - rect.top, r.width, r.height); ctx.restore();
  }
  for (const svg of root.querySelectorAll<SVGSVGElement>('.inserted-signature svg')) {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= rect.left || r.left >= rect.right) continue;
    ctx.save(); ctx.translate(r.left - rect.left, r.top - rect.top); ctx.scale(r.width / 600, r.height / 220);
    for (const path of svg.querySelectorAll('path')) {
      const d = path.getAttribute('d'); if (!d) continue;
      ctx.strokeStyle = path.getAttribute('stroke') || '#653c25';
      ctx.lineWidth = Number(path.getAttribute('stroke-width')) || 3; ctx.lineCap = 'round';
      ctx.stroke(new Path2D(d));
    }
    ctx.restore();
  }
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.memory-pages input, .memory-pages select')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect(), style = getComputedStyle(el);
    if (r.right <= rect.left || r.left >= rect.right) continue;
    ctx.font = style.fontSize + ' ' + style.fontFamily; ctx.fillStyle = style.color;
    const value = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text || '' : el.value;
    ctx.fillText(value, r.left - rect.left + 4, r.top - rect.top + r.height * .7);
  }
  for (const el of root.querySelectorAll<HTMLElement>('.memory-pages .calendar-day--selected, .memory-pages .mood-dot')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    ctx.beginPath(); ctx.ellipse(r.left - rect.left + r.width / 2, r.top - rect.top + r.height / 2,
      Math.max(1, r.width / 2 - 2), Math.max(1, r.height / 2 - 2), -.08, 0, Math.PI * 2);
    if (el.classList.contains('mood-dot')) { ctx.fillStyle = getComputedStyle(el).backgroundColor; ctx.fill(); }
    else { ctx.strokeStyle = '#875333'; ctx.lineWidth = 2; ctx.stroke(); }
  }
  // Draw the visible paper layer into the transient sheet texture. It never leaves memory.
  for (const layer of root.querySelectorAll<HTMLCanvasElement>('.drawing-committed')) {
    const r = layer.getBoundingClientRect();
    if (r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom && layer.width && layer.height) {
      ctx.drawImage(layer, r.left - rect.left, r.top - rect.top, r.width, r.height);
    }
  }
  drawScrapbook('front');
  return canvas;
}
