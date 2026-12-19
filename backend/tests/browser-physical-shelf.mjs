import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// This suite creates a disposable loopback database and encrypted fictional diaries.
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('../../test-results/physical-shelf/', import.meta.url));
const port = await new Promise((resolve) => {
  const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const origin = 'http://127.0.0.1:' + port;
let mongo, mongoose, api, vite, browser, page, step = 'starting';
try {
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  if (new URL(uri).hostname !== '127.0.0.1') throw new Error('Loopback database required.');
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
  const apiOrigin = 'http://127.0.0.1:' + api.address().port;
  const { createServer: createVite } = await import('vite');
  vite = await createVite({ root, cacheDir: 'node_modules/.vite-physical-shelf', optimizeDeps: { noDiscovery: true, include: ['@noble/hashes/argon2.js',
    '@react-three/drei/core/RoundedBox', '@react-three/fiber', '@tiptap/core', '@tiptap/pm/transform',
    '@tiptap/extension-highlight', '@tiptap/extension-text-align', '@tiptap/extension-text-style',
    '@tiptap/react', '@tiptap/starter-kit', '@zxcvbn-ts/core', '@zxcvbn-ts/language-common',
    '@zxcvbn-ts/language-en', 'framer-motion', 'gsap', 'lucide-react', 'react', 'react-dom/client',
    'react/jsx-dev-runtime', 'react/jsx-runtime', 'react-router-dom', 'three'] },
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: { '/api': { target: apiOrigin } } } });
  await vite.listen();
  let cookie = '';
  async function request(path, options = {}) {
    const response = await fetch(apiOrigin + '/api' + path, { ...options,
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers } });
    const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
    if (!response.ok) throw new Error('Synthetic account setup failed.');
    return response.json();
  }
  const { csrfToken } = await request('/auth/csrf');
  const password = randomBytes(32).toString('base64url'), pass = randomBytes(32).toString('base64url');
  const { user } = await request('/auth/register', { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ fullName: 'Fictional Reader', email: 'shelf@example.test', password, confirmPassword: password }) });
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1536, height: 864 } });
  const [name, ...value] = cookie.split('=');
  await context.addCookies([{ name, value: value.join('='), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  page = await context.newPage(); page.setDefaultTimeout(60000);
  await page.goto(origin + '/tests/export-browser.html');
  step = 'creating encrypted fixtures';
  await page.evaluate(async ({ id, pass }) => {
    const { createVault } = await import('/src/crypto/keyManagement.ts');
    const { vaultService } = await import('/src/services/vaultService.ts');
    const { encryptMetadata } = await import('/src/bookshelf/diaryCrypto.ts');
    const { diaryService } = await import('/src/services/diaryService.ts');
    const { coverIds } = await import('/src/bookshelf/covers.ts');
    const vault = await createVault(id, pass); await vaultService.setup(id, vault.envelope);
    const titles = ['The Garden Journal', 'Letters at Dawn', 'Monsoon Notes', 'Quiet Evenings', 'Aster Almanac', 'माझी डायरी', 'मेरी कहानियाँ'];
    for (let i = 0; i < 30; i++) {
      const diary = crypto.randomUUID();
      const metadata = { title: i < 7 ? titles[i] : `Fictional volume ${i + 1}`, cover: coverIds[i % 7] };
      await diaryService.create(id, diary, await encryptMetadata(vault.key, id, diary, metadata), new AbortController().signal);
    }
  }, { id: user.id, pass });
  let count = 0;
  await page.route('**/api/diaries*', async (route) => {
    if (route.request().method() !== 'GET' || new URL(route.request().url()).pathname !== '/api/diaries') return route.continue();
    const response = await route.fetch(); const body = await response.json();
    if (Array.isArray(body.diaries)) { body.diaries = body.diaries.slice(0, count); body.nextCursor = null; }
    await route.fulfill({ response, json: body });
  });
  await mkdir(out, { recursive: true });
  for (count of (process.argv.includes('--capture-only') ? [7] : [0, 1, 3, 7, 15, 30])) {
    step = 'checking ' + count + ' diaries';
    await page.setViewportSize({ width: 1536, height: 864 });
    await page.goto(origin + '/vault/unlock');
    await page.getByLabel('Diary passphrase', { exact: true }).fill(pass);
    await page.getByRole('button', { name: 'Unlock diary' }).click();
    await page.waitForURL('**/bookshelf');
    await page.locator('.physical-shelf-canvas[data-ready="true"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.getByRole('button', { name: 'New diary' }).count(), 1);
    if (count) assert.ok(await page.locator('.book-face').count());
    else assert.equal(await page.locator('.book-face').count(), 0);
    const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      books: [...document.querySelectorAll('.book-face')].map((el) => { const r = el.getBoundingClientRect();
        return [r.left, r.right, r.top, r.bottom]; }) }));
    assert.equal(geometry.width, geometry.scroll);
    assert.ok(geometry.books.every(([l, r, t, b]) => l >= -1 && r <= geometry.width + 1 && t >= 0 && b <= 864));
    await page.mouse.move(0, 0);
    await page.screenshot({ path: out + `shelf-${count}.png` });
    if (count !== 7) continue;
    step = 'recording selection and return';
    const book = page.locator('.book-face').first();
    await book.hover(); await page.waitForTimeout(350);
    await page.screenshot({ path: out + 'hover.png' });
    // Seek the actual GSAP timeline for reproducible stills, then replay it normally for the recording.
    await page.evaluate(async () => {
      const url = performance.getEntriesByType('resource').find((r) => /\/gsap\.js(?:\?|$)/.test(r.name))?.name;
      if (!url) throw new Error('GSAP module not found.');
      const { gsap } = await import(url);
      const probe = () => {
        const timeline = gsap.globalTimeline.getChildren(false, false, true).find((t) => Math.abs(t.duration() - 2.74) < .01);
        if (timeline) { timeline.pause(); window.__shelfCapture = timeline; } else requestAnimationFrame(probe);
      };
      requestAnimationFrame(probe);
    });
    await book.click();
    await page.waitForFunction(() => !!window.__shelfCapture);
    for (const [label, seconds] of [['extraction', .3], ['rotation', 1.18], ['front-cover', 1.58], ['desk-transition', 2.35]]) {
      await page.evaluate((seconds) => { window.__shelfCapture.time(seconds, false); }, seconds);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.screenshot({ path: out + label + '.png' });
    }
    const cdp = await context.newCDPSession(page), frames = [];
    await cdp.send('Page.enable');
    cdp.on('Page.screencastFrame', (frame) => {
      const at = (frame.metadata.timestamp ?? Date.now() / 1000) * 1000;
      if (frames.length < 240 && (!frames.length || at - frames[frames.length - 1].at >= 75)) frames.push({ at, data: Buffer.from(frame.data, 'base64') });
      void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
    });
    await page.evaluate(() => {
      window.__shelfCapture.time(0, false).pause();
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    // Hold the entry response to verify the opened book survives a slow route handoff.
    const entriesPattern = '**/api/diaries/*/entries*';
    let releaseEntries;
    const entriesGate = new Promise((resolve) => { releaseEntries = resolve; });
    const holdEntries = async (route) => {
      if (route.request().method() === 'GET') await entriesGate;
      await route.continue();
    };
    await page.route(entriesPattern, holdEntries);
    const entriesRequested = page.waitForRequest((request) =>
      request.method() === 'GET' && /\/api\/diaries\/[^/]+\/entries(?:\?|$)/.test(request.url()));
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 });
    await page.evaluate(() => { window.__shelfCapture.play(); });
    try {
      await page.waitForURL('**/diary/*');
      await entriesRequested;
      await page.locator('.diary-presentation').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.writing-desk').getAttribute('inert'), '');
    } finally {
      releaseEntries();
      await page.unroute(entriesPattern, holdEntries);
    }
    await page.getByLabel('Entry title').waitFor();
    await page.locator('.writing-desk:not([inert])').waitFor({ timeout: 60000 });
    await page.locator('.writing-paper').waitFor();
    await page.screenshot({ path: out + 'opened.png' });
    for (let i = 0; i < 2; i++) {
      await page.getByRole('link', { name: 'Bookshelf', exact: true }).click();
      await page.waitForURL('**/bookshelf');
      await page.locator('.shelf-scene:not(.shelf-scene--moving)').waitFor({ timeout: 60000 });
      await page.locator('.book-face').first().waitFor();
      if (i === 0) {
        await cdp.send('Page.stopScreencast');
        if (frames.length > 3) {
          const sampled = frames.filter((_, j) => j % Math.max(1, Math.ceil(frames.length / 100)) === 0);
          await sharp(sampled.map((f) => f.data), { join: { animated: true } })
            .gif({ loop: 0, delay: sampled.map((f, j) => Math.round(Math.max(30, Math.min(1000, (sampled[j + 1]?.at ?? f.at + 100) - f.at)))) })
            .toFile(out + 'opening-and-closing.gif');
        }
      }
      if (i === 0) { await page.locator('.book-face').first().click(); await page.waitForURL('**/diary/*');
        await page.locator('.diary-presentation').waitFor({ state: 'hidden', timeout: 60000 }); }
    }
    await cdp.detach();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.shelf-scene:not(.shelf-scene--moving)').waitFor();
    await page.locator('.physical-shelf-canvas[data-ready="true"]').waitFor();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: out + 'mobile.png' });
    const row = page.locator('.shelf-row');
    if (await page.getByRole('button', { name: 'Next shelf' }).isVisible()) {
      await row.evaluate((element) => {
        const start = new Event('touchstart', { bubbles: true });
        Object.defineProperty(start, 'touches', { value: [{ clientX: 290, clientY: 450 }] });
        element.dispatchEvent(start);
        const end = new Event('touchend', { bubbles: true });
        Object.defineProperty(end, 'changedTouches', { value: [{ clientX: 80, clientY: 450 }] });
        element.dispatchEvent(end);
      });
      await page.waitForFunction(() => {
        const button = document.querySelector('button[aria-label="Previous shelf"]');
        return !!button && !button.disabled;
      });
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('.book-face').first().focus(); await page.keyboard.press('Enter');
    await page.waitForURL('**/diary/*');
    await page.getByRole('link', { name: 'Bookshelf', exact: true }).click();
    await page.locator('.shelf-scene:not(.shelf-scene--moving)').waitFor();
    await page.locator('.physical-shelf-canvas[data-ready="true"]').waitFor();
    await page.locator('.physical-shelf-canvas canvas').evaluate((canvas) => {
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await page.locator('.book-face--fallback').first().waitFor();
    await page.locator('.book-face--fallback').first().click(); await page.waitForURL('**/diary/*');
  }
  console.info('Physical shelf counts, responsive bounds, swipe and repeated opening/closing passed.');
} catch (error) {
  if (page) await page.screenshot({ path: out + 'failure.png' }).catch(() => {});
  console.error('Physical shelf check failed during ' + step + ' (' + error.name + '): ' + String(error.message).split('\n')[0].slice(0, 180)); process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
