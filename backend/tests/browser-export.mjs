import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer as createSocket } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

// All records, keys, files and accounts in this test are generated for this run.
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = fileURLToPath(new URL('../../test-results/phase-19/', import.meta.url));
const port = await new Promise((resolve, reject) => {
  const socket = createSocket(); socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => { const p = socket.address().port; socket.close(() => resolve(p)); });
});
const origin = 'http://127.0.0.1:' + port;
const vaultPass = 'Synthetic test vault ' + randomBytes(24).toString('base64url');
// Public passphrase for the fictional sample artifact only.
const backupPass = 'Fictional sample backup passphrase 19';
let mongo, mongoose, api, vite, browser, step = 'initialization';
try {
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri(); assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    TRUST_PROXY_HOPS: '0', SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: origin });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase(); await ensureUserIndexes(); await ensureVaultIndexes();
  await ensureDiaryIndexes(); await ensureEntryIndexes(); await initializeAuth();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  api = await new Promise((resolve, reject) => {
    const server = createApp(store).listen(0, '127.0.0.1', () => resolve(server)); server.once('error', reject);
  });
  const backend = 'http://127.0.0.1:' + api.address().port;
  const { createServer } = await import('vite');
  vite = await createServer({ root, server: { host: '127.0.0.1', port, strictPort: true, hmr: false,
    proxy: { '/api': { target: backend, changeOrigin: false } } } });
  await vite.listen();
  async function account(email) {
    let cookie = '';
    async function request(path, options = {}) {
      const response = await fetch(backend + '/api' + path, { ...options, headers: {
        Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers } });
      const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
      assert.ok(response.ok, 'Synthetic account setup failed.'); return response.json();
    }
    const { csrfToken } = await request('/auth/csrf');
    const password = randomBytes(32).toString('base64url');
    const { user } = await request('/auth/register', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
    }, body: JSON.stringify({ fullName: 'Synthetic Reader', email, password, confirmPassword: password }) });
    const [name, ...value] = cookie.split('='); return { id: user.id, cookie: { name, value: value.join('='),
      domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' } };
  }
  const a = await account('export-a@example.test'), b = await account('export-b@example.test');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  async function context(account, mobile = false) {
    const c = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } });
    await c.addCookies([account.cookie]); return c;
  }
  const ca = await context(a), cb = await context(b);
  const pa = await ca.newPage(), pb = await cb.newPage();
  await pa.goto(origin + '/tests/export-browser.html'); await pb.goto(origin + '/tests/export-browser.html');
  const image = (await sharp({ create: { width: 100, height: 80, channels: 3, background: '#b75d4b' } }).png().toBuffer()).toString('base64');
  step = 'creating encrypted synthetic diary and backup';
  const source = await pa.evaluate(async ({ account, vaultPass, backupPass, image }) => {
    const { createVault } = await import('/src/crypto/keyManagement.ts');
    const { vaultService } = await import('/src/services/vaultService.ts');
    const { encryptMetadata } = await import('/src/bookshelf/diaryCrypto.ts');
    const { diaryService } = await import('/src/services/diaryService.ts');
    const { entryService } = await import('/src/services/entryService.ts');
    const { attachmentService } = await import('/src/services/attachmentService.ts');
    const { encryptPhoto } = await import('/src/photos/attachmentCrypto.ts');
    const { newEntry, sealEntry } = await import('/src/writing/entry.ts');
    const { defaultPersonalisation } = await import('/src/personalisation/settings.ts');
    const { createBackup, openBackup } = await import('/src/export/backupFormat.ts');
    const { exportRecords, inspectBackup, listExportEntries } = await import('/src/export/diaryBackup.ts');
    const { generatePdf } = await import('/src/export/pdfExport.ts');
    const { defaultPdfOptions } = await import('/src/export/options.ts');
    const signal = new AbortController().signal;
    const vault = await createVault(account, vaultPass, signal); await vaultService.setup(account, vault.envelope, signal);
    const key = vault.key, diary = crypto.randomUUID(), settings = defaultPersonalisation();
    settings.ownership.enabled = true; settings.cover.owner = 'Fictional Reader';
    const metadata = { title: 'Fictional garden journal', cover: 'chestnut', personalisation: settings };
    await diaryService.create(account, diary, await encryptMetadata(key, account, diary, metadata), signal);
    const entry = crypto.randomUUID(), attachment = crypto.randomUUID(), photoId = crypto.randomUUID();
    const anchor = { position: 1, pageOffset: 0, page: 0, x: 54, y: 145, kind: 'page' };
    const doc = newEntry('2024-03-01'); doc.title = 'Fictional spring';
    doc.content = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [
      { type: 'text', text: 'Dear garden · प्रिय डायरी · आजचा दिवस 🌸', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' A quiet morning.', marks: [{ type: 'italic' }] },
    ] }] };
    doc.memory = { version: 1, mood: 'happy', weather: 'sunny', favourite: true,
      bookmarks: [{ id: crypto.randomUUID(), name: 'Spring', color: 'burgundy', anchor }] };
    doc.drawings = { version: 1, strokes: [{ id: crypto.randomUUID(), anchor, tool: 'pencil', color: '#653C25',
      width: 3, opacity: 1, seed: 7, points: [[50, 350, .5], [130, 390, .7]] }] };
    doc.photos = { version: 1, items: [{ id: photoId, attachmentId: attachment, anchor, x: 430, y: 470,
      width: 150, height: 130, rotation: 8, crop: [0, 0, 1, 1], frame: 'white', filter: 'original',
      brightness: 100, contrast: 100, saturation: 100, intensity: 100, caption: 'Fictional flower',
      font: 'Caveat', ink: '#653C25', fontSize: 16, layer: 'front', locked: false }] };
    doc.decorations = { version: 1, items: [{ id: crypto.randomUUID(), assetId: 'pressed-flowers/rose-and-babys-breath',
      anchor, x: 130, y: 510, width: 100, height: 110, rotation: -5, layer: 'front', locked: false,
      flipX: false, flipY: false, opacity: 1 }] };
    const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
    const packed = new Uint8Array(bytes.length + 1); packed[0] = 2; packed.set(bytes, 1);
    const ctx = { account, diary, entry };
    const full = await encryptPhoto(key, packed.buffer, ctx, attachment, 'photo');
    const thumb = await encryptPhoto(key, packed.buffer, ctx, attachment, 'thumbnail');
    await attachmentService.upload(account, diary, entry, { id: attachment, iv: full.iv, data: full.data,
      thumbnailIv: thumb.iv, thumbnail: thumb.data }, signal);
    await entryService.create(account, diary, entry, await sealEntry(key, account, diary, entry, doc), signal, [attachment]);
    const second = crypto.randomUUID(), other = newEntry('2024-06-30'); other.title = 'Fictional summer';
    other.content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A second memory.' }] }] };
    await entryService.create(account, diary, second, await sealEntry(key, account, diary, second, other), signal);
    const blob = await createBackup(exportRecords(key, account, [diary], signal), backupPass, signal);
    const session = await openBackup(blob, backupPass, signal), preview = await inspectBackup(blob, session, signal);
    if (preview[0].entries !== 2 || preview[0].attachments !== 1) throw new Error('Invalid backup preview.');
    async function rejects(candidate, pass) {
      try { await inspectBackup(candidate, await openBackup(candidate, pass, signal), signal); return false; } catch { return true; }
    }
    if (!await rejects(blob, 'wrong passphrase')) throw new Error('Wrong passphrase accepted.');
    if (!await rejects(blob.slice(0, -12), backupPass)) throw new Error('Truncation accepted.');
    const corrupt = new Uint8Array(await blob.arrayBuffer());
    const headerSize = 10 + 4 + new DataView(corrupt.buffer).getUint32(10);
    let at = headerSize;
    for (let i = 0; i < 3; i++) at += 4 + new DataView(corrupt.buffer).getUint32(at);
    corrupt[at + 8] ^= 1;
    if (!await rejects(new Blob([corrupt]), backupPass)) throw new Error('Tampered attachment accepted.');
    const original = new Uint8Array(await blob.arrayBuffer()), view = new DataView(original.buffer);
    const firstEnd = headerSize + 4 + view.getUint32(headerSize);
    const secondEnd = firstEnd + 4 + view.getUint32(firstEnd);
    const reordered = new Blob([original.slice(0, headerSize), original.slice(firstEnd, secondEnd),
      original.slice(headerSize, firstEnd), original.slice(secondEnd)]);
    if (!await rejects(reordered, backupPass)) throw new Error('Reordered frames accepted.');
    const summaries = await listExportEntries(key, account, diary, signal);
    const pdf = await generatePdf(key, account, diary, metadata, summaries, { ...defaultPdfOptions, size: 'A5', duplex: true }, signal);
    const abort = new AbortController(); abort.abort();
    let cancelled = false; try { await createBackup(exportRecords(key, account, [diary], abort.signal), backupPass, abort.signal); }
    catch { cancelled = true; } if (!cancelled) throw new Error('Cancellation failed.');
    const mid = new AbortController();
    try { await createBackup(exportRecords(key, account, [diary], mid.signal), backupPass, mid.signal, () => mid.abort()); }
    catch { /* The next frame must observe cancellation. */ }
    if (!mid.signal.aborted) throw new Error('Mid-export cancellation failed.');
    // Exercise incremental processing without creating additional server records.
    const largeDiary = crypto.randomUUID();
    async function* large() {
      yield { kind: 'diary', diary: largeDiary, metadata: { title: 'Fictional long diary', cover: 'chestnut' } };
      for (let i = 0; i < 1000; i++) yield { kind: 'entry', diary: largeDiary, entry: crypto.randomUUID(), document: other };
    }
    const largeBlob = await createBackup(large(), backupPass, signal);
    const largeSession = await openBackup(largeBlob, backupPass, signal);
    if ((await inspectBackup(largeBlob, largeSession, signal))[0].entries !== 1000) throw new Error('Large backup failed.');
    async function base64(b) {
      const data = new Uint8Array(await b.arrayBuffer()); let s = '';
      for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192)); return btoa(s);
    }
    return { backup: await base64(blob), pdf: await base64(pdf), doc, diary };
  }, { account: a.id, vaultPass, backupPass, image });
  const pdfBytes = Buffer.from(source.pdf, 'base64');
  assert.ok((await PDFDocument.load(pdfBytes)).getPageCount() >= 4);
  await mkdir(output, { recursive: true });
  await writeFile(output + 'fictional-diary.pdf', pdfBytes);
  await writeFile(output + 'fictional-diary.deardiary', Buffer.from(source.backup, 'base64'));

  step = 'cross-account interrupted restore and duplicate prevention';
  const result = await pb.evaluate(async ({ account, vaultPass, backupPass, backup, original }) => {
    const { createVault } = await import('/src/crypto/keyManagement.ts');
    const { vaultService } = await import('/src/services/vaultService.ts');
    const { openBackup } = await import('/src/export/backupFormat.ts');
    const { inspectBackup, restoreBackup } = await import('/src/export/diaryBackup.ts');
    const { diaryService } = await import('/src/services/diaryService.ts');
    const { entryService } = await import('/src/services/entryService.ts');
    const { openEntry } = await import('/src/writing/entry.ts');
    const { attachmentService } = await import('/src/services/attachmentService.ts');
    const { decryptPhoto } = await import('/src/photos/attachmentCrypto.ts');
    const signal = new AbortController().signal;
    const vault = await createVault(account, vaultPass, signal); await vaultService.setup(account, vault.envelope, signal);
    const bytes = Uint8Array.from(atob(backup), (c) => c.charCodeAt(0)), blob = new Blob([bytes]);
    const session = await openBackup(blob, backupPass, signal), preview = await inspectBackup(blob, session, signal);
    const ids = new Set(preview.map((p) => p.id));
    const controller = new AbortController(), originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (String(args[0]).includes('/restores/') && String(args[0]).endsWith('/entries') && args[1]?.method === 'POST' && response.ok) controller.abort();
      return response;
    };
    let interrupted = false;
    try { await restoreBackup(blob, session, preview, ids, vault.key, account, controller.signal); }
    catch { interrupted = controller.signal.aborted; } finally { window.fetch = originalFetch; }
    if (!interrupted || (await diaryService.list(null, signal)).diaries.length) throw new Error('Interrupted diary became visible.');
    await restoreBackup(blob, session, preview, ids, vault.key, account, signal);
    await restoreBackup(blob, session, preview, ids, vault.key, account, signal);
    const shelf = (await diaryService.list(null, signal)).diaries;
    if (shelf.length !== 1) throw new Error('Duplicate restore created another diary.');
    const diary = shelf[0].diaryId, rows = (await entryService.list(diary, null, signal)).entries;
    if (rows.length !== 2) throw new Error('Missing restored entries.');
    const docs = await Promise.all(rows.map((r) => openEntry(vault.key, account, diary, r)));
    const index = docs.findIndex((d) => d.title === original.title), doc = docs[index];
    if (!doc || JSON.stringify(doc.content) !== JSON.stringify(original.content) ||
      JSON.stringify(doc.preferences) !== JSON.stringify(original.preferences) || doc.memory?.mood !== original.memory.mood ||
      doc.drawings?.strokes[0].points.length !== original.drawings.strokes[0].points.length ||
      doc.decorations?.items[0].assetId !== original.decorations.items[0].assetId) throw new Error('Restored content differs.');
    const photo = doc.photos.items[0], entry = rows[index].entryId;
    const hashes = [];
    for (const thumbnail of [false, true]) {
      const r = await attachmentService.get(diary, entry, photo.attachmentId, thumbnail, signal);
      const image = await decryptPhoto(vault.key, r.data, r.iv, { account, diary, entry }, photo.attachmentId, thumbnail ? 'thumbnail' : 'photo');
      hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await image.arrayBuffer()))).join(','));
    }
    return { hashes, diary };
  }, { account: b.id, vaultPass, backupPass, backup: source.backup, original: source.doc });
  const expectedHash = (await import('node:crypto')).createHash('sha256').update(Buffer.from(image, 'base64')).digest();
  assert.deepEqual(result.hashes, [Array.from(expectedHash).join(','), Array.from(expectedHash).join(',')]);
  assert.notEqual(result.diary, source.diary);

  step = 'desktop and mobile dialog screenshots';
  async function screenshot(c, filename) {
    const page = await c.newPage(); await page.goto(origin + '/vault/unlock');
    await page.getByLabel('Diary passphrase', { exact: true }).fill(vaultPass);
    await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/bookshelf');
    await page.getByRole('button', { name: 'Actions for Fictional garden journal' }).click();
    await page.getByRole('button', { name: 'Export & Backup' }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Export & Backup' }); await dialog.waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Download PDF' }).isDisabled(), true);
    await dialog.getByLabel('I understand this creates an unencrypted PDF.').check();
    await page.screenshot({ path: output + filename });
    await dialog.getByRole('button', { name: 'Print diary' }).click();
    assert.ok(await dialog.getByLabel('Double-sided preparation').isVisible());
    await dialog.getByRole('button', { name: 'Encrypted backup' }).click();
    assert.ok(await dialog.getByLabel('Backup passphrase', { exact: true }).isVisible());
    return { page, dialog };
  }
  const desktop = await screenshot(ca, 'export-desktop.png');
  const cm = await context(a, true); await screenshot(cm, 'export-mobile.png');
  step = 'checking PDF download and print preparation';
  await desktop.dialog.getByRole('button', { name: 'Download as PDF' }).click();
  await desktop.dialog.getByLabel('I understand this creates an unencrypted PDF.').check();
  const downloaded = desktop.page.waitForEvent('download');
  await desktop.dialog.getByRole('button', { name: 'Download PDF' }).click();
  assert.equal((await downloaded).suggestedFilename(), 'dear-diary.pdf');
  await desktop.dialog.getByRole('button', { name: 'Print diary' }).click();
  await desktop.dialog.getByLabel('Double-sided preparation').check();
  await desktop.dialog.getByLabel('I understand this creates an unencrypted PDF.').check();
  await desktop.dialog.getByRole('button', { name: 'Prepare print layout' }).click();
  await desktop.dialog.getByTitle('Print-ready PDF').waitFor();
  assert.match(await desktop.dialog.getByRole('link', { name: 'Open PDF in new tab' }).getAttribute('href'), /^blob:/);
  await desktop.page.evaluate(() => { const channel = new BroadcastChannel('dear-diary-vault-lock'); channel.postMessage('lock'); channel.close(); });
  await desktop.page.waitForURL('**/vault/unlock');
  console.info('Phase 19 isolated browser checks passed. Fictional samples: test-results/phase-19/');
} catch (error) {
  console.error('Phase 19 browser check failed during ' + step + ': ' + error.name + ': ' + String(error.message).split('\n')[0].slice(0, 200));
  process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
