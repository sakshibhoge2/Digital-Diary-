import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('vault APIs use isolated data and enforce ownership and revision checks', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, {
    NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173',
  });
  let server, mongoose;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose) await mongoose.disconnect();
    await mongo.stop();
  });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { User, ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { Vault, ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase();
  await ensureUserIndexes();
  await ensureVaultIndexes();
  await initializeAuth();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  server = await new Promise((resolve, reject) => {
    const listener = createApp(store).listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie = '', token = '', id = '';
    return {
      get id() { return id; },
      async request(path, { method = 'GET', body, csrf = true, account = id } = {}) {
        const headers = {};
        if (cookie) headers.Cookie = cookie;
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (csrf && token) headers['X-CSRF-Token'] = token;
        if (account) headers['X-Expected-Account'] = account;
        const response = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const setCookie = response.headers.getSetCookie()[0];
        if (setCookie) cookie = setCookie.split(';')[0];
        const data = response.status === 204 ? null : await response.json();
        return { status: response.status, data, cache: response.headers.get('cache-control') };
      },
      async register(email) {
        token = (await this.request('/api/auth/csrf')).data.csrfToken;
        const password = randomBytes(32).toString('base64url');
        const result = await this.request('/api/auth/register', {
          method: 'POST', body: { fullName: 'Synthetic Reader', email, password, confirmPassword: password },
        });
        assert.equal(result.status, 201);
        id = result.data.user.id;
        token = (await this.request('/api/auth/csrf')).data.csrfToken;
      },
    };
  }
  const encoded = (n) => randomBytes(n).toString('base64url');
  const envelope = () => ({
    encryptionVersion: 1, kdfAlgorithm: 'argon2id',
    kdfParameters: { memoryKiB: 65536, iterations: 3, parallelism: 1 },
    salt: encoded(16), encryptedMasterKey: encoded(48), masterKeyIV: encoded(12),
    recoveryEncryptedMasterKey: encoded(48), recoveryIV: encoded(12),
  });
  const a = client(), b = client(), anonymous = client();
  await t.test('requires authentication and CSRF', async () => {
    assert.equal((await anonymous.request('/api/vault/status')).status, 401);
    assert.equal((await anonymous.request('/api/vault/envelope')).status, 401);
    await a.register('vault-a@example.test');
    await b.register('vault-b@example.test');
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: envelope(), csrf: false })).status, 403);
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: envelope(), account: b.id })).status, 409);
  });
  let original;
  await t.test('strict validation and one vault per account', async () => {
    const valid = envelope();
    assert.equal((await a.request('/api/vault/status')).data.exists, false);
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: { ...valid, userId: b.id } })).status, 400);
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: { ...valid, passphrase: randomBytes(4).toString('base64url') } })).status, 400);
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: { ...valid, kdfParameters: { ...valid.kdfParameters, memoryKiB: 2 ** 30 } } })).status, 400);
    const result = await a.request('/api/vault/setup', { method: 'POST', body: valid });
    assert.equal(result.status, 201);
    assert.equal(result.cache, 'no-store');
    assert.equal(result.data.envelope.revision, 1);
    original = valid;
    assert.equal((await a.request('/api/vault/setup', { method: 'POST', body: envelope() })).status, 409);
    assert.ok((await Vault.collection.indexes()).some((index) => index.key.userId === 1 && index.unique));
    assert.equal(Vault.collection.name, 'vaults');
  });
  await t.test('isolates accounts and atomically checks revisions', async () => {
    assert.equal((await b.request('/api/vault/status')).data.exists, false);
    assert.equal((await b.request('/api/vault/envelope')).status, 404);
    assert.equal((await b.request('/api/vault/envelope', { method: 'PUT', body: { expectedRevision: 1, envelope: envelope() } })).status, 409);
    assert.equal((await a.request('/api/vault/envelope', { method: 'PUT', body: { expectedRevision: 1, envelope: envelope() }, csrf: false })).status, 403);
    const update = () => a.request('/api/vault/envelope', { method: 'PUT', body: { expectedRevision: 1, envelope: envelope() } });
    const results = await Promise.all([update(), update()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const stored = await a.request('/api/vault/envelope');
    assert.equal(stored.data.envelope.revision, 2);
    assert.equal(stored.cache, 'no-store');
    assert.notEqual(stored.data.envelope.encryptedMasterKey, original.encryptedMasterKey);
    assert.ok(!('userId' in stored.data.envelope));
  });
  await t.test('rejects a session for a removed synthetic account', async () => {
    await User.deleteOne({ _id: b.id });
    assert.equal((await b.request('/api/vault/status')).status, 401);
  });
});
