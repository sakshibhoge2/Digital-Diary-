import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('encrypted attachments are scoped, idempotent and retained for pending revisions', async (t) => {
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
  const { ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { Attachment } = await import('../src/models/attachment.model.ts');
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
      async request(path, method = 'GET', body, extra = {}) {
        const binary = body instanceof Uint8Array;
        const response = await fetch(base + path, { method, headers: { ...(cookie ? { Cookie: cookie } : {}),
          ...(token ? { 'X-CSRF-Token': token } : {}), ...(id ? { 'X-Expected-Account': id } : {}),
          ...(body ? { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' } : {}), ...extra },
          ...(body ? { body: binary ? body : JSON.stringify(body) } : {}) });
        const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
        const data = response.status === 204 ? null : response.headers.get('content-type')?.includes('application/octet-stream')
          ? Buffer.from(await response.arrayBuffer()) : await response.json();
        return { status: response.status, data, headers: response.headers };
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
  await a.register('photo-a@example.test'); await b.register('photo-b@example.test');
  const envelope = () => ({ encryptedPayload: randomBytes(64).toString('base64url'),
    iv: randomBytes(12).toString('base64url'), encryptionVersion: 1 });
  const diary = randomUUID(), entry = randomUUID(), id = randomUUID();
  assert.equal((await a.request('/diaries', 'POST', { diaryId: diary, encryptedMetadata: envelope().encryptedPayload,
    iv: envelope().iv, encryptionVersion: 1 })).status, 201);
  const entries = '/diaries/' + diary + '/entries', path = entries + '/' + entry + '/attachments';
  const data = randomBytes(5000), thumbnail = randomBytes(500), prefix = Buffer.alloc(4); prefix.writeUInt32BE(data.length);
  const payload = Buffer.concat([prefix, data, thumbnail]);
  const headers = { 'X-Attachment-Id': id, 'X-Photo-IV': randomBytes(12).toString('base64url'),
    'X-Thumbnail-IV': randomBytes(12).toString('base64url'), 'X-Encryption-Version': '1' };
  assert.equal((await guest.request(path)).status, 401);
  assert.equal((await b.request(path, 'POST', payload, headers)).status, 404);
  assert.equal((await a.request(path, 'POST', payload, { ...headers, 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await a.request(path, 'POST', payload, { ...headers, 'X-Photo-IV': 'invalid' })).status, 400);
  assert.equal((await a.request(path, 'POST', Buffer.alloc(36), headers)).status, 400);
  assert.equal((await a.request(path, 'POST', payload, headers)).status, 201);
  assert.equal((await a.request(path, 'POST', payload, headers)).status, 200);
  assert.equal((await a.request(path, 'POST', Buffer.concat([prefix, randomBytes(5000), thumbnail]), headers)).status, 409);
  const full = await a.request(path + '/' + id), thumb = await a.request(path + '/' + id + '/thumbnail');
  assert.deepEqual(full.data, data); assert.deepEqual(thumb.data, thumbnail);
  assert.equal(full.headers.get('cache-control'), 'no-store');
  assert.equal(thumb.headers.get('x-photo-iv'), headers['X-Thumbnail-IV']);
  assert.equal((await b.request(path + '/' + id)).status, 404);
  assert.equal((await a.request(entries + '/' + randomUUID() + '/attachments/' + id)).status, 404);
  assert.equal((await a.request(path + '/' + id, 'DELETE', undefined, { 'X-Confirm-Abandon': 'true' })).status, 204);
  assert.ok((await Attachment.findOne({ attachmentId: id }).lean()).abandonedAt);
  assert.equal((await a.request(path + '/' + id)).status, 404);
  assert.equal((await a.request(entries, 'POST', { entryId: entry, ...envelope(), attachmentIds: [id] })).status, 201);
  const stored = await Attachment.findOne({ attachmentId: id }).lean();
  assert.equal(stored.linked, true); assert.equal(stored.abandonedAt, undefined);
  assert.equal((await a.request(path + '/' + id)).status, 200);
  assert.equal((await a.request(path + '/' + id, 'DELETE', undefined, { 'X-Confirm-Abandon': 'true' })).status, 409);
  assert.equal((await a.request(entries + '/' + entry, 'PATCH', { ...envelope(), expectedRevision: 1, attachmentIds: [randomUUID()] })).status, 409);
  assert.equal((await a.request(entries + '/' + entry, 'PATCH', { ...envelope(), expectedRevision: 1, attachmentIds: [] })).status, 200);
  assert.equal((await a.request(path + '/' + id, 'DELETE', undefined, { 'X-Confirm-Abandon': 'true' })).status, 409);
});
