import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('unconfigured email leaves authentication and vault recovery available', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', VERCEL: '', DEAR_DIARY_SERVERLESS: '', MONGODB_URI: uri,
    MONGODB_DNS_SERVERS: '', SESSION_SECRET: randomBytes(48).toString('base64url'),
    CLIENT_URL: 'http://localhost:5173', RESEND_API_KEY: '', EMAIL_FROM: '' });
  let server, mongoose;
  t.after(async () => { if (server) await new Promise((resolve) => server.close(resolve)); await mongoose?.disconnect(); await mongo.stop(); });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { User, ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { Vault, ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase(); await ensureUserIndexes(); await ensureVaultIndexes();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  server = await new Promise((resolve, reject) => {
    const listener = createApp(store).listen(0, '127.0.0.1', () => resolve(listener)); listener.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  let cookie = '', csrf = '', account = '';
  async function request(path, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: {
      ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(account ? { 'X-Expected-Account': account } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }
  async function refreshCsrf() { csrf = (await request('/auth/csrf')).body.csrfToken; }
  // Repeated session restoration across tabs must not exhaust the general API quota.
  for (let batch = 0; batch < 7; batch++) {
    const checks = await Promise.all(Array.from({ length: 15 }, () => request('/auth/me')));
    assert.ok(checks.every((check) => check.status === 401));
  }
  const random = (n) => randomBytes(n).toString('base64url');
  const password = random(24), nextPassword = random(24);
  assert.deepEqual((await request('/account/email-status')).body, { emailConfigured: false });
  await refreshCsrf();
  const registered = await request('/auth/register', 'POST', { fullName: 'Synthetic Reader', email: 'no-email@example.test', password, confirmPassword: password });
  assert.equal(registered.status, 201); assert.equal(registered.body.emailDelivery, 'unconfigured');
  account = registered.body.user.id; assert.equal(registered.body.user.isEmailVerified, false);
  await refreshCsrf();
  const envelope = { encryptionVersion: 1, kdfAlgorithm: 'argon2id', kdfParameters: { memoryKiB: 65536, iterations: 3, parallelism: 1 },
    salt: random(16), encryptedMasterKey: random(48), masterKeyIV: random(12), recoveryEncryptedMasterKey: random(48), recoveryIV: random(12) };
  assert.equal((await request('/vault/setup', 'POST', envelope)).status, 201);
  const vaultBefore = await Vault.findOne({ userId: account }).lean();
  for (const email of ['no-email@example.test', 'unknown@example.test']) {
    const result = await request('/account/forgot-password', 'POST', { email });
    assert.equal(result.status, 503); assert.equal(result.body.error.code, 'EMAIL_DELIVERY_UNAVAILABLE');
    assert.deepEqual(Object.keys(result.body), ['error']);
  }
  assert.equal((await request('/account/resend-verification', 'POST')).status, 503);
  assert.equal((await request('/account/change-email', 'POST', { email: 'other@example.test', currentPassword: password })).status, 503);
  const stored = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(account) });
  assert.ok(!stored.verificationToken && !stored.resetToken && !stored.emailChangeToken);
  assert.equal((await request('/account/change-password', 'POST', { currentPassword: password, password: nextPassword, confirmPassword: nextPassword })).status, 200);
  await refreshCsrf();
  assert.equal((await request('/auth/login', 'POST', { email: 'no-email@example.test', password: nextPassword })).status, 200);
  assert.equal((await request('/auth/me')).status, 200);
  const vaultAfter = await Vault.findOne({ userId: account }).lean();
  assert.ok(JSON.stringify(vaultBefore) === JSON.stringify(vaultAfter), 'Password changes must preserve the vault envelope.');
  assert.equal((await request('/vault/envelope')).status, 200);
});
