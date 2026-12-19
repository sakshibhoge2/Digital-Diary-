import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServer as createSocket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';

// All accounts and data live in a disposable loopback MongoDB instance.
const root = fileURLToPath(new URL('../../', import.meta.url));
const freePort = () => new Promise((resolve, reject) => {
  const socket = createSocket();
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const port = socket.address().port;
    socket.close(() => resolve(port));
  });
});
let mongo, mongoose, api, vite, browser, page;
let shelfReads = 0;
let shelfUnavailable = true;
const apiResults = [];
const writeRevisions = [];
const drawingOnly = process.env.TEST_DRAWING_ONLY === '1' || process.argv.includes('--drawing');
const photosOnly = process.argv.includes('--photos');
const studioOnly = process.argv.includes('--studio');
const memoryOnly = process.argv.includes('--memories');
const writingOnly = process.env.TEST_WRITING_ONLY === '1' || drawingOnly || photosOnly || studioOnly || memoryOnly;
let step = 'starting isolated services';
try {
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  if (new URL(uri).hostname !== '127.0.0.1') throw new Error();
  Object.assign(process.env, {
    NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '', TRUST_PROXY_HOPS: '0',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: origin,
  });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { Diary, ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { Entry, ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase();
  await ensureUserIndexes();
  await ensureVaultIndexes();
  await ensureDiaryIndexes();
  await ensureEntryIndexes();
  await initializeAuth();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  api = await new Promise((resolve, reject) => {
    const listener = createApp(store).listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const apiOrigin = 'http://127.0.0.1:' + api.address().port;
  const { createServer } = await import('vite');
  vite = await createServer({
    root,
    // Keep lazy vault/editor imports from triggering a full reload after unlock.
    optimizeDeps: { noDiscovery: true, include: ['@noble/hashes/argon2.js', '@react-three/drei/core/RoundedBox',
      '@react-three/fiber', '@tiptap/core', '@tiptap/pm/transform', '@tiptap/extension-highlight',
      '@tiptap/extension-text-align', '@tiptap/extension-text-style', '@tiptap/react', '@tiptap/starter-kit',
      '@zxcvbn-ts/core', '@zxcvbn-ts/language-common', '@zxcvbn-ts/language-en', 'framer-motion', 'gsap',
      'lucide-react', 'react', 'react-dom/client', 'react/jsx-dev-runtime', 'react/jsx-runtime', 'react-router-dom', 'three'] },
    // A dev-server HMR reconnect reloads the page and would discard the unlocked vault.
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false,
      proxy: { '/api': { target: apiOrigin, changeOrigin: false } } },
  });
  await vite.listen();

  step = 'creating a synthetic account';
  let cookie = '';
  async function request(path, options = {}) {
    const response = await fetch(apiOrigin + '/api' + path, {
      ...options, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
    });
    const setCookie = response.headers.getSetCookie()[0];
    if (setCookie) cookie = setCookie.split(';')[0];
    if (!response.ok) throw new Error();
    return response.json();
  }
  const { csrfToken } = await request('/auth/csrf');
  const password = randomBytes(32).toString('base64url');
  await request('/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ fullName: 'Synthetic Reader', email: 'browser@example.test', password, confirmPassword: password }),
  });

  step = 'opening the isolated browser';
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext();
  // Long vault and bookshelf runs can otherwise drop the GSAP resource timing
  // entry used by the page-turn inspection below.
  await context.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  const [name, ...value] = cookie.split('=');
  await context.addCookies([{ name, value: value.join('='), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const bodies = [], urls = [], photoUploads = [];
  let unexpected = false;
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    urls.push(url.href);
    // The existing page links Google Fonts. Keep this test completely local.
    if (['https://fonts.googleapis.com', 'https://fonts.gstatic.com'].includes(url.origin)) {
      await route.abort();
      return;
    }
    if (url.origin !== origin && url.origin !== apiOrigin) {
      unexpected = true;
      await route.abort();
      return;
    }
    // Exhaust the bounded retries before allowing a manual retry to succeed.
    if (url.pathname === '/api/diaries' && route.request().method() === 'GET' && (++shelfReads, shelfUnavailable)) {
      await route.fulfill({ status: 503, contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'DATABASE_UNAVAILABLE' } }) });
      return;
    }
    const body = route.request().postData();
    if (body) bodies.push(body);
    if (route.request().method() === 'POST' && /\/entries\/[^/]+\/attachments$/.test(url.pathname)) {
      const bytes = route.request().postDataBuffer(); if (bytes) photoUploads.push(bytes);
    }
    await route.continue();
  });
  page = await context.newPage();
  page.on('response', (response) => {
    const url = new URL(response.url());
    if ((url.origin === apiOrigin || url.origin === origin) && url.pathname.startsWith('/api/')) {
      apiResults.push(response.status() + ' ' + url.pathname);
    }
  });
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && /\/entries\/[^/]+$/.test(new URL(request.url()).pathname)) {
      try { writeRevisions.push(request.postDataJSON().expectedRevision); } catch { /* Metadata only. */ }
    }
  });
  page.setDefaultTimeout(30000);
  const first = randomBytes(32).toString('base64url');
  const second = randomBytes(32).toString('base64url');
  const secrets = [first, second];
  await page.goto(origin + '/vault/setup');

  step = 'entering the diary passphrase';
  await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
  await page.getByLabel('Confirm diary passphrase', { exact: true }).fill(first);
  step = 'preparing the vault';
  await page.getByRole('button', { name: 'Prepare recovery key' }).click();
  const recovery = await page.locator('.recovery-key').textContent();
  if (!recovery) throw new Error();
  secrets.push(recovery);
  step = 'confirming the recovery key';
  await page.getByLabel('Re-enter your recovery key').fill(recovery);
  await page.getByLabel('I have saved the recovery key somewhere safe.').check();
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await page.waitForURL('**/bookshelf');
  await page.getByText('The database is temporarily unavailable. Please try again.').waitFor();
  if (shelfReads < 3 || await page.getByRole('button', { name: 'New diary' }).count()) throw new Error();
  shelfUnavailable = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'New diary' }).waitFor();
  if (shelfReads < 4) throw new Error('The shelf did not retry the transient failure.');
  if (await page.locator('.book-face').count()) throw new Error();

  if (!writingOnly) {
  step = 'refreshing and unlocking';
  await page.reload();
  await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(randomBytes(32).toString('base64url'));
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.getByRole('alert').waitFor();
  await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/bookshelf');

  step = 'checking cross-tab locking';
  const other = await context.newPage();
  await other.goto(origin + '/vault/unlock');
  await other.getByLabel('Diary passphrase', { exact: true }).fill(first);
  await other.getByRole('button', { name: 'Unlock diary' }).click();
  await other.waitForURL('**/bookshelf');
  await page.getByRole('button', { name: /lock diary/i }).waitFor();
  await other.getByRole('button', { name: /lock diary/i }).click();
  await page.waitForURL('**/vault/unlock');
  await other.close();
  await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/bookshelf');
  await page.getByRole('button', { name: /lock diary/i }).click();
  await page.waitForURL('**/vault/unlock');

  step = 'recovering with a new passphrase';
  await page.getByRole('link', { name: 'Recover with a recovery key' }).click();
  await page.getByLabel('Current recovery key', { exact: true }).fill(recovery);
  await page.getByLabel('New diary passphrase', { exact: true }).fill(second);
  await page.getByLabel('Confirm new passphrase', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Set new passphrase' }).click();
  await page.waitForURL('**/bookshelf');

  step = 'rotating the recovery key';
  await page.getByRole('link', { name: 'Rotate recovery key' }).click();
  await page.getByLabel('Current recovery key', { exact: true }).fill(recovery);
  await page.getByRole('button', { name: 'Prepare new recovery key' }).click();
  const rotated = await page.locator('.recovery-key').textContent();
  if (!rotated || rotated === recovery) throw new Error();
  secrets.push(rotated);
  await page.getByLabel('Re-enter your recovery key').fill(rotated);
  await page.getByLabel('I have saved the recovery key somewhere safe.').check();
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await page.waitForURL('**/bookshelf');
  }

  step = 'creating and customizing encrypted diaries';
  await page.setViewportSize({ width: 1536, height: 864 });
  const covers = ['Chestnut', 'Emerald', 'Burgundy', 'Midnight', 'Black', 'Ivory', 'Rose'];
  const titles = ['Everyday', 'Travels', 'Poetry', 'Midnight notes', 'Letters', 'माझी डायरी', 'मेरी कहानियाँ'];
  secrets.push(...titles);
  async function createDiary(index) {
    step = 'opening creation dialog ' + (index + 1);
    await page.getByRole('button', { name: 'New diary' }).click();
    step = 'entering diary name ' + (index + 1);
    await page.getByLabel('Diary name').fill(titles[index]);
    step = 'selecting cover ' + (index + 1);
    await page.getByRole('radio', { name: covers[index] }).check();
    step = 'saving diary ' + (index + 1);
    await page.getByRole('button', { name: 'Create diary' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  const resultsDir = fileURLToPath(new URL('../../test-results/', import.meta.url));
  await mkdir(resultsDir, { recursive: true });
  const renamed = writingOnly ? titles[0] : 'Synthetic renamed diary';
  let stored;
  if (writingOnly) {
    await createDiary(0);
  } else {
  for (let i = 0; i < 3; i++) await createDiary(i);
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resultsDir + '/bookshelf-desktop.png' });
  for (const [width, height] of [[1920,1080],[1536,864],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('.book-face').first().waitFor();
    const geometry = await page.evaluate(() => ({
      viewport: window.innerWidth, scroll: document.documentElement.scrollWidth,
      books: [...document.querySelectorAll('.book-face')].map((el) => {
        const r = el.getBoundingClientRect();
        return { base: r.bottom, bottom: r.bottom, left: r.left, right: r.right };
      }),
    }));
    if (geometry.scroll > geometry.viewport || !geometry.books.length ||
        geometry.books.some((r) => r.bottom > height + 1 || r.left < -1 || r.right > width + 1)) {
      throw new Error('Invalid shelf geometry at ' + width + 'x' + height + ': ' + JSON.stringify(geometry));
    }
  }
  await page.screenshot({ path: resultsDir + '/bookshelf-mobile.png' });
  step = 'checking mobile editor and shelf navigation';
  await page.getByRole('button', { name: 'New diary' }).click();
  await page.getByLabel('Diary name').fill('Mobile preview');
  await page.getByRole('radio', { name: 'Rose' }).check();
  const dialogFits = await page.getByRole('dialog').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
  });
  if (!dialogFits) throw new Error();
  await page.screenshot({ path: resultsDir + '/bookshelf-editor-mobile.png' });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  if (!await page.getByRole('button', { name: 'New diary' }).evaluate((el) => el === document.activeElement)) throw new Error();
  await page.locator('.shelf-row').focus();
  await page.keyboard.press('ArrowRight');
  if (await page.getByRole('button', { name: 'Next shelf' }).count()) {
    await page.getByText('2 / 2', { exact: true }).waitFor();
  }
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Open diary Everyday' }).waitFor();
  await page.setViewportSize({ width: 1536, height: 864 });
  await createDiary(3);
  for (let i = 4; i < 7; i++) await createDiary(i);
  while (!await page.getByRole('button', { name: 'Actions for Everyday' }).count()) {
    await page.getByRole('button', { name: 'Previous shelf' }).click();
  }
  await page.getByRole('button', { name: 'Actions for Everyday' }).click();
  await page.getByRole('button', { name: 'Rename diary' }).click();
  secrets.push(renamed);
  await page.getByLabel('Diary name').fill(renamed);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Actions for ' + renamed }).click();
  await page.getByRole('button', { name: 'Change cover' }).click();
  await page.getByRole('radio', { name: 'Emerald' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  const cover = await page.getByRole('button', { name: 'Open diary ' + renamed }).getAttribute('data-cover');
  if (cover !== 'emerald') throw new Error();
  stored = await Diary.find({ ownerId: (await mongoose.connection.db.collection('Humans').findOne({ email: 'browser@example.test' }))._id }).sort({ _id: 1 }).lean();
  const storedJson = JSON.stringify(stored);
  if (stored.length !== 7 || stored.some((d) => 'title' in d || 'cover' in d) ||
      [...titles, renamed].some((s) => storedJson.includes(s))) throw new Error();
  }
  await page.getByRole('button', { name: 'Open diary ' + renamed }).click();
  await page.waitForURL('**/diary/*');
  step = 'opening the writing surface';
  const diaryUrl = page.url();
  const diaryId = new URL(diaryUrl).pathname.split('/').pop();
  await page.getByLabel('Entry title').waitFor({ timeout: 30000 });
  if (await page.locator('.writing-stage--fallback').count() || await Entry.countDocuments() !== 0) throw new Error();
  await page.screenshot({ path: resultsDir + '/diary-open.png' });
  if (memoryOnly) {
    step = 'testing calendar, memories and private search';
    const { verifyMemories } = await import('./browser-memories.mjs');
    await verifyMemories({ page, context, Entry, diaryId, first, resultsDir, bodies, urls, secrets,
      setStep: (value) => { step = value; } });
  } else if (studioOnly) {
    step = 'checking the complete local stationery catalog';
    await page.setViewportSize({ width: 1536, height: 864 });
    await page.getByLabel('Entry title').fill('Synthetic stationery journal');
    await page.locator('.tiptap').click();
    await page.keyboard.insertText('A quiet afternoon in the garden.');
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.stationery-tile img')];
      return images.length === 48 && images.every((image) => image.complete && image.naturalWidth > 0);
    });
    const assetRequests = () => urls.filter((url) => /\/assets\/decorations\/.*\.png(?:\?|$)/.test(url)).length;
    const loadedRequests = assetRequests();
    if (loadedRequests < 48) throw new Error('Complete catalog was not requested');
    await page.screenshot({ path: resultsDir + '/studio-desktop.png' });
    await page.locator('.stationery-tile').first().focus();
    await page.keyboard.press('ArrowRight');
    if (!await page.locator('.stationery-tile').nth(1).evaluate((el) => el === document.activeElement)) throw new Error('Tray keyboard navigation failed');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Stationery' }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.getByLabel('Search stationery').fill('lavender');
    if (await page.locator('.stationery-tile').count() !== 2) throw new Error('Search failed');
    await page.getByLabel('Search stationery').fill('no such stationery');
    await page.getByText('No matching stationery.').waitFor();
    await page.getByLabel('Search stationery').fill('');
    await page.getByLabel('Stationery collection').selectOption('0');
    const collectionCount = await page.getByLabel('Stationery collection').locator('option').count() - 1;
    if (collectionCount !== 12) throw new Error('Collection navigation missing');
    for (let i = 0; i < collectionCount; i++) {
      if (i) await page.getByLabel('Stationery collection').selectOption(String(i));
      if (await page.locator('.stationery-tile').count() !== 4) throw new Error('Collection missing pieces');
      if (i === 5) {
        const paper = await page.locator('.writing-paper').boundingBox();
        await page.locator('.stationery-tile').first().dragTo(page.locator('.writing-paper'),
          { targetPosition: { x: paper.width * .8, y: paper.height * .78 } });
      } else {
        await page.locator('.stationery-tile').first().click();
        const leaf = await page.locator('.writing-leaf').nth(i % 2).boundingBox();
        const row = Math.floor(i / 2) % 3, side = Math.floor(i / 6) % 2;
        await page.mouse.click(leaf.x + leaf.width * (side ? .73 : .27), leaf.y + leaf.height * (.45 + row * .17));
      }
      await page.waitForFunction((n) => document.querySelectorAll('.decoration-item').length === n, i + 1);
      if (i === 3) {
        await page.getByRole('button', { name: 'Type', exact: true }).click();
        await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
        await page.screenshot({ path: resultsDir + '/studio-spread.png' });
      }
      if (i < collectionCount - 1) await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    }
    if (assetRequests() !== loadedRequests) throw new Error('Selection caused additional asset requests');
    step = 'checking sticker transforms and mixed layers';
    const sticker = page.locator('.decoration-item').last();
    const initialX = await sticker.getAttribute('data-item-x');
    await sticker.focus(); await page.keyboard.press('Shift+ArrowRight');
    if (await sticker.getAttribute('data-item-x') === initialX) throw new Error('Keyboard move failed');
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await page.getByRole('button', { name: 'Flip vertically' }).click();
    await page.getByLabel('Sticker opacity').fill('65');
    await page.getByRole('button', { name: 'Lock', exact: true }).click();
    if (await sticker.locator('[data-handle]').count()) throw new Error('Locked sticker remains transformable');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.decoration-item').length === 13);
    await page.getByRole('button', { name: 'Undo scrapbook change' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.decoration-item').length === 12);
    await page.getByRole('button', { name: 'Redo scrapbook change' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.decoration-item').length === 13);
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: 'Photos', exact: true }).click();
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 120; c.height = 100;
      const x = c.getContext('2d'); x.fillStyle = '#a2b28c'; x.fillRect(0, 0, 120, 100);
      x.fillStyle = '#e1af7c'; x.fillRect(25, 20, 70, 50);
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('input[type=file]').first().setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.locator('.photo-art').waitFor();
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.getByLabel('Search stationery').fill('daisy');
    await page.locator('.stationery-tile').click();
    const right = await page.locator('.writing-leaf').last().boundingBox();
    await page.mouse.click(right.x + right.width * .52, right.y + right.height * .48);
    await page.waitForFunction(() => document.querySelectorAll('.decoration-item').length === 13);
    const stickerOnRight = page.locator('.decoration-item').last();
    await stickerOnRight.click();
    const resize = stickerOnRight.locator('[data-handle=resize]').last();
    let handleBox = await resize.boundingBox(), widthBefore = Number(await stickerOnRight.getAttribute('data-item-width'));
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2); await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 10, handleBox.y + handleBox.height / 2 + 10, { steps: 5 }); await page.mouse.up();
    if (Number(await stickerOnRight.getAttribute('data-item-width')) <= widthBefore) throw new Error('Sticker resize failed');
    handleBox = await stickerOnRight.locator('[data-handle=rotate]').boundingBox();
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2); await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 24, handleBox.y + handleBox.height / 2, { steps: 5 }); await page.mouse.up();
    if (Math.abs(Number(await stickerOnRight.getAttribute('data-item-rotation'))) < 1) throw new Error('Sticker rotation failed');
    await page.getByRole('button', { name: 'Backward', exact: true }).click();
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    const leaf = await page.locator('.writing-leaf').first().boundingBox();
    await page.mouse.move(leaf.x + leaf.width * .2, leaf.y + leaf.height * .75);
    await page.mouse.down(); await page.mouse.move(leaf.x + leaf.width * .45, leaf.y + leaf.height * .78, { steps: 10 }); await page.mouse.up();
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Type', exact: true }).click();
    const stored = await Entry.findOne({ diaryId }).lean();
    if (!stored || JSON.stringify(stored).includes('pressed-flowers/') || bodies.some((b) => b.includes('Synthetic stationery journal'))) {
      throw new Error('Stationery was not saved privately');
    }
    step = 'resolving a synthetic stationery conflict';
    await Entry.updateOne({ _id: stored._id }, { $inc: { revision: 1 } });
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.getByRole('button', { name: 'Close stationery drawer' }).click();
    await page.locator('.decoration-item').last().click();
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await page.keyboard.press('Control+s');
    await page.getByText('A newer version exists. Your writing is kept locally.').waitFor();
    await page.getByRole('button', { name: 'Keep my version' }).click();
    await page.getByText('Saved', { exact: true }).waitFor();
    step = 'checking turns and mobile stationery';
    await page.evaluate(() => {
      window.__stickerSnapshots = 0;
      const original = CanvasRenderingContext2D.prototype.drawImage;
      window.__restoreStickerDraw = () => { CanvasRenderingContext2D.prototype.drawImage = original; };
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
        if (source instanceof HTMLImageElement && source.classList.contains('decoration-art')) window.__stickerSnapshots++;
        return original.call(this, source, ...args);
      };
    });
    await page.evaluate(async () => {
      const source = performance.getEntriesByType('resource').find((entry) => /\/deps\/gsap\.js(?:\?|$)/.test(entry.name))?.name;
      if (!source) throw new Error('GSAP module unavailable');
      const { gsap } = await import(source), original = gsap.to;
      gsap.to = function (...args) {
        const tween = original.apply(gsap, args);
        if (args[1]?.duration === 1.05) {
          tween.pause().progress(.52); window.__studioTurn = { tween, gsap, original };
        }
        return tween;
      };
    });
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    await page.getByRole('button', { name: 'Next pages' }).click();
    await page.waitForFunction(() => !!window.__studioTurn);
    await page.evaluate(() => { window.__studioTurn.tween.progress(.40); });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: resultsDir + '/studio-page-turn.png' });
    await page.evaluate(() => {
      const { tween, gsap, original } = window.__studioTurn;
      gsap.to = original; tween.play(); delete window.__studioTurn;
    });
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    if (!await page.evaluate(() => { window.__restoreStickerDraw(); return window.__stickerSnapshots; })) throw new Error('Stickers missing from turns');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.getByRole('button', { name: 'Next pages' }).click();
    if (await page.locator('.writing-turn:not(.writing-turn--idle)').count()) throw new Error('Reduced motion still animated');
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const originalPosition = await page.locator('.decoration-item').first().evaluate((el) =>
      [Number(el.dataset.itemX), Number(el.dataset.itemY)]);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const resizedPosition = await page.locator('.decoration-item').first().evaluate((el) =>
      [Number(el.dataset.itemX), Number(el.dataset.itemY)]);
    if (originalPosition.some((v, i) => Math.abs(v - resizedPosition[i]) > 1) ||
      !await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) throw new Error('Responsive anchor moved');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.getByRole('dialog', { name: 'Stationery' }).waitFor();
    await page.screenshot({ path: resultsDir + '/studio-mobile.png' });
    const mobileFits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('.stationery-drawer').getBoundingClientRect().bottom <= innerHeight + 1);
    if (!mobileFits) throw new Error('Mobile sheet overflow');
    await page.getByLabel('Stationery collection').selectOption('11');
    await page.locator('.stationery-tile').first().click();
    await page.getByRole('button', { name: 'Place at center' }).click();
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    step = 'recovering encrypted stickers after locking offline';
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await page.keyboard.press('Control+s'); await page.getByText('Offline', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lock diary' }).click(); await page.waitForURL('**/vault/unlock');
    if (await page.locator('.decoration-item').count()) throw new Error('Sticker remained after lock');
    await context.setOffline(false);
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/diary/*');
    await page.getByLabel('Entry title').waitFor();
    if (await page.getByLabel('Recover local draft').count()) await page.getByLabel('Recover local draft').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Stationery', exact: true }).click();
    await page.getByRole('button', { name: 'Close stationery drawer' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.decoration-item').length > 0);
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    if (unexpected) throw new Error('Unexpected external request');
    console.info('Isolated stationery catalog, transforms, turns, mobile and encrypted recovery passed.');
  } else if (photosOnly) {
    step = 'adding synthetic encrypted photographs';
    await page.getByLabel('Entry title').fill('Synthetic scrapbook');
    await page.locator('.tiptap').click();
    await page.keyboard.insertText('A garden memory. A photograph from a quiet afternoon.');
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Photos', exact: true }).click();
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 1200; c.height = 800;
      const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 800);
      g.addColorStop(0, '#edb997'); g.addColorStop(1, '#4d654b'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
      x.fillStyle = '#f8d184'; x.beginPath(); x.arc(850, 230, 90, 0, 2 * Math.PI); x.fill();
      x.fillStyle = '#52694c'; x.beginPath(); x.moveTo(0, 630); x.lineTo(340, 330); x.lineTo(700, 650);
      x.lineTo(1000, 420); x.lineTo(1200, 600); x.lineTo(1200, 800); x.lineTo(0, 800); x.fill();
      return c.toDataURL('image/png').split(',')[1];
    });
    const image = { name: 'synthetic-garden.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
    let failedUpload = false, allowUpload = false;
    await context.route('**/api/diaries/*/entries/*/attachments', async (route) => {
      if (route.request().method() === 'POST' && !allowUpload) {
        failedUpload = true;
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'DATABASE_UNAVAILABLE' } }) });
      } else await route.fallback();
    });
    await page.locator('input[type=file]').first().setInputFiles(image);
    await page.locator('.photo-art').first().waitFor();
    await page.getByLabel('Caption', { exact: true }).fill('माझी आठवण 🌼');
    await page.getByLabel('Frame', { exact: true }).selectOption('cream');
    await page.getByLabel('Filter', { exact: true }).selectOption('vintage');
    for (const frame of ['original', 'white', 'torn', 'rounded', 'gold', 'cream']) {
      await page.getByLabel('Frame', { exact: true }).selectOption(frame);
    }
    for (const filter of ['original', 'warm', 'sepia', 'mono', 'faded', 'vintage']) {
      await page.getByLabel('Filter', { exact: true }).selectOption(filter);
    }
    await page.getByText('Adjust photo', { exact: true }).click();
    await page.getByLabel(/Crop left/).fill('10');
    await page.getByLabel(/Brightness/).fill('110');
    await page.keyboard.press('Control+s');
    await page.getByText('Save failed', { exact: false }).waitFor();
    if (!failedUpload) throw new Error('Interrupted upload was not exercised');
    allowUpload = true;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('Saved', { exact: true }).waitFor();
    const { Attachment } = await import('../src/models/attachment.model.ts');
    const storedPhoto = await Attachment.findOne({ diaryId }).lean();
    if (!storedPhoto || !storedPhoto.linked || Buffer.from(storedPhoto.encryptedData).subarray(0, 8).equals(image.buffer.subarray(0, 8)) ||
      Buffer.from(storedPhoto.encryptedThumbnail).subarray(0, 4).equals(Buffer.from('RIFF')) || storedPhoto.iv === storedPhoto.thumbnailIv ||
      !photoUploads.length || photoUploads.some((b) => b.includes(Buffer.from('RIFF')) || b.includes(image.buffer.subarray(0, 8)) ||
        b.includes(Buffer.from('माझी आठवण'))) ||
      JSON.stringify(storedPhoto).includes('synthetic-garden') || bodies.some((b) => b.includes('synthetic-garden.png'))) throw new Error('Encrypted photo storage failed');
    step = 'moving and transforming photographs';
    const item = page.locator('.photo-item').first();
    const before = await item.getAttribute('data-photo-x');
    let box = await item.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 18, box.y + box.height / 2 + 12, { steps: 8 }); await page.mouse.up();
    if (await item.getAttribute('data-photo-x') === before) throw new Error('Photo drag failed');
    await page.getByRole('button', { name: 'Lock', exact: true }).click();
    if (await item.locator('[data-handle]').count()) throw new Error('Locked photo has transform handles');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    const widthBefore = Number(await item.getAttribute('data-photo-width'));
    const handle = item.locator('[data-handle=resize]').last(); box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 12, { steps: 5 }); await page.mouse.up();
    if (Number(await item.getAttribute('data-photo-width')) <= widthBefore) throw new Error('Photo resize failed');
    const rotate = item.locator('[data-handle=rotate]'); box = await rotate.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 6, { steps: 5 }); await page.mouse.up();
    if (Math.abs(Number(await item.getAttribute('data-photo-rotation'))) < 1) throw new Error('Photo rotation failed');
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    if (await page.locator('.photo-item').count() !== 2) throw new Error('Duplicate missing');
    await page.getByRole('button', { name: 'Undo photograph change' }).click();
    if (await page.locator('.photo-item').count() !== 1) throw new Error('Undo failed');
    await page.getByRole('button', { name: 'Redo photograph change' }).click();
    if (await page.locator('.photo-item').count() !== 2) throw new Error('Redo failed');
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: 'Type', exact: true }).click();
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    await page.locator('.photo-art').first().waitFor();
    await page.screenshot({ path: resultsDir + '/scrapbook-desktop.png' });
    step = 'checking photo page turns and responsive layout';
    await page.getByRole('button', { name: 'Photos', exact: true }).click();
    await page.getByRole('button', { name: 'Next pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Type', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.photo-art').first().waitFor();
    await page.screenshot({ path: resultsDir + '/scrapbook-mobile.png' });
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    if (!fits) throw new Error('Mobile horizontal overflow');
    await page.evaluate(() => {
      window.__photoSnapshots = 0;
      const original = CanvasRenderingContext2D.prototype.drawImage;
      window.__restorePhotoDrawImage = () => { CanvasRenderingContext2D.prototype.drawImage = original; };
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
        if (source instanceof HTMLCanvasElement && source.classList.contains('photo-art')) window.__photoSnapshots++;
        return original.call(this, source, ...args);
      };
    });
    await page.getByRole('button', { name: 'Photos', exact: true }).click();
    await page.evaluate(async () => {
      const source = performance.getEntriesByType('resource').find((entry) => /\/deps\/gsap\.js(?:\?|$)/.test(entry.name))?.name;
      if (!source) throw new Error('GSAP module unavailable');
      const { gsap } = await import(source), original = gsap.to;
      gsap.to = function (...args) {
        const tween = original.apply(gsap, args);
        if (args[1]?.duration === 1.05) {
          tween.pause().progress(.32); window.__photoTurn = { tween, gsap, original };
        }
        return tween;
      };
    });
    await page.getByRole('button', { name: 'Next pages' }).click();
    await page.waitForFunction(() => !!window.__photoTurn);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: resultsDir + '/scrapbook-page-turn.png' });
    await page.evaluate(() => {
      const { tween, gsap, original } = window.__photoTurn;
      gsap.to = original; tween.play(); delete window.__photoTurn;
    });
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    if (!await page.evaluate(() => { window.__restorePhotoDrawImage(); return window.__photoSnapshots; })) throw new Error('Photo missing from turn snapshot');
    step = 'checking touch photo transformations';
    await page.locator('.photo-item').first().click();
    const photo = page.locator('.photo-item').first(), touchBox = await photo.boundingBox();
    const cdp = await context.newCDPSession(page);
    const cx = touchBox.x + touchBox.width / 2, cy = touchBox.y + touchBox.height / 2;
    const rotationBefore = Number(await photo.getAttribute('data-photo-rotation'));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { x: cx - 25, y: cy, id: 1 }, { x: cx + 25, y: cy, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
      { x: cx - 28, y: cy - 8, id: 1 }, { x: cx + 28, y: cy + 8, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    if (Math.abs(Number(await photo.getAttribute('data-photo-rotation')) - rotationBefore) < 1) throw new Error('Touch rotation failed');
    step = 'recovering an offline photo and caption';
    // Block uploads before inserting additional images, then take the browser offline.
    await context.route('**/api/diaries/*/entries/*/attachments', async (route) => {
      if (route.request().method() === 'POST') await route.fulfill({ status: 503, contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'DATABASE_UNAVAILABLE' } }) });
      else await route.fallback();
    });
    await page.locator('input[type=file]').first().setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
    await page.getByText('Choose a JPEG, PNG or WebP image.', { exact: true }).waitFor();
    await page.locator('.writing-stage').evaluate((stage, encoded) => {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const data = new DataTransfer(); data.items.add(new File([bytes], 'clipboard.png', { type: 'image/png' }));
      stage.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, png);
    await page.waitForFunction(() => document.querySelectorAll('.photo-item').length === 2);
    await page.locator('.writing-stage').evaluate((stage, encoded) => {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)), data = new DataTransfer();
      data.items.add(new File([bytes], 'drop.png', { type: 'image/png' }));
      const r = stage.getBoundingClientRect();
      stage.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    }, png);
    await page.waitForFunction(() => document.querySelectorAll('.photo-item').length === 3);
    await context.setOffline(true);
    await page.getByLabel('Caption', { exact: true }).fill('Offline memory 🌼');
    await page.keyboard.press('Control+s'); await page.getByText('Offline', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lock diary' }).click(); await page.waitForURL('**/vault/unlock');
    if (await page.locator('.photo-art').count()) throw new Error('Photo remained after lock');
    await context.setOffline(false);
    await context.unroute('**/api/diaries/*/entries/*/attachments');
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/diary/*');
    await page.getByLabel('Entry title').waitFor();
    if (await page.getByLabel('Recover local draft').count()) await page.getByLabel('Recover local draft').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Photos', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.photo-item').length === 3);
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    if (await Attachment.countDocuments({ diaryId, linked: true }) !== 3) throw new Error('Offline uploads were not restored');
    if (unexpected) throw new Error('Unexpected external request');
    console.info('Isolated scrapbook browser checks passed.');
  } else {
  if (drawingOnly) {
    step = 'drawing on the isolated writing surface';
    await page.getByLabel('Entry title').fill('Garden notes');
    await page.locator('.tiptap').click();
    await page.keyboard.insertText('A small garden journal. Today the light fell across the roses.');
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    const layer = (n) => page.locator('[data-drawing-page="' + n + '"]');
    const alpha = (n) => layer(n).locator('.drawing-committed').evaluate((canvas) => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let total = 0; for (let i = 3; i < data.length; i += 4) total += data[i]; return total;
    });
    const regionAlpha = (n, top, bottom) => layer(n).locator('.drawing-committed').evaluate((canvas, region) => {
      const y = Math.floor(canvas.height * region[0]), h = Math.max(1, Math.floor(canvas.height * (region[1] - region[0])));
      const data = canvas.getContext('2d').getImageData(0, y, canvas.width, h).data;
      let total = 0; for (let i = 3; i < data.length; i += 4) total += data[i]; return total;
    }, [top, bottom]);
    async function coords(n, x, y) {
      const r = await layer(n).boundingBox(); if (!r) throw new Error('Missing paper');
      return { x: r.x + x * r.width, y: r.y + y * r.height };
    }
    async function mouseLine(n, x1, y1, x2, y2, wave = 0) {
      const a = await coords(n, x1, y1); await page.mouse.move(a.x, a.y); await page.mouse.down();
      for (let i = 1; i <= 24; i++) {
        const t = i / 24, p = await coords(n, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(t * Math.PI * 4) * wave);
        await page.mouse.move(p.x, p.y);
      }
      await page.mouse.up();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    async function drawPath(n, points) {
      const b = await layer(n).boundingBox();
      const at = ([x, y]) => ({ x: b.x + x * b.width, y: b.y + y * b.height });
      const first = at(points[0]); await page.mouse.move(first.x, first.y); await page.mouse.down();
      for (const point of points.slice(1)) { const p = at(point); await page.mouse.move(p.x, p.y); }
      await page.mouse.up();
    }
    function curve(a, b, c, d) {
      return Array.from({ length: 19 }, (_, i) => {
        const t = i / 18, u = 1 - t;
        return [0, 1].map((k) => u ** 3 * a[k] + 3 * u ** 2 * t * b[k] + 3 * u * t ** 2 * c[k] + t ** 3 * d[k]);
      });
    }
    async function inkColour(name) {
      await page.getByRole('button', { name: 'Brush settings' }).click();
      await page.getByRole('button', { name }).click();
      await page.getByRole('button', { name: 'Brush settings' }).click();
    }
    async function wordRect(word) {
      return page.locator('.tiptap').evaluate((root, value) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let node;
        while ((node = walker.nextNode())) {
          const index = node.textContent.indexOf(value); if (index < 0) continue;
          const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + value.length);
          const r = range.getBoundingClientRect(); return { left: r.left, right: r.right, y: (r.top + r.bottom) / 2 };
        }
        throw new Error('Word not found');
      }, word);
    }
    async function markerAtWord(word) {
      const r = await wordRect(word);
      return layer(0).locator('.drawing-committed').evaluate((canvas, point) => {
        const b = canvas.getBoundingClientRect(), x = Math.round((point.x - b.left) * canvas.width / b.width);
        const y = Math.round((point.y - b.top) * canvas.height / b.height);
        const [red, green, blue, alpha] = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
        return red > 200 && green > 160 && blue < 160 && alpha > 40;
      }, { x: (r.left + r.right) / 2, y: r.y });
    }
    await mouseLine(0, .18, .37, .8, .37, .018);
    const firstInk = await alpha(0); if (!firstInk) throw new Error('Mouse stroke missing');
    await page.keyboard.press('Control+z');
    if (await alpha(0)) throw new Error('Drawing undo failed');
    await page.keyboard.press('Control+Shift+z');
    if (!(await alpha(0))) throw new Error('Drawing redo failed');
    const cdp = await context.newCDPSession(page);
    await page.evaluate(() => {
      window.__drawingPointers = [];
      document.addEventListener('pointermove', (event) => {
        if (event.buttons) window.__drawingPointers.push({ type: event.pointerType, pressure: event.pressure });
      }, true);
    });
    async function penLine(n, y) {
      for (let i = 0; i <= 12; i++) {
        const p = await coords(n, .2 + i * .045, y + Math.sin(i * .5) * .012);
        await cdp.send('Input.dispatchMouseEvent', { type: i === 0 ? 'mousePressed' : 'mouseMoved',
          x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen', force: .15 + i * .065, tiltX: 15 });
      }
      const p = await coords(n, .74, y);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, pointerType: 'pen' });
    }
    step = 'checking simulated stylus and stationery tools';
    await page.getByRole('button', { name: 'Fountain pen' }).click(); await penLine(0, .45);
    await page.getByRole('button', { name: 'Ballpoint pen' }).click(); await mouseLine(0, .2, .49, .8, .49);
    if (!await page.evaluate(() => window.__drawingPointers.some((p) => p.type === 'pen' && p.pressure > .7))) {
      throw new Error('Simulated pen pressure was not received');
    }
    await page.getByRole('button', { name: 'Pencil', exact: true }).click(); await mouseLine(0, .2, .53, .8, .53, .025);
    await page.getByRole('button', { name: 'Highlighter' }).click();
    const word = await wordRect('garden'); await page.mouse.move(word.left + 1, word.y); await page.mouse.down();
    await page.mouse.move(word.right - 1, word.y, { steps: 12 }); await page.mouse.up();
    if (!await markerAtWord('garden')) throw new Error('Text highlight missing');
    await mouseLine(0, .15, .62, .4, .62);
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.getByRole('button', { name: 'Soft pink' }).click();
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.getByRole('button', { name: 'Eraser' }).click();
    const markedWord = await wordRect('garden'), middle = (markedWord.left + markedWord.right) / 2;
    await page.mouse.move(middle, markedWord.y - 12); await page.mouse.down();
    await page.mouse.move(middle, markedWord.y + 12, { steps: 8 }); await page.mouse.up();
    if (await markerAtWord('garden')) throw new Error('Partial highlight erasing failed');
    await page.getByRole('button', { name: 'Undo drawing' }).click();
    if (!await markerAtWord('garden')) throw new Error('Highlight eraser undo failed');
    const beforeErase = await alpha(0); await mouseLine(0, .5, .34, .5, .4);
    if (!(await alpha(0)) || await alpha(0) >= beforeErase) throw new Error('Partial eraser failed');
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.getByLabel('Eraser type').selectOption('stroke');
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await mouseLine(0, .5, .43, .5, .47);
    await page.getByRole('button', { name: 'Undo drawing' }).click();
    await page.getByRole('button', { name: 'Clear drawings' }).click();
    await page.getByRole('dialog', { name: 'Clear drawings' }).getByRole('button', { name: 'Clear', exact: true }).click();
    if (await alpha(0)) throw new Error('Clear failed');
    await page.getByRole('button', { name: 'Undo drawing' }).click();
    if (!(await alpha(0))) throw new Error('Clear undo failed');
    await page.getByRole('button', { name: 'Fountain pen' }).click();
    await mouseLine(1, .2, .4, .8, .4, .02);
    // A small botanical sketch makes the captured preview useful for visual review.
    await inkColour('Forest Green');
    await drawPath(1, curve([.52,.84],[.46,.73],[.56,.65],[.51,.57]));
    for (const [a,b,c,d] of [
      [[.50,.73],[.34,.72],[.30,.65],[.30,.64]], [[.30,.64],[.40,.64],[.48,.66],[.50,.73]],
      [[.51,.76],[.56,.68],[.65,.67],[.71,.67]], [[.71,.67],[.65,.75],[.58,.77],[.51,.76]],
    ]) await drawPath(1, curve(a,b,c,d));
    await inkColour('Burgundy');
    for (let petal = 0; petal < 6; petal++) {
      const angle = petal * Math.PI / 3, center = [.51,.56];
      const around = (a, radius) => [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius * .72];
      await drawPath(1, curve(around(angle - .5, .025), around(angle - .65, .19),
        around(angle + .65, .19), around(angle + .5, .025)));
    }
    await page.evaluate(() => {
      window.__drawingSnapshots = 0;
      const original = CanvasRenderingContext2D.prototype.drawImage;
      window.__restoreDrawingDrawImage = () => { CanvasRenderingContext2D.prototype.drawImage = original; };
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
        if (source instanceof HTMLCanvasElement && source.classList.contains('drawing-committed')) window.__drawingSnapshots++;
        return original.call(this, source, ...args);
      };
    });
    await page.getByRole('button', { name: 'Next pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    if (await page.evaluate(() => { window.__restoreDrawingDrawImage(); return window.__drawingSnapshots; }) < 2) {
      throw new Error('Drawings were missing from turning-sheet snapshots');
    }
    if (!(await alpha(0)) || !(await alpha(1))) throw new Error('Drawing lost during turn');
    await page.getByRole('button', { name: 'Type', exact: true }).click();
    await page.locator('.tiptap').press('Control+Home'); await page.keyboard.insertText('An earlier paragraph of text. ');
    if (!await markerAtWord('garden')) throw new Error('Text highlight did not follow reflow');
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    if (!(await alpha(0))) throw new Error('Drawing lost after text edit');
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    const encrypted = await Entry.findOne({ diaryId }).lean();
    if (!encrypted || /"(?:drawings|points|anchor|fountain)"/.test(JSON.stringify(encrypted)) ||
      bodies.some((b) => /"(?:drawings|points|anchor)"/.test(b))) throw new Error('Plaintext drawing escaped encryption');
    await page.screenshot({ path: resultsDir + '/drawing-desktop.png' });
    step = 'checking touch drawing and mobile paper alignment';
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (!(await alpha(0))) throw new Error('Drawing missing after resize');
    const beforeTouch = await alpha(0), touch = await coords(0, .22, .62);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touch.x, y: touch.y, id: 1, force: .6 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove',
      touchPoints: [{ x: touch.x + i * 5, y: touch.y + Math.sin(i) * 3, id: 1, force: .6 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (await alpha(0) <= beforeTouch || !await page.evaluate(() => window.__drawingPointers.some((p) => p.type === 'touch'))) {
      throw new Error('Simulated touch drawing failed');
    }
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.getByLabel('Stylus only').check();
    await page.getByRole('button', { name: 'Brush settings' }).click();
    const stylusOnlyInk = await alpha(0), ignored = await coords(0, .3, .76);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...ignored, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ignored.x + 20, y: ignored.y, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    if (await alpha(0) !== stylusOnlyInk) throw new Error('Stylus-only mode accepted touch');
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.getByLabel('Stylus only').uncheck();
    await page.getByRole('button', { name: 'Brush settings' }).click();
    await page.screenshot({ path: resultsDir + '/drawing-mobile.png' });
    await page.getByRole('button', { name: 'Next pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    if (!(await alpha(1))) throw new Error('Second mobile page lost its drawing');
    await page.screenshot({ path: resultsDir + '/drawing-mobile-flower.png' });
    await page.getByRole('button', { name: 'Previous pages' }).click();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    step = 'recovering an encrypted offline drawing';
    await context.setOffline(true); await mouseLine(0, .2, .7, .75, .7, .01);
    if (!(await regionAlpha(0, .67, .75))) throw new Error('Offline stroke missing');
    await page.keyboard.press('Control+s'); await page.getByText('Offline', { exact: true }).waitFor();
    const local = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('dear-diary-encrypted-drafts', 1);
        r.onsuccess = () => resolve(r.result); r.onerror = reject; });
      try { return await new Promise((resolve, reject) => { const r = db.transaction('drafts').objectStore('drafts').getAll();
        r.onsuccess = () => resolve(r.result); r.onerror = reject; }); } finally { db.close(); }
    });
    if (!local.length || /"(?:drawings|points|anchor)"/.test(JSON.stringify(local))) throw new Error('Unencrypted or missing draft');
    await page.getByRole('button', { name: 'Lock diary' }).click(); await page.waitForURL('**/vault/unlock');
    if (await page.locator('.drawing-committed').count()) throw new Error('Drawing remained mounted after lock');
    await context.setOffline(false);
    // Hold the initial entry list so recovery cannot be selected before it has loaded.
    let releaseList;
    const listGate = new Promise((resolve) => { releaseList = resolve; });
    const listPattern = '**/api/diaries/*/entries*';
    const delayList = async (route) => {
      const request = route.request();
      if (request.method() === 'GET' && /^\/api\/diaries\/[^/]+\/entries$/.test(new URL(request.url()).pathname)) await listGate;
      await route.fallback();
    };
    await context.route(listPattern, delayList);
    const listRequest = page.waitForRequest((request) => request.method() === 'GET' &&
      /^\/api\/diaries\/[^/]+\/entries$/.test(new URL(request.url()).pathname));
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/diary/*');
    try {
      await listRequest;
      await page.getByText('Opening your writing pages…').waitFor();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.getByLabel('Recover local draft').count(), 0, 'Recovery must wait for the entry list.');
    } finally { releaseList(); }
    await page.getByLabel('Recover local draft').selectOption({ index: 1 });
    await context.unroute(listPattern, delayList);
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    await page.waitForFunction(() => {
      const c = document.querySelector('[data-drawing-page="0"] .drawing-committed');
      if (!c) return false;
      const y = Math.floor(c.height * .67), h = Math.floor(c.height * .08);
      return c.getContext('2d').getImageData(0, y, c.width, h).data.some((v, i) => i % 4 === 3 && v > 0);
    }, undefined, { timeout: 30000 });
    await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
    step = 'checking session expiry during a drawing save';
    await context.route('**/api/diaries/*/entries/*', async (route) => {
      if (route.request().method() !== 'PATCH') { await route.fallback(); return; }
      await route.fulfill({ status: 401, contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }) });
    });
    await mouseLine(0, .25, .82, .7, .82, .01); await page.keyboard.press('Control+s');
    await page.waitForURL('**/login');
    if (await page.locator('.drawing-committed').count()) throw new Error('Drawing remained mounted after session expiry');
    await cdp.detach();
    console.info('Isolated drawing browser checks passed. Stylus and touch input were simulated through Chromium.');
  }
  if (!drawingOnly) {
  step = 'writing and formatting multiple pages';
  const title = 'Synthetic private entry title';
  const text = 'माझी आठवण मेरी कहानी 🌼 Private journal passage. ';
  const extra = 'Synthetic offline addition';
  secrets.push(title, text, extra);
  await page.getByLabel('Entry title').fill(title);
  step = 'pasting long multilingual writing';
  await page.locator('.tiptap').click();
  await page.locator('.tiptap').evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value.repeat(55) + '\n' + value.repeat(55));
    clipboardData.setData('text/html', '<img src="https://example.invalid/unsafe">');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
  step = 'measuring automatic page continuation';
  await page.waitForFunction(() => !document.querySelector('[aria-label="Previous pages"]')?.hasAttribute('disabled'), { timeout: 30000 });
  // Seek the actual GSAP sheet tween in the test browser to inspect a stable mid-turn frame.
  await page.evaluate(async () => {
    const source = performance.getEntriesByType('resource').find((entry) => /\/deps\/gsap\.js(?:\?|$)/.test(entry.name))?.name;
    if (!source) throw new Error('GSAP module unavailable');
    const { gsap } = await import(source);
    const original = gsap.to;
    gsap.to = function (...args) {
      const tween = original.apply(gsap, args);
      if (args[1]?.duration === 1.05) {
        tween.pause().progress(0.5);
        window.__diaryTestTurn = { tween, gsap, original };
      }
      return tween;
    };
  });
  await page.getByRole('button', { name: 'Previous pages' }).click();
  await page.locator('.writing-turn').waitFor({ state: 'visible' });
  await page.locator('.writing-turn canvas').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !!window.__diaryTestTurn);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: resultsDir + '/writing-page-turn.png' });
  await page.evaluate(() => {
    const { tween, gsap, original } = window.__diaryTestTurn;
    gsap.to = original; tween.play(); delete window.__diaryTestTurn;
  });
  await page.locator('.writing-turn').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Next pages' }).click();
  step = 'editing previous pages and undoing';
  await page.locator('.tiptap').press('Control+Home');
  await page.keyboard.insertText('Opening ');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await page.locator('.tiptap').press('Control+a');
  step = 'selecting handwriting font';
  await page.getByLabel('Handwriting font').selectOption('Kalam');
  step = 'selecting font size';
  await page.getByLabel('Font size').selectOption('26');
  step = 'selecting ink colour';
  await page.getByLabel('Ink colour', { exact: true }).selectOption('#832D3B');
  step = 'applying bold';
  await page.getByRole('button', { name: 'Bold (Ctrl+B)' }).click();
  step = 'selecting paper style';
  await page.getByLabel('Paper style').selectOption('dotted');
  await page.keyboard.press('Control+s');
  step = 'checking encrypted save';
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 30000 });
  if (await Entry.countDocuments({ diaryId }) !== 1) throw new Error();
  const storedEntry = await Entry.findOne({ diaryId }).lean();
  if (JSON.stringify(storedEntry).includes(title) || JSON.stringify(storedEntry).includes(text)) throw new Error();
  await page.locator('.tiptap').press('Control+Home');
  await page.screenshot({ path: resultsDir + '/writing-desktop.png' });

  step = 'recovering an offline save';
  await context.setOffline(true);
  await page.locator('.tiptap').press('Control+End');
  await page.keyboard.insertText(extra);
  await page.keyboard.press('Control+s');
  await page.getByText('Offline', { exact: true }).waitFor({ timeout: 30000 });
  const localDrafts = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('dear-diary-encrypted-drafts', 1);
      r.onsuccess = () => resolve(r.result); r.onerror = reject; });
    try { return await new Promise((resolve, reject) => { const r = db.transaction('drafts').objectStore('drafts').getAll();
      r.onsuccess = () => resolve(r.result); r.onerror = reject; }); } finally { db.close(); }
  });
  if (!localDrafts.length || JSON.stringify(localDrafts).includes(extra)) throw new Error();
  await context.setOffline(false);
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 30000 });

  step = 'resolving an entry revision conflict';
  await Entry.updateOne({ _id: storedEntry._id }, { $inc: { revision: 1 } });
  await page.locator('.tiptap').press('Control+End');
  await page.keyboard.insertText(' Conflict edit');
  await page.keyboard.press('Control+s');
  await page.getByText('Version conflict', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Keep my version' }).click();
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 30000 });
  step = 'opening a new blank entry';
  await page.getByRole('button', { name: 'New entry' }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Entry title"]')?.value === '');
  if (await Entry.countDocuments({ diaryId }) !== 1) throw new Error();
  step = 'restoring a previous entry';
  await page.getByLabel('Previous entries by date').selectOption(String(storedEntry.entryId));
  await page.waitForFunction((value) => document.querySelector('[aria-label="Entry title"]')?.value === value, title);
  step = 'checking mobile writing';
  for (const [width, height] of [[1920,1080],[1536,864],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const fits = await page.evaluate(() => {
      const r = document.querySelector('.writing-paper')?.getBoundingClientRect();
      return !!r && r.left >= -1 && r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
    });
    if (!fits) throw new Error('Writing paper overflow at ' + width + 'x' + height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Writing tools' }).click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: resultsDir + '/writing-mobile.png' });
  step = 'checking the mobile keyboard viewport';
  await page.locator('.tiptap').focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 450 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => Math.abs(document.querySelector('.writing-desk').getBoundingClientRect().height - 450) < 2);
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    delete viewport.height;
    viewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => Math.abs(document.querySelector('.writing-desk').getBoundingClientRect().height - window.visualViewport.height) < 2);
  await page.setViewportSize({ width: 1536, height: 864 });
  await page.getByRole('link', { name: 'Bookshelf' }).click();
  await page.waitForURL('**/bookshelf');

  if (writingOnly) {
    step = 'refreshing and unlocking written entry';
    await page.goto(diaryUrl);
    await page.waitForURL('**/vault/unlock');
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click();
    await page.getByLabel('Entry title').waitFor({ timeout: 30000 });
    if (await page.getByLabel('Entry title').inputValue() !== title ||
        !(await page.locator('.tiptap').textContent()).includes(extra)) throw new Error();
    step = 'locking with an unsaved encrypted draft';
    const lockedEdit = 'Synthetic edit before locking';
    secrets.push(lockedEdit);
    await context.setOffline(true);
    await page.locator('.tiptap').press('Control+End');
    await page.keyboard.insertText(lockedEdit);
    await page.keyboard.press('Control+s');
    await page.getByText('Offline', { exact: true }).waitFor();
    writeRevisions.push('before-lock:' + (await Entry.findOne({ diaryId }).lean()).revision);
    await page.getByRole('button', { name: 'Lock diary' }).click();
    await page.waitForURL('**/vault/unlock');
    if (await page.locator('.tiptap').count()) throw new Error();
    await context.setOffline(false);
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click();
    await page.waitForURL('**/diary/*');
    step = 'restoring a locked local draft';
    await page.getByLabel('Entry title').waitFor();
    const alreadySaved = (await page.locator('.tiptap').textContent()).includes(lockedEdit);
    if (!alreadySaved) await page.getByLabel('Recover local draft').selectOption({ index: 1 });
    await page.waitForFunction((value) => document.querySelector('.tiptap')?.textContent.includes(value), lockedEdit);
    await page.keyboard.press('Control+s');
    step = 'saving a restored local draft';
    // A request already in flight at lock time can commit after the draft's
    // base revision. Exercise the explicit conflict resolution in that case.
    await page.waitForFunction(() => ['Saved', 'Version conflict', 'Save failed — Retry', 'Offline']
      .includes(document.querySelector('.save-status span:nth-child(2)')?.textContent), undefined, { timeout: 30000 });
    if (await page.getByRole('button', { name: 'Keep my version' }).isVisible()) {
      await page.getByRole('button', { name: 'Keep my version' }).click();
    }
    await page.getByText('Saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lock diary' }).click();
    await page.waitForURL('**/vault/unlock');
    if (await page.locator('.tiptap').count()) throw new Error();
    await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
    await page.getByRole('button', { name: 'Unlock diary' }).click();
    await page.waitForURL('**/diary/*');
    await page.getByLabel('Entry title').waitFor();
    if (!(await page.locator('.tiptap').textContent()).includes(lockedEdit)) throw new Error();
    await page.getByRole('button', { name: 'Lock diary' }).click();
    await page.waitForURL('**/vault/unlock');
    if (await page.locator('.tiptap').count()) throw new Error();
    if (unexpected || [...bodies, ...urls].some((value) => secrets.some((secret) => value.includes(secret)))) throw new Error();
    console.info('Isolated browser writing, encryption, recovery and lock checks passed.');
  } else {
  step = 'refreshing and checking saved and corrupted diary metadata';
  // Damage only the last synthetic diary in the disposable database.
  await Diary.updateOne({ _id: stored[stored.length - 1]._id }, {
    $set: { encryptedMetadata: Buffer.alloc(32, 0x41).toString('base64url') },
  });
  await page.reload();
  await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/bookshelf');
  await page.getByRole('button', { name: 'Open diary ' + renamed }).waitFor();
  await page.goto(diaryUrl);
  await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/diary/*');
  await page.getByLabel('Entry title').waitFor({ timeout: 30000 });
  if (await page.getByLabel('Entry title').inputValue() !== title) throw new Error();
  if (!(await page.locator('.tiptap').textContent()).includes(extra)) throw new Error();
  await page.getByRole('button', { name: 'Lock diary' }).click();
  await page.waitForURL('**/vault/unlock');
  if (await page.locator('.tiptap').count()) throw new Error();
  await page.getByLabel('Diary passphrase', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/diary/*');
  await page.getByRole('link', { name: 'Bookshelf' }).click();
  await page.waitForURL('**/bookshelf');
  while (await page.getByRole('button', { name: 'Next shelf' }).count() && await page.getByRole('button', { name: 'Next shelf' }).isEnabled()) {
    await page.getByRole('button', { name: 'Next shelf' }).click();
  }
  await page.getByText('Unreadable diary', { exact: true }).waitFor();
  const damaged = await Diary.findById(stored[stored.length - 1]._id).lean();
  if (damaged.revision !== stored[stored.length - 1].revision) throw new Error();

  step = 'checking storage and logout';
  const storage = await page.evaluate(() => [Object.entries(localStorage), Object.entries(sessionStorage)]);
  if (storage.flat(2).some((value) => secrets.some((secret) => value.includes(secret)))) throw new Error();
  if (unexpected || [...bodies, ...urls].some((value) => secrets.some((secret) => value.includes(secret)))) throw new Error();
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL(origin + '/');
  await page.goto(origin + '/bookshelf');
  await page.waitForURL('**/login');
  console.info('Isolated browser vault and bookshelf flows, responsive geometry, encrypted storage and logout passed.');
  }
  }
  }
} catch (error) {
  const path = page ? new URL(page.url()).pathname : '';
  const heading = page ? await page.locator('h1').first().textContent().catch(() => '') : '';
  const diagnostic = page ? await page.evaluate(() => ({
    online: navigator.onLine, status: document.querySelector('.save-status')?.textContent,
    editorCount: document.querySelectorAll('.tiptap').length,
    titleLength: document.querySelector('[aria-label="Entry title"]')?.value.length,
    entryIndex: document.querySelector('[aria-label="Previous entries by date"]')?.selectedIndex,
    entryOptions: document.querySelector('[aria-label="Previous entries by date"]')?.options.length,
    activeTag: document.activeElement?.tagName, modal: !!document.querySelector('[role="alertdialog"]'),
    shelfNotice: document.querySelector('.shelf-notice')?.textContent,
    writing: (() => {
      const e = document.querySelector('.tiptap'), f = document.querySelector('.writing-flow');
      if (!e || !f) return null;
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      return { length: e.textContent.length, scrollWidth: e.scrollWidth, offsetWidth: e.offsetWidth,
        offsetHeight: e.offsetHeight, rect: [r.width, r.height], columnWidth: s.columnWidth,
        columnGap: s.columnGap, flowScale: f.dataset.paperScale,
        pages: document.querySelector('.writing-pages span')?.textContent };
    })(),
  })).catch(() => ({})) : {};
  console.error('Isolated browser vault test failed while ' + step + '.', {
    path, heading, diagnostic, shelfReads, writeRevisions: writeRevisions.slice(-10), error: error?.name,
    detail: error?.message?.split('\n').slice(0, 3).join(' ').slice(0, 400), apiResults: apiResults.slice(-12),
  });
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect();
  await mongo?.stop();
}
