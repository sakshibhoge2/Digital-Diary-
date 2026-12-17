import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('encrypted diaries in an isolated database', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173' });
  let server, mongoose;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose?.disconnect();
    await mongo.stop();
  });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { Diary, ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  await connectDatabase(); await ensureUserIndexes(); await ensureDiaryIndexes(); await initializeAuth();
  server = await new Promise((resolve, reject) => {
    const listener = createApp().listen(0, '127.0.0.1', () => resolve(listener));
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
        if (csrf && token) headers['X-CSRF-Token'] = token;
        if (account) headers['X-Expected-Account'] = account;
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        const response = await fetch(base + '/api' + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const next = response.headers.getSetCookie()[0];
        if (next) cookie = next.split(';')[0];
        return { status: response.status, data: await response.json(), cache: response.headers.get('cache-control') };
      },
      async register(email) {
        token = (await this.request('/auth/csrf')).data.csrfToken;
        const password = randomBytes(32).toString('base64url');
        const result = await this.request('/auth/register', { method: 'POST', body: {
          fullName: 'Synthetic Reader', email, password, confirmPassword: password,
        } });
        assert.equal(result.status, 201);
        id = result.data.user.id;
        token = (await this.request('/auth/csrf')).data.csrfToken;
      },
    };
  }
  const a = client(), b = client(), guest = client();
  const payload = () => ({ encryptionVersion: 1, iv: randomBytes(12).toString('base64url'),
    encryptedMetadata: randomBytes(64).toString('base64url') });
  const id = randomUUID();
  await t.test('requires sessions, CSRF and strict encrypted payloads', async () => {
    assert.equal((await guest.request('/diaries')).status, 401);
    await a.register('a@example.test'); await b.register('b@example.test');
    assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload() }, csrf: false })).status, 403);
    assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload(), title: 'synthetic private title' } })).status, 400);
    assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload(), ownerId: b.id } })).status, 400);
    assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload() }, account: b.id })).status, 409);
  });
  await t.test('creates once and scopes reads and updates to the owner', async () => {
    assert.equal((await a.request('/diaries')).data.diaries.length, 0);
    const created = await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload() } });
    assert.equal(created.status, 201); assert.equal(created.cache, 'no-store');
    assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: id, ...payload() } })).status, 409);
    assert.equal((await b.request('/diaries')).data.diaries.length, 0);
    assert.equal((await b.request('/diaries/' + id)).status, 404);
    assert.equal((await b.request('/diaries/' + id, { method: 'PATCH', body: { ...payload(), expectedRevision: 1 } })).status, 404);
    assert.equal((await a.request('/diaries/' + id, { method: 'PATCH', body: { ...payload(), expectedRevision: 1 }, csrf: false })).status, 403);
    const update = () => a.request('/diaries/' + id, { method: 'PATCH', body: { ...payload(), expectedRevision: 1 } });
    const results = await Promise.all([update(), update()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await a.request('/diaries/' + id)).data.diary.revision, 2);
    const stored = await Diary.findOne({ diaryId: id, ownerId: a.id }).lean();
    assert.ok(stored && !('title' in stored) && !('cover' in stored));
    const indexes = await Diary.collection.indexes();
    assert.ok(indexes.some((x) => x.key.diaryId === 1 && x.unique));
    assert.ok(indexes.some((x) => x.key.ownerId === 1 && x.key._id === 1));
  });
  await t.test('paginates within the account and rejects invalid queries', async () => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await a.request('/diaries', { method: 'POST', body: { diaryId: randomUUID(), ...payload() } })).status, 201);
    }
    const first = (await a.request('/diaries?limit=2')).data;
    const second = (await a.request('/diaries?limit=2&cursor=' + first.nextCursor)).data;
    assert.equal(first.diaries.length, 2); assert.equal(second.diaries.length, 2);
    assert.equal(second.nextCursor, null);
    assert.equal(new Set([...first.diaries, ...second.diaries].map((d) => d.diaryId)).size, 4);
    assert.equal((await a.request('/diaries?ownerId=' + b.id)).status, 400);
    assert.equal((await a.request('/diaries?limit=999')).status, 400);
  });
});
