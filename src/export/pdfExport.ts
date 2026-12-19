import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { JSONContent } from '@tiptap/core';
import latinFont from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff?url';
import devanagariFont from '@fontsource/noto-serif-devanagari/files/noto-serif-devanagari-devanagari-400-normal.woff?url';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/dancing-script/latin-400.css';
import '@fontsource/kalam/latin-400.css';
import '@fontsource/kalam/devanagari-400.css';
import '@fontsource/patrick-hand/latin-400.css';
import '@fontsource/great-vibes/latin-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/noto-serif-devanagari/devanagari-400.css';
import { covers, type DiaryMetadata } from '../bookshelf/covers';
import { diaryAssets } from '../assets/images/diaryAssets';
import { renderStroke } from '../drawing/StrokeRenderer';
import { paintPhoto } from '../photos/photoArtwork';
import { assetFor } from '../studio/catalog';
import { sortScrapbook } from '../studio/scrapbook';
import { paperColour, type Signature } from '../personalisation/settings';
import { coverLines, coverPositions, embossColours } from '../personalisation/coverDesign';
import { fitPhoto } from '../photos/geometry';
import { memoryIllustrationUrl } from '../memories/MemoryIllustration';
import { memoryLabel, type Mood, type Weather } from '../memories/memory.types';
import type { EntryDocument } from '../writing/entry';
import { openEntry } from '../writing/entry';
import { entryService } from '../services/entryService';
import { attachmentService } from '../services/attachmentService';
import { decryptPhoto } from '../photos/attachmentCrypto';
import type { EntrySummary } from './diaryBackup';
import type { PdfOptions } from './options';
type TextRun = { text: string; x: number; y: number; size: number; colour: string; font: string;
  underline?: boolean; strike?: boolean; highlight?: string; width: number };
type Line = { runs: TextRun[] };
type Plan = { lines: Line[]; signatures: { value: Signature; y: number }[] };
const W = 600, H = 800, LEFT = 54, RIGHT = 546, TOP = 145, BOTTOM = 730;
const dark = '#503323';
function canvasFont(size: number, font: string, bold = false, italic = false) {
  return (italic ? 'italic ' : '') + (bold ? 'bold ' : '') + size + 'px "' + font + '", "Noto Serif Devanagari", Georgia, serif';
}
function signature(ctx: CanvasRenderingContext2D, value: Signature, x: number, y: number, width: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(width / 600, width / 600);
  ctx.strokeStyle = value.colour; ctx.lineCap = 'round';
  for (const stroke of value.strokes) {
    for (let i = 0; i < stroke.length; i++) {
      const a = stroke[Math.max(0, i - 1)], b = stroke[i];
      ctx.lineWidth = value.width * (.55 + .9 * b[2]); ctx.beginPath();
      ctx.moveTo(a[0] * 600, a[1] * 220); ctx.lineTo(b[0] * 600 + .01, b[1] * 220); ctx.stroke();
    }
  }
  ctx.restore();
}
// Browser text shaping handles Devanagari and emoji before the page is encoded.
export function layoutEntry(doc: EntryDocument, options: PdfOptions, ctx: CanvasRenderingContext2D): Plan[] {
  const pages: Plan[] = [{ lines: [], signatures: [] }];
  let page = pages[0], y = TOP + 40, x = LEFT;
  const addPage = () => {
    if (pages.length >= 200) throw new Error('The PDF exceeds 200 pages.');
    page = { lines: [], signatures: [] }; pages.push(page); y = TOP; x = LEFT;
  };
  const base = options.style === 'original' ? doc.preferences.size : 20;
  const newline = () => { x = LEFT; y += base * 1.5; if (y > BOTTOM) addPage(); };
  let line: Line = { runs: [] }, alignment = 'left';
  const commitLine = () => {
    if (line.runs.length) {
      const shift = alignment === 'center' ? (RIGHT - x) / 2 : alignment === 'right' ? RIGHT - x : 0;
      for (const run of line.runs) run.x += Math.max(0, shift);
      page.lines.push(line);
    }
    line = { runs: [] };
  };
  for (const paragraph of doc.content.content ?? []) {
    alignment = options.style === 'original' ? String(paragraph.attrs?.textAlign || 'left') : 'left';
    const chunks = paragraph.content ?? [];
    for (const node of chunks) {
      if (node.type === 'hardBreak') { commitLine(); newline(); continue; }
      if (node.type === 'signature') {
        commitLine();
        if (x > LEFT) newline();
        if (options.signature && node.attrs?.signature) {
          if (y + 110 > BOTTOM) addPage();
          page.signatures.push({ value: node.attrs.signature as Signature, y }); y += 110;
        }
        x = LEFT; continue;
      }
      const marks = node.marks ?? [], style = marks.find((m) => m.type === 'textStyle')?.attrs;
      const size = options.style === 'original' && typeof style?.fontSize === 'string' ? parseFloat(style.fontSize) || base : base;
      const font = options.style === 'original' ? String(style?.fontFamily || doc.preferences.font)
        : options.style === 'minimal' ? 'Inter' : 'Cormorant Garamond';
      const colour = options.style === 'original' ? String(style?.color || doc.preferences.ink) : '#252525';
      const bold = marks.some((m) => m.type === 'bold'), italic = marks.some((m) => m.type === 'italic');
      ctx.font = canvasFont(size, font, bold, italic);
      const tokens = (node.text || '').match(/\S+\s*|\s+/gu) ?? [];
      for (const token of tokens) {
        const width = ctx.measureText(token).width;
        if (x > LEFT && x + width > RIGHT) { commitLine(); newline(); }
        // Split exceptionally long tokens by grapheme, keeping combining marks together.
        const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
        const pieces = width <= RIGHT - LEFT ? [token] : segmenter ? [...segmenter.segment(token)].map((s) => s.segment) : Array.from(token);
        for (const text of pieces) {
          const w = ctx.measureText(text).width;
          if (x > LEFT && x + w > RIGHT) { commitLine(); newline(); }
          line.runs.push({ text, x, y, size, colour, width: w, font: (bold ? 'bold ' : '') + (italic ? 'italic ' : '') + font,
            underline: marks.some((m) => m.type === 'underline'), strike: marks.some((m) => m.type === 'strike'),
            highlight: marks.find((m) => m.type === 'highlight')?.attrs?.color as string | undefined });
          x += w;
        }
      }
    }
    commitLine(); newline();
  }
  const last = Math.max(0, ...[
    ...(doc.photos?.items ?? []), ...(doc.decorations?.items ?? []), ...(doc.drawings?.strokes ?? []),
    ...(doc.memory?.bookmarks ?? []),
  ].map((item) => item.anchor.page));
  if (last >= 200) throw new Error('An item lies beyond the 200-page PDF limit.');
  while (pages.length <= last) addPage();
  return pages;
}
function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    const clean = () => { signal.removeEventListener('abort', abort); image.onload = image.onerror = null; };
    const abort = () => { clean(); image.src = ''; reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    image.onload = () => { clean(); resolve(image); };
    image.onerror = () => { clean(); reject(new Error('An export image could not be loaded.')); };
    image.src = url;
  });
}
async function blobImage(blob: Blob, signal: AbortSignal) {
  const url = URL.createObjectURL(blob);
  try { return await loadImage(url, signal); } finally { URL.revokeObjectURL(url); }
}
const jpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Unable to render the PDF page.')), 'image/jpeg', .9));
function drawRuns(ctx: CanvasRenderingContext2D, runs: TextRun[]) {
  for (const r of runs) {
    const bold = r.font.startsWith('bold '), italic = r.font.includes('italic ');
    const font = r.font.replace(/^(?:bold |italic )+/g, '');
    ctx.font = canvasFont(r.size, font, bold, italic); ctx.fillStyle = r.colour;
    if (r.highlight) { ctx.fillStyle = r.highlight; ctx.fillRect(r.x, r.y - r.size * .8, r.width, r.size); ctx.fillStyle = r.colour; }
    ctx.fillText(r.text, r.x, r.y);
    if (r.underline || r.strike) ctx.fillRect(r.x, r.y + (r.strike ? -r.size * .3 : r.size * .1), r.width, Math.max(1, r.size / 18));
  }
}
function paper(ctx: CanvasRenderingContext2D, doc: EntryDocument, metadata: DiaryMetadata, options: PdfOptions, texture?: HTMLImageElement) {
  const original = options.style === 'original';
  const p = metadata.personalisation?.paper;
  ctx.fillStyle = original ? (p ? paperColour(p.theme) : '#f1dfbb') : options.style === 'elegant' ? '#fffdf7' : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  if (original && texture) {
    ctx.save(); ctx.globalAlpha = p ? .65 : 1; ctx.drawImage(texture, 0, 0, W, H); ctx.restore();
  }
  if (options.style === 'elegant') {
    ctx.save(); ctx.fillStyle = '#b7a186'; ctx.fillRect(LEFT, 118, RIGHT - LEFT, .8); ctx.restore();
  }
  if (!original) return;
  const layout = doc.paperOverride || !p ? doc.paper : p.layout.toLowerCase();
  if (layout === 'blank') return;
  ctx.save(); ctx.globalAlpha = (p?.opacity ?? 24) / 100; ctx.fillStyle = p?.lineColour || '#9c7947';
  const step = p?.spacing || 36;
  for (let y = TOP + step; y < 745; y += step) {
    if (layout === 'dotted') for (let x = LEFT; x < RIGHT; x += 12) ctx.fillRect(x, y, 2, 2);
    else ctx.fillRect(LEFT, y, RIGHT - LEFT, 1);
  }
  ctx.restore();
}
async function artwork(ctx: CanvasRenderingContext2D, doc: EntryDocument, page: number, layer: 'back' | 'front',
  options: PdfOptions, photo: (id: string) => Promise<Blob>, signal: AbortSignal) {
  const items = sortScrapbook(options.photos ? doc.photos?.items ?? [] : [], options.decorations ? doc.decorations?.items ?? [] : []);
  for (const item of items) {
    signal.throwIfAborted();
    const p = { ...item.item, ...fitPhoto(item.item) };
    if (p.anchor.page !== page || p.layer !== layer) continue;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rotation * Math.PI / 180);
    try {
      if (item.kind === 'photo') {
        const image = await blobImage(await photo(item.item.attachmentId), signal);
        const tile = document.createElement('canvas'); paintPhoto(tile, image, item.item);
        ctx.drawImage(tile, -p.width / 2, -p.height / 2, p.width, p.height); tile.width = tile.height = 1;
        if (item.item.caption && !['white', 'cream'].includes(item.item.frame)) {
          ctx.fillStyle = '#f8eed9'; ctx.fillRect(-p.width / 2, p.height / 2 - 20, p.width, 20);
          ctx.font = canvasFont(Math.min(15, p.width / 8), item.item.font); ctx.fillStyle = item.item.ink;
          ctx.textAlign = 'center'; ctx.fillText(item.item.caption, 0, p.height / 2 - 5, p.width * .92); ctx.textAlign = 'left';
        }
      } else {
        const asset = assetFor(item.item.assetId);
        if (!asset) throw new Error('A sticker is unavailable.');
        const image = await loadImage(asset.url, signal);
        ctx.globalAlpha = item.item.opacity; ctx.scale(item.item.flipX ? -1 : 1, item.item.flipY ? -1 : 1);
        ctx.drawImage(image, -p.width / 2, -p.height / 2, p.width, p.height);
      }
    } finally { ctx.restore(); }
  }
}
export async function generatePdf(key: CryptoKey, account: string, diary: string, metadata: DiaryMetadata,
  entries: EntrySummary[], options: PdfOptions, signal: AbortSignal, progress?: (n: number, total: number) => void): Promise<Blob> {
  signal.throwIfAborted();
  if (entries.length > 2000) throw new Error('The PDF exceeds the 2,000 entry limit.');
  await document.fonts.ready;
  await Promise.all([document.fonts.load('24px "Cormorant Garamond"', 'Dear Diary'),
    document.fonts.load('24px "Noto Serif Devanagari"', 'प्रिय डायरी')]);
  const texture = options.style === 'original' ? await loadImage(diaryAssets.paper, signal) : undefined;
  signal.throwIfAborted();
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit);
  pdf.setTitle('Dear Diary export'); pdf.setAuthor(''); pdf.setSubject(''); pdf.setCreator('Dear Diary'); pdf.setProducer('Dear Diary');
  let fonts: { latin: PDFFont; indic: PDFFont } | undefined;
  try {
    const bytes = await Promise.all([latinFont, devanagariFont].map(async (url) => {
      const response = await fetch(url, { signal }); if (!response.ok) throw new Error('Font unavailable.');
      return response.arrayBuffer();
    }));
    fonts = { latin: await pdf.embedFont(bytes[0], { subset: true }), indic: await pdf.embedFont(bytes[1], { subset: true }) };
  } catch (error) { if (signal.aborted) throw error; }
  const [pw, ph] = options.size === 'A4' ? [595.28, 841.89] : [419.53, 595.28];
  const canvas = document.createElement('canvas'); canvas.width = Math.round(pw * 2); canvas.height = Math.round(ph * 2);
  const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas rendering is unavailable.');
  const ctx: CanvasRenderingContext2D = context;
  const binding = options.binding * 72 / 25.4;
  const scale = Math.min((pw - 72 - binding) / W, (ph - 60) / H);
  const width = W * scale, height = H * scale;
  let count = 0;
  const toc: { title: string; page: number }[] = [];
  const stampImages = new Map<string, Promise<HTMLImageElement>>();
  async function stamps(mood?: Mood, weather?: Weather, favourite?: boolean) {
    let x = LEFT;
    for (const [label, url] of [[mood, memoryIllustrationUrl(mood)], [weather, memoryIllustrationUrl(undefined, weather)]] as const) {
      if (!label) continue;
      if (url && options.style !== 'minimal') {
        let image = stampImages.get(url);
        if (!image) { image = loadImage(url, signal); stampImages.set(url, image); }
        ctx.drawImage(await image, x, 115, 24, 24); x += 28;
      }
      ctx.font = canvasFont(14, 'Cormorant Garamond'); ctx.fillStyle = dark;
      const text = memoryLabel(label); ctx.fillText(text, x, 133); x += ctx.measureText(text).width + 14;
    }
    if (favourite) { ctx.font = canvasFont(14, 'Cormorant Garamond'); ctx.fillStyle = dark; ctx.fillText('Favourite', x, 133); }
  }
  function start() {
    if (count >= 200) throw new Error('The PDF exceeds 200 pages.');
    const leftMargin = options.duplex && count % 2 ? 36 : 36 + binding;
    const x = leftMargin + (pw - 72 - binding - width) / 2, y = (ph - height) / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(2 * scale, 0, 0, 2 * scale, 2 * x, 2 * y);
    return { x, y };
  }
  const charsets = fonts ? { latin: new Set(fonts.latin.getCharacterSet()), indic: new Set(fonts.indic.getCharacterSet()) } : undefined;
  async function finish(pos: { x: number; y: number }, runs: TextRun[] = []) {
    signal.throwIfAborted();
    if (options.numbers) {
      ctx.font = canvasFont(15, 'Cormorant Garamond'); ctx.fillStyle = '#665548'; ctx.textAlign = 'center';
      ctx.fillText(String(count + 1), W / 2, 780); ctx.textAlign = 'left';
    }
    const jpg = await jpeg(canvas), image = await pdf.embedJpg(await jpg.arrayBuffer());
    const page = pdf.addPage([pw, ph]); page.drawImage(image, { x: 0, y: 0, width: pw, height: ph });
    // An embedded, invisible text layer makes supported scripts searchable.
    if (fonts) for (const run of runs) {
      const font = /[\u0900-\u097f]/u.test(run.text) ? fonts.indic : fonts.latin;
      const supported = /[\u0900-\u097f]/u.test(run.text) ? charsets!.indic : charsets!.latin;
      const text = Array.from(run.text).filter((c) => supported.has(c.codePointAt(0)!)).join('');
      if (!text.trim()) continue;
      try { page.drawText(text, { font, size: run.size * scale, x: pos.x + run.x * scale,
        y: ph - pos.y - run.y * scale, opacity: 0 }); } catch { /* Raster rendering remains authoritative. */ }
    }
    count++;
  }
  function heading(text: string, y: number, size = 32) {
    ctx.fillStyle = dark; ctx.font = canvasFont(size, options.style === 'minimal' ? 'Inter' : 'Cormorant Garamond');
    ctx.fillText(text, LEFT, y, RIGHT - LEFT);
  }
  try {
    if (options.cover) {
      const pos = start(), image = await loadImage(covers[metadata.cover], signal);
      ctx.fillStyle = options.style === 'original' ? '#653c25' : '#fff'; ctx.fillRect(0, 0, W, H);
      if (options.style === 'original') ctx.drawImage(image, 0, 0, W, H);
      const design = metadata.personalisation?.cover;
      ctx.fillStyle = options.style === 'original' ? (design ? embossColours[design.embossing][0] : '#f3d69a') : dark;
      ctx.textAlign = 'center';
      const lines = coverLines(metadata.title, metadata.personalisation);
      const y = H * (design ? coverPositions[design.position] : .42);
      lines.forEach((line, i) => {
        ctx.font = canvasFont(i ? 20 : 42, 'Cormorant Garamond');
        ctx.fillText(line, W / 2, y + i * 28, W * .70);
      });
      ctx.textAlign = 'left'; await finish(pos);
      // Leave the reverse of the cover unmarked for double-sided printing.
      if (options.duplex) { pdf.addPage([pw, ph]); count++; }
    }
    const personal = metadata.personalisation;
    if (options.ownership && personal?.ownership.enabled) {
      const pos = start(); paper(ctx, { paper: 'blank' } as EntryDocument, metadata, { ...options, style: 'minimal' });
      heading('This diary belongs to', 160, 28);
      if (personal.ownership.owner) heading(personal.cover.owner || metadata.title, 235, 38);
      if (personal.ownership.botanical) { const rose = await loadImage(diaryAssets.rose, signal); ctx.drawImage(rose, 195, 260, 210, 210); }
      if (options.signature && personal.ownership.signature) signature(ctx, personal.signature, LEFT, 480, 220);
      if (personal.ownership.quotation) heading(personal.ownership.quote, 600, 20);
      if (personal.ownership.date) heading(personal.ownership.startDate, 640, 18);
      if (options.photos && personal.ownership.photo && personal.ownership.image) {
        const image = await loadImage(personal.ownership.image, signal); ctx.drawImage(image, 385, 480, 150, 150);
      }
      await finish(pos);
    }
    const tocPages: PDFPage[] = [];
    if (options.contents) {
      for (let i = 0; i < Math.ceil(entries.length / 22); i++) {
        const pos = start(); heading('Table of contents', 95);
        // Reserve pages, fill after all entry page numbers are known.
        const page = pdf.addPage([pw, ph]); tocPages.push(page); count++;
        void pos;
      }
    }
    if (!entries.length && count === 0) {
      const pos = start(); heading('This diary has no entries yet', 100); await finish(pos);
    }
    for (let i = 0; i < entries.length; i++) {
      signal.throwIfAborted();
      const row = (await entryService.get(diary, entries[i].id, signal)).entry;
      const doc = await openEntry(key, account, diary, row); signal.throwIfAborted();
      if (options.style === 'original') {
        await document.fonts.load(canvasFont(doc.preferences.size, doc.preferences.font), 'Dear Diary');
        const styles = new Set<string>();
        for (const p of doc.content.content ?? []) for (const n of p.content ?? []) {
          for (const m of n.marks ?? []) if (m.type === 'textStyle' && typeof m.attrs?.fontFamily === 'string') styles.add(m.attrs.fontFamily);
        }
        for (const font of styles) await document.fonts.load(canvasFont(doc.preferences.size, font), 'Dear Diary');
      }
      toc.push({ title: doc.title || 'Untitled entry', page: count + 1 });
      const plans = layoutEntry(doc, options, ctx);
      const photo = async (id: string) => {
        const rowPhoto = await attachmentService.get(diary, row.entryId, id, false, signal);
        return decryptPhoto(key, rowPhoto.data, rowPhoto.iv, { account, diary, entry: row.entryId }, id, 'photo');
      };
      for (let p = 0; p < plans.length; p++) {
        const pos = start(), plan = plans[p]; paper(ctx, doc, metadata, options, texture);
        await artwork(ctx, doc, p, 'back', options, photo, signal);
        const runs = plan.lines.flatMap((line) => line.runs);
        if (p === 0) {
          heading(doc.title || 'Untitled entry', 76, 32);
          if (options.dates) heading(doc.date || 'Date unknown', 108, 18);
          if (options.stamps) await stamps(doc.memory?.mood, doc.memory?.weather, doc.memory?.favourite);
        }
        drawRuns(ctx, runs);
        if (options.signature) for (const s of plan.signatures) signature(ctx, s.value, LEFT, s.y, 220);
        if (options.drawings) for (const s of doc.drawings?.strokes ?? []) if (s.anchor.page === p) renderStroke(ctx, s);
        await artwork(ctx, doc, p, 'front', options, photo, signal);
        if (options.bookmarks) {
          const marks = (doc.memory?.bookmarks ?? []).filter((b) => b.anchor.page === p);
          if (marks.length) { ctx.fillStyle = '#795249'; ctx.font = canvasFont(14, 'Cormorant Garamond');
            ctx.fillText('Bookmarks: ' + marks.map((b) => b.name).join(', '), LEFT, 753, RIGHT - LEFT); }
        }
        await finish(pos, runs);
      }
      progress?.(i + 1, entries.length);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    // Draw each contents page after pagination, using the same page renderer.
    for (let i = 0; i < tocPages.length; i++) {
      const page = tocPages[i], position = pdf.getPages().indexOf(page);
      count = position; const pos = start();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); heading('Table of contents', 95);
      toc.slice(i * 22, (i + 1) * 22).forEach((t, j) => heading(t.title + '  ·  ' + t.page, 145 + j * 27, 19));
      if (options.numbers) {
        ctx.textAlign = 'center'; ctx.font = canvasFont(15, 'Cormorant Garamond');
        ctx.fillStyle = '#665548'; ctx.fillText(String(position + 1), W / 2, 780); ctx.textAlign = 'left';
      }
      const image = await pdf.embedJpg(await (await jpeg(canvas)).arrayBuffer());
      page.drawImage(image, { x: 0, y: 0, width: pw, height: ph }); void pos;
    }
    signal.throwIfAborted();
    const bytes = await pdf.save(); signal.throwIfAborted();
    return new Blob([bytes as BlobPart], { type: 'application/pdf' });
  } finally { canvas.width = canvas.height = 1; }
}
