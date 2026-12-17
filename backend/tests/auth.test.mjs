import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('authentication with an isolated MongoDB instance', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.ok(new URL(uri).hostname === '127.0.0.1', 'Test MongoDB must be loopback');
  Object.assign(process.env, {
    NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173',
  });

  let server, mongoose, store;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose) await mongoose.disconnect();
    await mongo.stop();
  });

  const db = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { User, ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { createApp } = await import('../src/app.ts');
  const { SESSION_IDLE_MS, SESSION_ABSOLUTE_MS } = await import('../src/config/session.ts');
  const { initializeAuth, loginUser } = await import('../src/services/auth.service.ts');
  const { default: MongoStore } = await import('connect-mongo');
  const { default: argon2 } = await import('argon2');
  await db.connectDatabase();
  await ensureUserIndexes();
  await initializeAuth();
  store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions', ttl: SESSION_IDLE_MS / 1000 });
  const app = createApp(store);
  server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    return {
      cookie: () => cookie,
      async request(path, { method = 'GET', body, token, origin } = {}) {
        const headers = {};
        if (cookie) headers.Cookie = cookie;
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (token) headers['X-CSRF-Token'] = token;
        if (origin) headers.Origin = origin;
        const response = await fetch(`${base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const setCookie = response.headers.getSetCookie()[0];
        if (setCookie) cookie = setCookie.split(';')[0];
        return { status: response.status, body: response.status === 204 ? null : await response.json() };
      },
      async post(path, body) {
        const csrf = await this.request('/api/auth/csrf');
        assert.equal(csrf.status, 200);
        return this.request(path, { method: 'POST', body, token: csrf.body.csrfToken });
      },
    };
  }
  const browser = client();
  const password = randomBytes(24).toString('base64url');
  const registration = { fullName: '  Avery Reader  ', email: '  READER@example.test  ', password, confirmPassword: password };
  let userId;

  await t.test('protected access and CSRF rejection', async () => {
    assert.equal((await browser.request('/api/auth/me')).status, 401);
    assert.equal((await browser.request('/api/auth/register', { method: 'POST', body: registration })).status, 403);
    const csrf = await browser.request('/api/auth/csrf');
    assert.equal((await browser.request('/api/auth/login', { method: 'POST', body: {}, token: 'invalid' })).status, 403);
    assert.equal((await browser.request('/api/auth/login', { method: 'POST', body: {}, token: csrf.body.csrfToken, origin: 'https://untrusted.example' })).status, 403);
  });
  await t.test('invalid registration is rejected', async () => {
    const result = await browser.post('/api/auth/register', { ...registration, email: 'invalid', password: randomBytes(3).toString('base64url'), confirmPassword: randomBytes(7).toString('base64url') });
    assert.equal(result.status, 400);
    assert.ok(Boolean(result.body.error.fields.email && result.body.error.fields.password && result.body.error.fields.confirmPassword));
  });
  await t.test('registration rotates session and stores only an Argon2id hash', async () => {
    const before = browser.cookie();
    const result = await browser.post('/api/auth/register', registration);
    assert.equal(result.status, 201);
    userId = result.body.user.id;
    assert.ok(result.body.user.fullName === 'Avery Reader' && result.body.user.email === 'reader@example.test');
    assert.ok(result.body.user.isEmailVerified === false && !('passwordHash' in result.body.user));
    assert.ok(Boolean(before && browser.cookie() !== before), 'Session ID must rotate');
    const stored = await User.findById(userId).select('+passwordHash');
    assert.ok(Boolean(stored?.passwordHash.startsWith('$argon2id$')));
    assert.ok(await argon2.verify(stored.passwordHash, password));
    assert.equal((await browser.request('/api/auth/me')).status, 200);
    assert.ok(!('passwordHash' in (await browser.request('/api/auth/me')).body.user));
    const indexes = await User.collection.indexes();
    assert.ok(indexes.some((index) => index.key.email === 1 && index.unique === true));
    assert.ok(User.collection.name === 'Humans' && mongoose.connection.db.databaseName === 'DearDiary');
  });
  await t.test('duplicate and concurrent registrations are rejected', async () => {
    assert.equal((await browser.post('/api/auth/register', registration)).status, 409);
    const data = { ...registration, email: 'concurrent@example.test' };
    const results = await Promise.all([client().post('/api/auth/register', data), client().post('/api/auth/register', data)]);
    assert.ok(results.some((r) => r.status === 201) && results.some((r) => r.status === 409));
  });
  await t.test('logout invalidates the session and login errors are generic', async () => {
    const oldCookie = browser.cookie();
    assert.equal((await browser.post('/api/auth/logout')).status, 204);
    assert.equal((await browser.request('/api/auth/me')).status, 401);
    const replay = await fetch(`${base}/api/auth/me`, { headers: { Cookie: oldCookie } });
    assert.equal(replay.status, 401);
    const wrong = await browser.post('/api/auth/login', { email: registration.email, password: randomBytes(24).toString('base64url') });
    const unknown = await browser.post('/api/auth/login', { email: 'unknown@example.test', password: randomBytes(24).toString('base64url') });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.ok(wrong.body.error.code === unknown.body.error.code && wrong.body.error.message === unknown.body.error.message);
    assert.equal((await browser.post('/api/auth/login', { email: registration.email, password })).status, 200);
    assert.equal((await browser.request('/api/auth/me')).status, 200);
    assert.ok(Boolean((await User.findById(userId)).lastLoginAt));
    await User.create({ fullName: 'Malformed fixture', email: 'malformed@example.test', passwordHash: 'invalid-encoding' });
    assert.ok((await loginUser({ email: 'malformed@example.test', password: randomBytes(24).toString('base64url') })) === null);
  });
  async function expireSessions(kind) {
    const sessions = mongoose.connection.db.collection('sessions');
    for (const entry of await sessions.find({}).toArray()) {
      const data = JSON.parse(entry.session);
      if (data.auth?.userId !== userId) continue;
      if (kind === 'idle') {
        await sessions.updateOne({ _id: entry._id }, { $set: { expires: new Date(Date.now() - SESSION_IDLE_MS) } });
      } else {
        data.auth.authenticatedAt = Date.now() - SESSION_ABSOLUTE_MS - 1000;
        await sessions.updateOne({ _id: entry._id }, { $set: { session: JSON.stringify(data) } });
      }
    }
  }
  await t.test('idle and absolute expiration invalidate sessions', async () => {
    const sessions = mongoose.connection.db.collection('sessions');
    const active = (await sessions.find({}).toArray()).find((entry) => JSON.parse(entry.session).auth?.userId === userId);
    assert.ok(Boolean(active));
    await sessions.updateOne({ _id: active._id }, { $set: { expires: new Date(Date.now() + 5000) } });
    assert.equal((await browser.request('/api/auth/me')).status, 200);
    const refreshed = await sessions.findOne({ _id: active._id });
    assert.ok(Boolean(refreshed.expires.getTime() > Date.now() + SESSION_IDLE_MS / 2), 'Activity must refresh idle expiry');
    await expireSessions('idle');
    assert.equal((await browser.request('/api/auth/me')).status, 401);
    assert.equal((await browser.post('/api/auth/login', { email: registration.email, password })).status, 200);
    await expireSessions('absolute');
    assert.equal((await browser.request('/api/auth/me')).status, 401);
  });
  await t.test('repeated attempts are rate limited', async () => {
    let limited = false;
    for (let i = 0; i < 12; i++) {
      if ((await browser.post('/api/auth/login', { email: 'unknown@example.test', password: randomBytes(24).toString('base64url') })).status === 429) { limited = true; break; }
    }
    assert.ok(limited);
  });
  await t.test('database failure reports unavailable', async () => {
    await mongoose.disconnect();
    assert.equal((await browser.request('/api/auth/csrf')).status, 503);
    assert.equal((await browser.request('/health/ready')).status, 503);
    assert.equal((await browser.request('/health')).status, 200);
  });
});
