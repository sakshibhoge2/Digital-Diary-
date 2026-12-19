import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('encrypted restore staging is private, resumable and idempotent', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173' });
  let server, mongoose;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose?.disconnect(); await mongo.stop();
  });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  await connectDatabase(); await ensureUserIndexes(); await ensureDiaryIndexes(); await ensureEntryIndexes(); await initializeAuth();
  server = await new Promise((resolve, reject) => {
    const listener = createApp().listen(0, '127.0.0.1', () => resolve(listener)); listener.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '', csrf = '', account = '';
    async function request(path, method = 'GET', body, useCsrf = true) {
      const response = await fetch(base + path, { method, headers: { ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf && useCsrf ? { 'X-CSRF-Token': csrf } : {}), ...(account ? { 'X-Expected-Account': account } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
      return { status: response.status, body: await response.json() };
    }
    return { request, async register(email) {
      csrf = (await request('/auth/csrf')).body.csrfToken;
      const password = randomBytes(32).toString('base64url');
      const result = await request('/auth/register', 'POST', { fullName: 'Synthetic Reader', email, password, confirmPassword: password });
      assert.equal(result.status, 201); account = result.body.user.id;
      csrf = (await request('/auth/csrf')).body.csrfToken;
    } };
  }
  const a = client(), b = client(), guest = client();
  await a.register('restore-a@example.test'); await b.register('restore-b@example.test');
  const envelope = { encryptedMetadata: randomBytes(64).toString('base64url'), iv: randomBytes(12).toString('base64url'), encryptionVersion: 1 };
  const body = { ...envelope, restoreId: randomBytes(32).toString('hex'), entryCount: 1, attachmentCount: 0 };
  assert.equal((await guest.request('/restores', 'POST', body)).status, 403);
  assert.equal((await a.request('/restores', 'POST', body, false)).status, 403);
  assert.equal((await a.request('/restores', 'POST', { ...body, title: 'private' })).status, 400);
  const first = await a.request('/restores', 'POST', body);
  assert.equal(first.status, 200); assert.equal(first.body.state, 'staging');
  const id = first.body.diaryId;
  assert.equal((await a.request('/restores', 'POST', body)).body.diaryId, id);
  assert.equal((await a.request('/diaries')).body.diaries.length, 0);
  assert.equal((await a.request('/diaries/' + id)).status, 404);
  assert.equal((await a.request('/diaries/' + id + '/entries')).status, 404);
  assert.equal((await b.request('/restores/' + id + '/entries')).status, 404);
  assert.equal((await a.request('/restores/' + id + '/complete', 'POST', {})).status, 409);
  const entry = { entryId: randomUUID(), encryptedPayload: randomBytes(64).toString('base64url'),
    iv: randomBytes(12).toString('base64url'), encryptionVersion: 1 };
  assert.equal((await a.request('/restores/' + id + '/entries', 'POST', entry)).status, 201);
  assert.equal((await a.request('/restores/' + id + '/entries', 'POST', entry)).status, 409);
  assert.equal((await b.request('/restores/' + id + '/complete', 'POST', {})).status, 404);
  assert.equal((await a.request('/restores/' + id + '/complete', 'POST', {})).body.state, 'complete');
  assert.equal((await a.request('/diaries')).body.diaries.length, 1);
  assert.equal((await a.request('/restores', 'POST', body)).body.state, 'complete');
  assert.equal((await a.request('/restores/' + id + '/entries')).status, 404);
  const other = await b.request('/restores', 'POST', body);
  assert.notEqual(other.body.diaryId, id);
  assert.equal((await b.request('/diaries')).body.diaries.length, 0);
});
