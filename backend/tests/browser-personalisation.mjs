import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// All data and credentials in this test are synthetic and loopback-only.
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('../../test-results/phase-17/', import.meta.url));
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
  const { createServer: createVite } = await import('vite');
  vite = await createVite({ root, optimizeDeps: { noDiscovery: true, include: ['@noble/hashes/argon2.js',
    '@react-three/drei/core/RoundedBox', '@react-three/fiber', '@tiptap/core', '@tiptap/pm/transform',
    '@tiptap/extension-highlight', '@tiptap/extension-text-align', '@tiptap/extension-text-style',
    '@tiptap/react', '@tiptap/starter-kit', '@zxcvbn-ts/core', '@zxcvbn-ts/language-common',
    '@zxcvbn-ts/language-en', 'framer-motion', 'gsap', 'lucide-react', 'react', 'react-dom/client',
    'react/jsx-dev-runtime', 'react/jsx-runtime', 'react-router-dom', 'three'] },
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: { '/api': { target: apiOrigin, changeOrigin: false } } } });
  await vite.listen();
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
    body: JSON.stringify({ fullName: 'Synthetic Reader', email: 'phase17@example.test', password, confirmPassword: password }) });
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1536, height: 864 } });
  const [name, ...value] = cookie.split('=');
  await context.addCookies([{ name, value: value.join('='), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  page = await context.newPage(); page.setDefaultTimeout(30000);
  const requests = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) requests.push(r.postData() || ''); });
  await mkdir(out, { recursive: true });
  await page.goto(origin + '/vault/setup');
  step = 'setting up synthetic vault';
  await page.getByLabel('Diary passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm diary passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Prepare recovery key' }).click();
  const recovery = await page.locator('.recovery-key').textContent();
  if (!recovery) throw new Error('Recovery key unavailable.');
  await page.getByLabel('Re-enter your recovery key').fill(recovery);
  await page.getByLabel('I have saved the recovery key somewhere safe.').check();
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await page.waitForURL('**/bookshelf');
  for (const title of ['Synthetic Orchard', 'Independent Journal']) {
    await page.getByRole('button', { name: 'New diary' }).click();
    await page.getByLabel('Diary name').fill(title);
    await page.getByRole('button', { name: 'Create diary' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  step = 'opening studio and cancelling';
  await page.getByRole('button', { name: 'Open diary Synthetic Orchard' }).click();
  await page.waitForURL('**/diary/*');
  await page.getByLabel('Entry title').waitFor();
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  let dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
  await page.waitForFunction(() => {
    const desk = document.querySelector('.writing-desk')?.getBoundingClientRect();
    const panel = document.querySelector('.personal-studio')?.getBoundingClientRect();
    return desk && panel && desk.right <= panel.left + 1;
  });
  await dialog.getByRole('button', { name: 'Collapse panel' }).click();
  await page.locator('.writing-header > a').focus();
  if (!await page.locator('.writing-header > a').evaluate((e) => document.activeElement === e)) {
    throw new Error('Collapsed panel still blocks the diary.');
  }
  await dialog.getByRole('button', { name: 'Expand panel' }).click();
  await dialog.getByLabel('Diary title').fill('Temporary change');
  await dialog.getByRole('button', { name: 'Restore defaults' }).click();
  if (await dialog.getByLabel('Diary title').inputValue() !== 'My little world') throw new Error('Defaults did not restore.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  if (await dialog.getByLabel('Diary title').inputValue() !== 'Synthetic Orchard') throw new Error('Cancel did not revert.');
  await dialog.getByLabel('Diary title').fill('Private Orchard');
  await dialog.getByRole('radio', { name: 'Emerald' }).check();
  await dialog.getByLabel('Embossing').selectOption('Silver');
  await dialog.getByLabel('Text position').selectOption('Centre');
  await dialog.getByLabel('Subtitle').fill('Private notes');
  async function screenshot(section, device) {
    await dialog.getByRole('button', { name: section, exact: true }).click();
    await dialog.locator('.personal-body').evaluate((e) => { e.scrollTop = 0; });
    await page.screenshot({ path: out + device + '-' + section.toLowerCase().replaceAll(' ', '-') + '.png' });
  }
  const sections = ['Cover', 'Personal details', 'Paper', 'Handwriting', 'Desk environment', 'Sounds', 'Signature', 'Ribbon'];
  await screenshot('Cover', 'desktop');
  step = 'editing personal details';
  await dialog.getByRole('button', { name: 'Personal details', exact: true }).click();
  await dialog.getByLabel('Owner name').fill('Synthetic Owner');
  await dialog.getByLabel('Initials').fill('SO');
  await dialog.getByLabel('Show ownership page').check();
  await dialog.getByLabel('Personal quotation').fill('A private synthetic quotation');
  await dialog.getByLabel('Starting date').fill('2026-01-01');
  const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#709780' } }).png().toBuffer();
  await dialog.getByLabel('Ownership photograph').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: image });
  await dialog.getByRole('button', { name: 'Remove photograph' }).waitFor();
  await screenshot('Personal details', 'desktop');
  step = 'editing paper and handwriting';
  await dialog.getByRole('button', { name: 'Paper', exact: true }).click();
  await dialog.getByLabel('Paper texture').selectOption('Sage green');
  await dialog.getByLabel('Page layout').selectOption('Square grid');
  await dialog.getByLabel('Margin line').check();
  await screenshot('Paper', 'desktop');
  await dialog.getByRole('button', { name: 'Handwriting', exact: true }).click();
  await dialog.getByLabel('Default font').selectOption('Kalam');
  await dialog.getByLabel('Sample language').selectOption('Marathi');
  await screenshot('Handwriting', 'desktop');
  await dialog.getByRole('button', { name: 'Desk environment', exact: true }).click();
  const desks = dialog.getByRole('radiogroup', { name: 'Desk' }).getByRole('radio');
  if (await desks.count() !== 8 || await dialog.locator('.desk-option input:disabled').count()) {
    throw new Error('All eight desks must be available.');
  }
  await screenshot('Desk environment', 'desktop');
  step = 'editing sound settings';
  await dialog.getByRole('button', { name: 'Sounds', exact: true }).click();
  await dialog.getByLabel('Sound effects').check();
  await dialog.getByText('Individual effects').click();
  await dialog.getByLabel('Mute Turning paper').check();
  const turnVolume = dialog.getByLabel('Turning paper volume');
  await turnVolume.focus(); await turnVolume.press('Home'); await turnVolume.press('ArrowRight');
  await dialog.getByLabel('Mute Turning paper').uncheck();
  await dialog.getByText('Individual effects').click();
  const ambience = dialog.getByRole('combobox', { name: /Ambience/ });
  await ambience.selectOption('Fireplace');
  await dialog.getByLabel('Mute selected ambience').check();
  await ambience.selectOption('Soft rainfall');
  if (await dialog.getByLabel('Mute selected ambience').isChecked()) throw new Error('Ambience mutes are not independent.');
  await dialog.getByLabel('Writing sounds').check();
  await dialog.getByRole('button', { name: 'Preview effect' }).click();
  await dialog.getByRole('button', { name: 'Stop preview' }).click();
  await screenshot('Sounds', 'desktop');
  await dialog.getByRole('button', { name: 'Signature', exact: true }).click();
  const pad = dialog.getByRole('application', { name: 'Signature drawing area' });
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox(); if (!box) throw new Error('No signature pad.');
  await page.mouse.move(box.x + box.width * .15, box.y + box.height * .7);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (.15 + i * .05), box.y + box.height * (.5 + .2 * Math.sin(i)));
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click();
  await dialog.getByRole('button', { name: 'Redo', exact: true }).click();
  await screenshot('Signature', 'desktop');
  await dialog.getByRole('button', { name: 'Ribbon', exact: true }).click();
  await dialog.getByLabel('Ribbon colour').selectOption('sage-green');
  await dialog.getByLabel('Gold charm').check(); await dialog.getByLabel('Show initials on bookmark').check();
  await screenshot('Ribbon', 'desktop');
  step = 'checking mobile studio';
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of sections) {
    await screenshot(section, 'mobile');
    const fits = await dialog.evaluate((el) => {
      const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
        document.documentElement.scrollWidth <= innerWidth;
    });
    if (!fits) throw new Error('Mobile studio overflow.');
  }
  await page.setViewportSize({ width: 1536, height: 864 });
  step = 'saving and restoring';
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Continue to writing' }).click();
  await page.getByRole('button', { name: 'Insert signature' }).click();
  await page.locator('.inserted-signature svg').waitFor();
  await page.getByLabel('Entry title').fill('Synthetic entry');
  step = 'checking scrapbook and bookmark alignment after layout changes';
  await page.getByRole('button', { name: 'Photos', exact: true }).click();
  await page.locator('.photo-toolbar input[type=file]').first().setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: image });
  await page.locator('.photo-art').first().waitFor();
  await page.getByRole('button', { name: 'Stationery', exact: true }).click();
  await page.getByLabel('Search stationery').fill('daisy');
  await page.locator('.stationery-tile').first().click();
  await page.getByRole('button', { name: 'Place at center' }).click();
  await page.locator('.decoration-item').first().waitFor();
  await page.getByRole('button', { name: 'Memory details', exact: true }).click();
  await page.getByLabel('New bookmark name').fill('Synthetic ribbon');
  await page.getByRole('button', { name: 'Add ribbon' }).click();
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.locator('.page-ribbon').first().waitFor();
  await page.getByRole('button', { name: 'Personalise diary' }).click();
  await dialog.getByRole('button', { name: 'Paper', exact: true }).click();
  await dialog.getByLabel('Page margin').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => {
    const items = [...document.querySelectorAll('.photo-item')];
    return items.length >= 2 && items.every((el) => {
      const x = Number(el.dataset.itemX), y = Number(el.dataset.itemY);
      return x >= 0 && x <= 600 && y >= 0 && y <= 800;
    }) && !!document.querySelector('.page-ribbon');
  });
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('link', { name: 'Bookshelf' }).click();
  await page.waitForURL('**/bookshelf');
  await page.getByRole('button', { name: 'Actions for Independent Journal' }).click();
  await page.getByRole('button', { name: 'Personalise', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
  if (await dialog.getByLabel('Diary title').inputValue() !== 'Independent Journal') throw new Error('Diary settings leaked.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  step = 'checking encrypted storage and offline sync';
  const records = await Diary.find({}).lean();
  const serialized = JSON.stringify(records);
  if (['Private Orchard', 'Synthetic Owner', 'A private synthetic quotation'].some((s) => serialized.includes(s))) throw new Error('Plaintext stored.');
  await page.getByRole('button', { name: 'Actions for Private Orchard' }).click();
  await page.getByRole('button', { name: 'Personalise', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Personalisation studio' });
  await dialog.getByLabel('Diary title').fill('Offline Orchard');
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await dialog.getByText(/encrypted recovery draft. It will sync/).waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Open diary Offline Orchard' }).waitFor({ timeout: 30000 });
  const webStorage = await page.evaluate(() => [Object.entries(localStorage), Object.entries(sessionStorage)]);
  if (JSON.stringify(webStorage).includes('Synthetic Owner') || requests.some((r) => r.includes('Synthetic Owner'))) {
    throw new Error('Private settings appeared in plaintext.');
  }
  await page.getByRole('button', { name: 'Lock diary' }).click();
  await page.waitForURL('**/vault/unlock');
  if (await page.getByRole('dialog', { name: 'Personalisation studio' }).count()) throw new Error('Studio remained after lock.');
  console.info('Phase 17 isolated browser checks passed. Screenshots: test-results/phase-17/');
} catch (error) {
  console.error('Phase 17 browser check failed during ' + step + ': ' + error.name + ': ' + String(error.message).split('\n')[0].slice(0, 180));
  process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
