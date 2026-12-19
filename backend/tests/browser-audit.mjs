import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer as socketServer } from 'node:net';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';

// All writes go to a disposable loopback database. No production credentials are read.
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = fileURLToPath(new URL('../../test-results/phase-21/', import.meta.url));
const port = await new Promise((resolve, reject) => {
  const socket = socketServer(); socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => { const p = socket.address().port; socket.close(() => resolve(p)); });
});
const origin = 'http://127.0.0.1:' + port;
let mongo, mongoose, api, vite, browser, step = 'starting isolated services';
const shots = [], sizes = [];
const production = process.env.PHASE21_PRODUCTION === '1';
try {
  await mkdir(output, { recursive: true });
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri(); assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', VERCEL: '', DEAR_DIARY_SERVERLESS: '',
    MONGODB_URI: uri, MONGODB_DNS_SERVERS: '', SESSION_SECRET: randomBytes(48).toString('base64url'),
    CLIENT_URL: origin, RESEND_API_KEY: '', EMAIL_FROM: '', DOTENV_CONFIG_PATH: output + 'no-env' });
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
  const { createServer, preview } = await import('vite');
  const proxy = { '/api': { target: backend, changeOrigin: false } };
  if (production) {
    const config = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
    const policy = config.headers.flatMap((rule) => rule.headers).find((h) => h.key === 'Content-Security-Policy').value;
    vite = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port, strictPort: true, proxy },
      plugins: [{ name: 'audit-production-headers', configurePreviewServer(server) {
        server.middlewares.use((_req, res, next) => { res.setHeader('Content-Security-Policy', policy); next(); });
      } }] });
  } else {
    vite = await createServer({ root, cacheDir: output + '.vite-cache', server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy } });
    await vite.listen();
  }
  let cookie = '';
  async function request(path, options = {}) {
    const response = await fetch(backend + '/api' + path, { ...options,
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers } });
    const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
    assert.ok(response.ok, 'Synthetic fixture request failed.');
    return response.json();
  }
  const { csrfToken } = await request('/auth/csrf');
  const password = randomBytes(32).toString('base64url');
  await request('/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ fullName: 'Fictional Reader', email: 'audit@example.test', password, confirmPassword: password }) });
  const [name, ...value] = cookie.split('=');
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  async function context(authenticated = false) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => {
      window.__auditCspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => window.__auditCspViolations.push(event.effectiveDirective));
    });
    await ctx.route('**/*', (route) => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    if (authenticated) await ctx.addCookies([{ name, value: value.join('='), domain: '127.0.0.1',
      path: '/', httpOnly: true, sameSite: 'Lax' }]);
    return ctx;
  }
  const publicPage = await (await context()).newPage();
  const page = await (await context(true)).newPage();
  async function fit(p, width, height, name) {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await p.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      body: document.body.scrollWidth }));
    assert.ok(result.scroll <= width && result.body <= width, name + ' overflows at ' + width);
    sizes.push({ screen: name, width, height });
  }
  async function capture(p, name) {
    for (const [device, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
      await fit(p, width, height, name);
      if (await p.locator('.experience').count()) {
        await p.locator('.experience[data-scene-ready="true"]').waitFor({ timeout: 60000 });
        await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      await p.evaluate(() => document.fonts.ready);
      const file = name + '-' + device + '.png';
      await p.screenshot({ path: output + file, animations: 'disabled' }); shots.push(file);
    }
    await p.setViewportSize({ width: 1440, height: 900 });
  }
  step = 'public pages';
  for (const [path, label] of [['/', 'home'], ['/login', 'login'], ['/register', 'register'],
    ['/account/forgot', 'forgot-password'], ['/privacy', 'privacy'], ['/terms', 'terms'],
    ['/help', 'help'], ['/about', 'about'], ['/missing-audit-page', 'not-found']]) {
    await publicPage.goto(origin + path);
    if (['/', '/login', '/register'].includes(path)) await publicPage.locator('.scene-canvas canvas').waitFor();
    else await publicPage.getByRole('heading', { level: 1 }).waitFor();
    await capture(publicPage, label);
  }
  step = 'responsive login';
  await publicPage.goto(origin + '/login');
  await publicPage.getByRole('heading', { name: 'Welcome back' }).waitFor();
  const viewports = [[320, 740], [360, 800], [375, 812], [390, 844], [412, 915], [430, 932],
    [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [844, 390]];
  for (const [width, height] of viewports) {
    await fit(publicPage, width, height, 'login');
    await publicPage.getByRole('button', { name: 'Open my diary' }).scrollIntoViewIfNeeded();
    assert.ok(await publicPage.getByRole('button', { name: 'Open my diary' }).isVisible());
  }
  step = 'vault setup';
  await page.goto(origin + '/vault/setup');
  await page.getByLabel('Diary passphrase', { exact: true }).waitFor();
  await capture(page, 'vault-setup');
  const passphrase = 'Fictional vault ' + randomBytes(24).toString('base64url');
  await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Prepare recovery key' }).click();
  const recovery = await page.locator('.recovery-key').textContent(); assert.ok(recovery);
  await page.getByLabel('Re-enter your recovery key').fill(recovery);
  await page.getByLabel('I have saved the recovery key somewhere safe.').check();
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await page.waitForURL('**/bookshelf');
  step = 'bookshelf and creation';
  await page.getByRole('button', { name: 'New diary' }).waitFor(); await capture(page, 'bookshelf-empty');
  await page.getByRole('button', { name: 'New diary' }).click(); await capture(page, 'new-diary');
  await page.getByLabel('Diary name').fill('Fictional garden journal');
  await page.getByRole('button', { name: 'Create diary' }).click();
  await page.getByRole('button', { name: 'Open diary Fictional garden journal' }).waitFor();
  await capture(page, 'bookshelf');
  await page.getByRole('button', { name: 'Open diary Fictional garden journal' }).click();
  await page.waitForURL('**/diary/*'); await page.getByLabel('Entry title').waitFor({ timeout: 60000 });
  step = 'writing and tools';
  await page.getByLabel('Entry title').fill('A garden afternoon');
  await page.locator('.tiptap').click();
  await page.keyboard.insertText('A quiet afternoon in the garden. The light fell across the notebook.');
  await page.keyboard.press('Control+s'); await page.getByText('Saved', { exact: true }).waitFor();
  await capture(page, 'writing');
  for (const [button, shot] of [['Draw', 'drawing'], ['Photos', 'photos'], ['Stationery', 'stationery']]) {
    await page.getByRole('button', { name: button, exact: true }).click(); await capture(page, shot);
    if (button === 'Stationery') await page.getByRole('button', { name: 'Close stationery drawer' }).click();
  }
  await page.getByRole('button', { name: 'Type', exact: true }).click();
  step = 'memory views';
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.locator('.memory-pages').waitFor();
  await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
  const nav = page.getByRole('navigation', { name: 'Diary memory navigation' });
  for (const label of ['Calendar', 'Memories', 'Index', 'Search', 'Favourites', 'Bookmarks', 'Details']) {
    step = 'memory view ' + label;
    await nav.getByRole('button', { name: label, exact: true }).click();
    await page.locator('.memory-pages').waitFor();
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden' });
    await capture(page, 'memory-' + label.toLowerCase());
  }
  step = 'personalisation and export';
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  const studio = page.getByRole('dialog', { name: 'Personalisation studio' });
  await studio.waitFor(); await capture(page, 'personalisation');
  await studio.getByRole('button', { name: 'Desk environment' }).click(); await capture(page, 'desk-environments');
  await studio.getByRole('button', { name: 'Sounds' }).click(); await capture(page, 'sounds');
  await studio.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Export & Backup' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export & Backup' });
  await exportDialog.waitFor(); await capture(page, 'export-backup');
  if (production) {
    await exportDialog.getByRole('button', { name: 'Download as PDF' }).click();
    await exportDialog.getByLabel('I understand this creates an unencrypted PDF.').check();
    const download = page.waitForEvent('download');
    await exportDialog.getByRole('button', { name: 'Download PDF' }).click();
    assert.equal((await download).suggestedFilename(), 'dear-diary.pdf');
    await exportDialog.getByRole('button', { name: 'Print diary' }).click();
    await exportDialog.getByLabel('I understand this creates an unencrypted PDF.').check();
    await exportDialog.getByRole('button', { name: 'Prepare print layout' }).click();
    await exportDialog.getByTitle('Print-ready PDF').waitFor();
  }
  await page.getByRole('button', { name: 'Close export dialog' }).click();
  step = 'responsive writing';
  for (const [width, height] of viewports) await fit(page, width, height, 'writing');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Lock diary' }).click(); await page.waitForURL('**/vault/unlock');
  await page.getByLabel('Diary passphrase', { exact: true }).waitFor(); await capture(page, 'vault-unlock');
  await page.getByRole('link', { name: 'Recover with a recovery key' }).click();
  await page.getByLabel('Current recovery key', { exact: true }).waitFor(); await capture(page, 'vault-recovery');
  await page.goto(origin + '/vault/unlock'); await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/bookshelf');
  step = 'account settings';
  await page.getByRole('link', { name: 'Account and privacy settings' }).click();
  await page.getByRole('heading', { name: 'My Profile' }).waitFor(); await capture(page, 'settings-profile');
  for (const label of ['Account Security', 'Privacy', 'Active Sessions', 'Storage', 'Backup and Recovery', 'Preferences', 'Delete Account']) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('heading', { name: label, exact: true }).waitFor();
    await capture(page, 'settings-' + label.toLowerCase().replaceAll(' ', '-'));
  }
  for (const p of [publicPage, page]) assert.deepEqual(await p.evaluate(() => window.__auditCspViolations), [], 'Unexpected CSP violations');
  await writeFile(output + 'manifest.json', JSON.stringify({ production, screenshots: shots, viewportChecks: sizes }, null, 2));
  console.info('Phase 21 isolated browser audit passed. Captured ' + shots.length + ' screenshots.');
} catch (error) {
  console.error('Phase 21 browser audit failed at ' + step + ': ' + error.name + ': ' + String(error.message).split('\n')[0].slice(0, 160));
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (vite?.close) await vite.close();
  else if (vite?.httpServer) await new Promise((resolve) => vite.httpServer.close(resolve));
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
