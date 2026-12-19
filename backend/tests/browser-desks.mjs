import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { deskCatalog } from '../../src/personalisation/deskCatalog.ts';
import { getAuthOverlayBounds } from '../../src/components/diary/diaryLayout.ts';

// Isolated loopback database and synthetic accounts only.
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('../../test-results/phase-18/', import.meta.url));
const production = process.argv.includes('--production');
const freePort = () => new Promise((resolve, reject) => {
  const socket = createServer(); socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => { const port = socket.address().port; socket.close(() => resolve(port)); });
});
let mongo, mongoose, api, vite, browser, page, step = 'starting';
try {
  const port = await freePort(), origin = 'http://127.0.0.1:' + port;
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  if (new URL(uri).hostname !== '127.0.0.1') throw new Error('Loopback database required.');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    TRUST_PROXY_HOPS: '0', SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: origin });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { Diary, ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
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
  const { createServer: createVite, preview } = await import('vite');
  const productionImages = new Set();
  if (production) {
    const directory = new URL('../../dist/assets/', import.meta.url);
    for (const file of await readdir(directory)) if (/^desk-.*\.webp$/.test(file)) {
      const metadata = await sharp(fileURLToPath(new URL(file, directory))).metadata();
      if (metadata.width === 2560 && metadata.height === 1440) productionImages.add('/assets/' + file);
    }
    if (productionImages.size !== 7) throw new Error('Build the frontend with all seven desk images first.');
    vite = await preview({ root, preview: { host: '127.0.0.1', port, strictPort: true,
      proxy: { '/api': { target: apiOrigin, changeOrigin: false } } } });
  } else {
    vite = await createVite({ root, optimizeDeps: { noDiscovery: true, include: ['@noble/hashes/argon2.js',
      '@react-three/drei/core/RoundedBox', '@react-three/fiber', '@tiptap/core', '@tiptap/pm/transform',
      '@tiptap/extension-highlight', '@tiptap/extension-text-align', '@tiptap/extension-text-style',
      '@tiptap/react', '@tiptap/starter-kit', '@zxcvbn-ts/core', '@zxcvbn-ts/language-common',
      '@zxcvbn-ts/language-en', 'framer-motion', 'gsap', 'lucide-react', 'react', 'react-dom/client',
      'react/jsx-dev-runtime', 'react/jsx-runtime', 'react-router-dom', 'three'] },
      server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: { '/api': { target: apiOrigin, changeOrigin: false } } } });
    await vite.listen();
  }
  let cookie = '';
  async function request(path, options = {}) {
    const response = await fetch(apiOrigin + '/api' + path, { ...options,
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers } });
    const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
    if (!response.ok) throw new Error('Synthetic setup failed.');
    return response.json();
  }
  const { csrfToken } = await request('/auth/csrf');
  const password = randomBytes(32).toString('base64url'), passphrase = randomBytes(32).toString('base64url');
  await request('/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ fullName: 'Synthetic Reader', email: 'phase18@example.test', password, confirmPassword: password }) });
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const [cookieName, ...cookieValue] = cookie.split('=');
  async function newContext(options) {
    const context = await browser.newContext(options);
    await context.addCookies([{ name: cookieName, value: cookieValue.join('='), domain: '127.0.0.1',
      path: '/', httpOnly: true, sameSite: 'Lax' }]);
    return context;
  }
  await mkdir(out, { recursive: true });
  const desktop = await newContext({ viewport: { width: 1440, height: 900 } });
  page = await desktop.newPage(); page.setDefaultTimeout(30000);
  const fullImages = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (r.resourceType() === 'image' && (production ? productionImages.has(path) : /\/assets\/environments\/desk-[^/]+\.webp$/.test(path))) {
      fullImages.push(path);
    }
  });
  await page.goto(origin + '/vault/setup');
  step = 'creating synthetic diaries';
  await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Prepare recovery key' }).click();
  const recovery = await page.locator('.recovery-key').textContent();
  if (!recovery) throw new Error('Recovery key unavailable.');
  await page.getByLabel('Re-enter your recovery key').fill(recovery);
  await page.getByLabel('I have saved the recovery key somewhere safe.').check();
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await page.waitForURL('**/bookshelf');
  for (const title of ['Desk Sample', 'Separate Sample']) {
    await page.getByRole('button', { name: 'New diary' }).click();
    await page.getByLabel('Diary name').fill(title);
    await page.getByRole('button', { name: 'Create diary' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  await page.getByRole('button', { name: 'Open diary Desk Sample' }).click();
  await page.waitForURL('**/diary/*');
  const diaryUrl = page.url();
  await page.getByLabel('Entry title').waitFor();
  async function waitForDesk(name) {
    await page.waitForFunction((n) => {
      const backdrop = document.querySelector('.writing-desk > .desk-backdrop');
      const img = backdrop?.querySelector('img');
      return backdrop?.dataset.desk === n && img?.complete && img.naturalWidth > 0 &&
        !backdrop.querySelector('.desk-backdrop__incoming');
    }, name);
  }
  async function paperBounds() {
    const stage = await page.locator('.writing-stage').boundingBox();
    if (!stage) throw new Error('Writing stage is unavailable.');
    const expected = getAuthOverlayBounds(stage.width, stage.height, stage.width <= 740);
    // Wait for the ResizeObserver after closing the studio or changing viewport.
    await page.waitForFunction(({ width, height }) => {
      const paper = document.querySelector('.writing-paper')?.getBoundingClientRect();
      return paper && Math.abs(paper.width - width) < 1 && Math.abs(paper.height - height) < 1;
    }, expected);
    return page.locator('.writing-paper').evaluate((e) => {
      const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
    });
  }
  async function capture(device, desk) {
    await waitForDesk(desk.name);
    const fit = await page.locator('.writing-desk > .desk-backdrop img').evaluate((img, mobile) => {
      const r = img.getBoundingClientRect(), parent = img.parentElement.getBoundingClientRect();
      const style = getComputedStyle(img);
      return style.objectFit === 'cover' && (!mobile || img.hasAttribute('data-original') || style.objectPosition.startsWith('0%')) &&
        Math.abs(r.width - parent.width) < 1 &&
        Math.abs(r.height - parent.height) < 1 && document.documentElement.scrollWidth <= innerWidth;
    }, device === 'mobile');
    if (!fit) throw new Error('Background crop or viewport overflow.');
    await page.screenshot({ path: out + device + '-' + desk.preview.replace('.webp', '.png') });
  }
  await waitForDesk(deskCatalog[0].name);
  const originalBounds = await paperBounds();
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  let dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
  await dialog.getByRole('button', { name: 'Desk environment' }).click();
  if (fullImages.length) throw new Error('Full-resolution images loaded before selection.');
  if (await dialog.getByRole('radiogroup', { name: 'Desk' }).getByRole('radio').count() !== 8) throw new Error('Missing desk options.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  async function exercise(device) {
    const bounds = await paperBounds();
    for (const [index, desk] of deskCatalog.entries()) {
      step = device + ' ' + desk.name;
      await page.getByRole('button', { name: 'Personalise diary' }).click();
      dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
      await dialog.getByRole('button', { name: 'Desk environment' }).click();
      const option = dialog.getByRole('radio', { name: desk.name, exact: true });
      const image = option.locator('..').locator('img');
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((e) => e.decode());
      await option.check();
      if (device === 'desktop' && index === 1) {
        await page.locator('.writing-desk > .desk-backdrop__incoming, .writing-desk > .desk-backdrop .desk-backdrop__incoming').last()
          .waitFor({ state: 'attached' });
      }
      await waitForDesk(desk.name);
      await dialog.getByRole('button', { name: 'Apply' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await waitForDesk(desk.name);
      const after = await paperBounds();
      if (after.some((v, i) => Math.abs(v - bounds[i]) > 2)) throw new Error('Desk selection changed paper positioning.');
      await capture(device, desk);
    }
  }
  await exercise('desktop');
  const finalBounds = await paperBounds();
  if (finalBounds.some((v, i) => Math.abs(v - originalBounds[i]) > 2)) throw new Error('Camera moved on desktop.');

  step = 'opening the saved diary on mobile';
  const mobile = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  page = await mobile.newPage(); page.setDefaultTimeout(30000);
  await page.goto(diaryUrl);
  await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/diary/*');
  await page.getByLabel('Entry title').waitFor();
  await waitForDesk(deskCatalog[7].name);
  await exercise('mobile');

  step = 'checking reload, reduced motion and independent settings';
  await page.reload(); await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/diary/*'); await page.getByLabel('Entry title').waitFor();
  await waitForDesk(deskCatalog[7].name);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  step = 'opening the mobile studio with reduced motion';
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
  await dialog.getByRole('button', { name: 'Desk environment' }).click();
  await dialog.getByRole('radio', { name: deskCatalog[1].name, exact: true }).check();
  await waitForDesk(deskCatalog[1].name);
  step = 'cancelling the reduced-motion preview';
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await waitForDesk(deskCatalog[7].name);
  const rows = await Diary.find({}).lean();
  if (rows.length !== 2 || deskCatalog.some((desk) => JSON.stringify(rows).includes(desk.name))) {
    throw new Error('Desk preferences were not kept private.');
  }
  step = 'checking the second diary';
  await page.getByRole('link', { name: 'Bookshelf' }).click(); await page.waitForURL('**/bookshelf');
  await page.locator('.shelf-scene:not(.shelf-scene--moving)').waitFor();
  if (!await page.getByRole('button', { name: 'Open diary Separate Sample' }).count()) {
    await page.getByRole('button', { name: 'Next shelf' }).click();
  }
  await page.getByRole('button', { name: 'Open diary Separate Sample' }).click(); await page.waitForURL('**/diary/*');
  await page.getByLabel('Entry title').waitFor(); await waitForDesk(deskCatalog[0].name);
  console.info('Phase 18 desk integration passed. Screenshots: test-results/phase-18/');
} catch (error) {
  console.error('Desk browser check failed during ' + step + ': ' + error.name + ': ' + String(error.message).split('\n')[0].slice(0, 160));
  process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
