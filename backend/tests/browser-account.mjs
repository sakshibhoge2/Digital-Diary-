import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer as socketServer } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// Uses a disposable loopback database, fictional data and an in-memory mail sink.
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = fileURLToPath(new URL('../../test-results/phase-20/', import.meta.url));
const port = await new Promise((resolve, reject) => {
  const s = socketServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const origin = 'http://127.0.0.1:' + port;
const vaultPass = 'Fictional vault ' + randomBytes(24).toString('base64url');
let mongo, mongoose, api, vite, browser, step = 'initialization';
try {
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri(); assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: origin, RESEND_API_KEY: '', EMAIL_FROM: '' });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes, User } = await import('../src/models/user.model.ts');
  const { ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { setTestEmailTransport, drainTestEmailTasks } = await import('../src/services/account-email.ts');
  const mail = [];
  setTestEmailTransport(async (message) => { mail.push(message); });
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase(); await ensureUserIndexes(); await ensureVaultIndexes();
  await ensureDiaryIndexes(); await ensureEntryIndexes(); await initializeAuth();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  api = await new Promise((resolve, reject) => {
    const s = createApp(store).listen(0, '127.0.0.1', () => resolve(s)); s.once('error', reject);
  });
  const backend = 'http://127.0.0.1:' + api.address().port;
  const { createServer } = await import('vite');
  vite = await createServer({ root, server: { host: '127.0.0.1', port, strictPort: true, hmr: false,
    proxy: { '/api': { target: backend, changeOrigin: false } } } });
  await vite.listen();
  let cookie = '';
  async function request(path, options = {}) {
    const r = await fetch(backend + '/api' + path, { ...options, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...options.headers } });
    const next = r.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
    assert.ok(r.ok, 'Synthetic account initialization failed.'); return r.json();
  }
  const { csrfToken } = await request('/auth/csrf');
  const password = randomBytes(32).toString('base64url');
  const { user } = await request('/auth/register', { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
  }, body: JSON.stringify({ fullName: 'Fictional Reader', email: 'fictional@example.test', password, confirmPassword: password }) });
  const [name, ...value] = cookie.split('=');
  const browserCookie = { name, value: value.join('='), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' };
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  async function context(mobile = false) {
    const c = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } });
    await c.addCookies([browserCookie]); return c;
  }
  const desktop = await context(), page = await desktop.newPage();
  step = 'verifying email with the local mail sink';
  const publicContext = await browser.newContext(), publicPage = await publicContext.newPage();
  const mailLink = (message) => message.text.match(/https?:\/\/\S+/)[0];
  await publicPage.goto(mailLink(mail[0]));
  await publicPage.getByRole('button', { name: 'Confirm email' }).click();
  await publicPage.getByRole('status').filter({ hasText: 'Email address verified.' }).waitFor();
  step = 'checking unavailable email recovery';
  setTestEmailTransport(undefined);
  await publicPage.goto(origin + '/account/forgot');
  await publicPage.getByText(/Email password recovery is unavailable/).waitFor();
  assert.equal(await publicPage.getByLabel('Email address').count(), 0);
  setTestEmailTransport(async (message) => { mail.push(message); });
  step = 'creating encrypted synthetic vault';
  await page.goto(origin + '/tests/export-browser.html');
  await page.evaluate(async ({ id, pass }) => {
    const { createVault } = await import('/src/crypto/keyManagement.ts');
    const { vaultService } = await import('/src/services/vaultService.ts');
    const { encryptMetadata } = await import('/src/bookshelf/diaryCrypto.ts');
    const { diaryService } = await import('/src/services/diaryService.ts');
    const vault = await createVault(id, pass); await vaultService.setup(id, vault.envelope);
    const diary = crypto.randomUUID();
    await diaryService.create(id, diary, await encryptMetadata(vault.key, id, diary, { title: 'Fictional journal', cover: 'chestnut' }), new AbortController().signal);
  }, { id: user.id, pass: vaultPass });
  async function unlock(p) {
    await p.goto(origin + '/vault/unlock');
    await p.getByLabel('Diary passphrase', { exact: true }).fill(vaultPass);
    await p.getByRole('button', { name: 'Unlock diary' }).click();
    await p.waitForURL('**/bookshelf');
  }
  await mkdir(output, { recursive: true });
  step = 'desktop settings and profile';
  await unlock(page);
  await page.getByRole('link', { name: 'Account and privacy settings' }).click();
  await page.getByLabel('Display name').fill('Fictional Author');
  await page.getByLabel('Private bio').fill('A private fictional biography.');
  const photo = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#9a6047' } }).png().toBuffer();
  await page.getByLabel('Profile photograph').setInputFiles({ name: 'fictional.png', mimeType: 'image/png', buffer: photo });
  await page.getByAltText('Profile photograph').waitFor();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByRole('status').filter({ hasText: 'Profile saved.' }).waitFor();
  const stored = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(user.id) });
  assert.ok(stored.profileCipher && !JSON.stringify(stored.profileCipher).includes('private fictional'));
  await page.screenshot({ path: output + 'settings-desktop.png' });
  step = 'preferences, storage, sessions and backup';
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByLabel('Default diary cover').selectOption('emerald');
  await page.getByLabel('Week starts on').selectOption('sunday');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByRole('status').filter({ hasText: 'Preferences saved.' }).waitFor();
  await page.getByRole('button', { name: 'Storage', exact: true }).click();
  await page.getByText('Other encrypted data').waitFor();
  await page.getByRole('button', { name: 'Active Sessions', exact: true }).click();
  await page.getByText(/This device/).waitFor();
  await page.getByRole('button', { name: 'Backup and Recovery', exact: true }).click();
  await page.getByRole('button', { name: 'Download encrypted backup' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export & Backup' });
  await dialog.getByLabel('Backup passphrase', { exact: true }).fill(vaultPass);
  await dialog.getByLabel('Confirm backup passphrase').fill(vaultPass);
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download encrypted backup' }).click();
  await downloaded;
  await dialog.getByRole('button', { name: 'Close export dialog' }).click();
  await page.getByText(/Last backup prepared ·/).waitFor();
  step = 'mobile settings';
  const mobile = await context(true), mp = await mobile.newPage();
  await unlock(mp); await mp.getByRole('link', { name: 'Account and privacy settings' }).click();
  await mp.getByRole('button', { name: 'Privacy', exact: true }).click();
  await mp.getByLabel('Lock vault after').waitFor();
  assert.ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await mp.locator('.account-scene').evaluate((element) => { element.scrollTop = 0; });
  await mp.screenshot({ path: output + 'settings-mobile.png' });
  await mp.getByLabel('Lock when tab is hidden').check();
  await mp.getByRole('button', { name: 'Save privacy settings' }).click();
  await mp.getByRole('status').filter({ hasText: 'Privacy settings saved.' }).waitFor();
  await mp.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await mp.waitForURL('**/vault/unlock');
  step = 'automatic idle lock';
  const timed = await context(), tp = await timed.newPage(); await tp.clock.install();
  await unlock(tp); await tp.getByRole('link', { name: 'Account and privacy settings' }).click();
  await tp.getByRole('button', { name: 'Privacy', exact: true }).click();
  await tp.getByLabel('Lock when tab is hidden').uncheck();
  await tp.getByLabel('Lock vault after').selectOption('1');
  await tp.getByRole('button', { name: 'Save privacy settings' }).click();
  await tp.getByRole('status').filter({ hasText: 'Privacy settings saved.' }).waitFor();
  await tp.clock.fastForward('01:01');
  await tp.waitForURL('**/vault/unlock');
  step = 'changing the login password';
  await page.getByRole('button', { name: 'Account Security', exact: true }).click();
  setTestEmailTransport(undefined);
  await page.reload();
  await page.getByLabel('Diary passphrase', { exact: true }).fill(vaultPass);
  await page.getByRole('button', { name: 'Unlock diary' }).click();
  await page.waitForURL('**/settings?tab=security');
  await page.getByText(/Email verification and email changes are unavailable/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Send verification' }).count(), 0);
  const changedPassword = 'Fictional ' + randomBytes(24).toString('base64url');
  await page.getByLabel('Current password', { exact: true }).fill(password);
  await page.getByLabel('New password', { exact: true }).fill(changedPassword);
  await page.getByLabel('Confirm new password').fill(changedPassword);
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Login password changed.' }).waitFor();
  setTestEmailTransport(async (message) => { mail.push(message); });
  step = 'resetting and deleting a separate disposable account';
  cookie = '';
  const secondCsrf = (await request('/auth/csrf')).csrfToken;
  const secondPassword = 'Fictional ' + randomBytes(24).toString('base64url');
  const second = await request('/auth/register', { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': secondCsrf,
  }, body: JSON.stringify({ fullName: 'Disposable Reader', email: 'disposable@example.test', password: secondPassword, confirmPassword: secondPassword }) });
  step = 'requesting a reset for a disposable account';
  await publicPage.goto(origin + '/account/forgot');
  await publicPage.getByLabel('Email address').fill('disposable@example.test');
  await publicPage.getByRole('button', { name: 'Request reset link' }).click();
  await publicPage.getByRole('status').waitFor();
  await drainTestEmailTasks();
  const resetMessage = mail.findLast((message) => message.to === 'disposable@example.test' && message.subject.includes('Reset'));
  assert.ok(resetMessage, 'The in-memory mail sink should receive a reset message.');
  step = 'submitting the disposable password reset';
  await publicPage.goto(mailLink(resetMessage));
  const resetPassword = 'Fictional ' + randomBytes(24).toString('base64url');
  await publicPage.getByLabel('New login password').fill(resetPassword);
  await publicPage.getByLabel('Confirm password').fill(resetPassword);
  const resetResponse = publicPage.waitForResponse((response) => new URL(response.url()).pathname === '/api/account/reset-password');
  await publicPage.getByRole('button', { name: 'Reset password' }).click();
  await publicPage.locator('[role="status"], [role="alert"]').first().waitFor();
  const resetResult = await resetResponse;
  assert.equal(resetResult.status(), 200, 'Disposable reset should succeed.');
  assert.match(await publicPage.getByRole('status').innerText(), /Login password updated\./);
  const loginCsrf = (await request('/auth/csrf')).csrfToken;
  await request('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': loginCsrf },
    body: JSON.stringify({ email: 'disposable@example.test', password: resetPassword }) });
  const disposable = await browser.newContext();
  const [disposableName, ...disposableValue] = cookie.split('=');
  await disposable.addCookies([{ name: disposableName, value: disposableValue.join('='), domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  // Simulate an interrupted deletion, then verify the user can resume it.
  await User.updateOne({ _id: second.user.id }, { $set: { accountState: 'deleting' } });
  step = 'resuming disposable account deletion';
  const deletion = await disposable.newPage(); await deletion.goto(origin + '/account/delete');
  await deletion.getByLabel('Current login password').fill(resetPassword);
  await deletion.getByRole('button', { name: 'Verify password' }).click();
  await deletion.getByLabel('Type DELETE MY ACCOUNT').fill('DELETE MY ACCOUNT');
  await deletion.getByRole('button', { name: 'Review deletion' }).click();
  await deletion.getByRole('button', { name: 'Permanently delete account' }).click();
  await deletion.waitForURL('**/account/deleted');
  assert.equal(await User.countDocuments({ _id: second.user.id }), 0);
  assert.equal(await User.countDocuments({ _id: user.id }), 1);
  step = 'logout';
  await page.getByRole('link', { name: 'Back to bookshelf' }).click();
  // A busy writing session may exhaust the general quota. Logout must still work.
  const limited = await page.evaluate(async () => {
    for (let i = 0; i < 110; i++) {
      if ((await fetch('/api/no-such-route')).status === 429) return true;
    }
    return false;
  });
  assert.ok(limited, 'The general API quota should be exhausted for this check.');
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL(origin + '/', { timeout: 15000 });
  console.info('Phase 20 isolated browser checks passed. Screenshots: test-results/phase-20/');
} catch (e) {
  console.error('Phase 20 browser check failed during ' + step + ': ' + e.name + ': ' + String(e.message).split('\n')[0].slice(0, 180));
  process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await mongoose?.disconnect(); await mongo?.stop();
}
