import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('encrypted entries use isolated, owned diaries and revision checks', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173' });
  let mongoose, server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose?.disconnect(); await mongo.stop();
  });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { Entry, ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  await connectDatabase(); await ensureUserIndexes(); await ensureDiaryIndexes(); await ensureEntryIndexes(); await initializeAuth();
  server = await new Promise((resolve, reject) => {
    const listener = createApp().listen(0, '127.0.0.1', () => resolve(listener)); listener.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '', token = '', id = '';
    return {
      get id() { return id; },
      async request(path, method = 'GET', body, csrf = true, account = id) {
        const headers = { ...(cookie ? { Cookie: cookie } : {}), ...(csrf && token ? { 'X-CSRF-Token': token } : {}),
          ...(account ? { 'X-Expected-Account': account } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
        const res = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
        const next = res.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
        return { status: res.status, data: await res.json(), cache: res.headers.get('cache-control') };
      },
      async register(email) {
        token = (await this.request('/auth/csrf')).data.csrfToken;
        const password = randomBytes(32).toString('base64url');
        const r = await this.request('/auth/register', 'POST', { fullName: 'Synthetic Reader', email, password, confirmPassword: password });
        assert.equal(r.status, 201); id = r.data.user.id;
        token = (await this.request('/auth/csrf')).data.csrfToken;
      },
    };
  }
  const a = client(), b = client(), guest = client();
  await a.register('a@example.test'); await b.register('b@example.test');
  const envelope = (length = 64) => ({ encryptionVersion: 1, iv: randomBytes(12).toString('base64url'),
    encryptedPayload: randomBytes(length).toString('base64url') });
  const diary = randomUUID(), entry = randomUUID();
  assert.equal((await a.request('/diaries', 'POST', { diaryId: diary, encryptedMetadata: envelope().encryptedPayload,
    iv: envelope().iv, encryptionVersion: 1 })).status, 201);
  const path = '/diaries/' + diary + '/entries';
  await t.test('requires auth, ownership, CSRF and strict encrypted envelopes', async () => {
    assert.equal((await guest.request(path)).status, 401);
    assert.equal((await b.request(path)).status, 404);
    assert.equal((await a.request(path, 'POST', { entryId: entry, ...envelope() }, false)).status, 403);
    assert.equal((await a.request(path, 'POST', { entryId: entry, ...envelope(), title: 'private' })).status, 400);
    assert.equal((await a.request(path, 'POST', { entryId: entry, ...envelope() }, true, b.id)).status, 409);
    assert.equal((await a.request(path, 'POST', { entryId: entry, ...envelope(512 * 1024 + 1) })).status, 400);
  });
  await t.test('accepts larger ciphertext, prevents duplicates and scopes reads and updates', async () => {
    const payload = envelope(20000);
    const created = await a.request(path, 'POST', { entryId: entry, ...payload });
    assert.equal(created.status, 201); assert.equal(created.cache, 'no-store');
    assert.equal((await a.request(path, 'POST', { entryId: entry, ...payload })).status, 409);
    assert.equal((await b.request(path + '/' + entry)).status, 404);
    assert.equal((await b.request(path + '/' + entry, 'PATCH', { ...envelope(), expectedRevision: 1 })).status, 404);
    const update = () => a.request(path + '/' + entry, 'PATCH', { ...envelope(), expectedRevision: 1 });
    assert.deepEqual((await Promise.all([update(), update()])).map((r) => r.status).sort(), [200, 409]);
    assert.equal((await a.request(path + '/' + entry)).data.entry.revision, 2);
    assert.equal((await a.request(path + '/' + entry, 'PATCH', { ...envelope(50000), expectedRevision: 2 })).status, 200);
    assert.equal((await a.request(path)).data.entries.length, 1);
    const stored = await Entry.findOne({ diaryId: diary, entryId: entry, ownerId: a.id }).lean();
    assert.ok(stored && !('title' in stored) && !('content' in stored) && !('date' in stored));
    assert.ok((await Entry.collection.indexes()).some((i) => i.unique && i.key.ownerId && i.key.diaryId && i.key.entryId));
  });
});
