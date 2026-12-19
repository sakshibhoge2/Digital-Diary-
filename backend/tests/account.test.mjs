import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('account management isolates synthetic accounts and preserves vault encryption', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri(); assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173',
    RESEND_API_KEY: '', EMAIL_FROM: '' });
  let server, mongoose;
  t.after(async () => { if (server) await new Promise((resolve) => server.close(resolve)); await mongoose?.disconnect(); await mongo.stop(); });
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { User, ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { Vault } = await import('../src/models/vault.model.ts');
  const { Diary } = await import('../src/models/diary.model.ts');
  const { Entry } = await import('../src/models/entry.model.ts');
  const { Attachment, attachmentKey } = await import('../src/models/attachment.model.ts');
  const { setTestEmailTransport, drainTestEmailTasks } = await import('../src/services/account-email.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase(); await ensureUserIndexes(); await initializeAuth();
  const mail = [];
  setTestEmailTransport(async (message) => { mail.push(message); });
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  server = await new Promise((resolve, reject) => {
    const s = createApp(store).listen(0, '127.0.0.1', () => resolve(s)); s.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '', csrf = '', id = '';
    return {
      get id() { return id; },
      async request(path, method = 'GET', body, expected = id, withCsrf = true) {
        const headers = { ...(cookie ? { Cookie: cookie } : {}), ...(withCsrf && csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(expected ? { 'X-Expected-Account': expected } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
        const res = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
        const next = res.headers.getSetCookie()[0]; if (next) cookie = next.split(';')[0];
        const contentType = res.headers.get('content-type') ?? '';
        return { status: res.status, data: res.status === 204 ? null : contentType.includes('application/json') ? await res.json() : (await res.text()) };
      },
      async init() { csrf = (await this.request('/auth/csrf')).data.csrfToken; },
      async register(email, password) {
        await this.init();
        const r = await this.request('/auth/register', 'POST', { fullName: 'Synthetic Reader', email, password, confirmPassword: password });
        assert.equal(r.status, 201); id = r.data.user.id; await this.init();
      },
      async login(email, password) {
        await this.init();
        const r = await this.request('/auth/login', 'POST', { email, password });
        assert.equal(r.status, 200); id = r.data.user.id; await this.init();
      },
    };
  }
  const token = (message) => new URL(message.text.match(/https?:\/\/\S+/)[0]).hash.slice(1);
  const linkToken = (message) => new URLSearchParams(token(message)).get('token');
  const secret = () => randomBytes(24).toString('base64url');
  const password = secret(), changed = secret(), reset = secret();
  const a = client(), b = client(), other = client(), guest = client();
  await a.register('account-a@example.test', password);
  const verify = linkToken(mail.at(-1));
  await b.register('account-b@example.test', password);
  await guest.init();
  const encoded = (n) => randomBytes(n).toString('base64url');
  const envelope = { encryptionVersion: 1, kdfAlgorithm: 'argon2id',
    kdfParameters: { memoryKiB: 65536, iterations: 3, parallelism: 1 }, salt: encoded(16),
    encryptedMasterKey: encoded(48), masterKeyIV: encoded(12), recoveryEncryptedMasterKey: encoded(48), recoveryIV: encoded(12) };

  await t.test('verification is hashed, expiring, single use, and email changes require proof', async () => {
    const stored = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(a.id) });
    assert.ok(stored.verificationToken.hash !== verify.split('.')[1]);
    await User.updateOne({ _id: a.id }, { $set: { 'verificationToken.expiresAt': new Date(0) } });
    assert.equal((await guest.request('/account/verify-email', 'POST', { token: verify })).status, 400);
    assert.equal((await a.request('/account/resend-verification', 'POST')).data.delivery, 'sent');
    const fresh = linkToken(mail.at(-1));
    assert.equal((await guest.request('/account/verify-email', 'POST', { token: fresh })).status, 200);
    assert.equal((await guest.request('/account/verify-email', 'POST', { token: fresh })).status, 400);
    assert.equal((await a.request('/account/change-email', 'POST', { email: 'new-a@example.test', currentPassword: password })).data.delivery, 'sent');
    const change = linkToken(mail.at(-1));
    assert.equal((await a.request('/account')).data.profile.email, 'account-a@example.test');
    assert.equal((await guest.request('/account/verify-email?change=1', 'POST', { token: change })).status, 200);
    assert.equal((await a.request('/account')).data.profile.email, 'new-a@example.test');
    assert.equal((await guest.request('/account/verify-email?change=1', 'POST', { token: change })).status, 400);
  });
  await t.test('profile and preferences require CSRF and the expected owner', async () => {
    const cipher = { version: 1, iv: encoded(12), ciphertext: encoded(180) };
    assert.equal((await a.request('/account/profile', 'PATCH', { fullName: 'Updated', profileCipher: cipher }, a.id, false)).status, 403);
    assert.equal((await a.request('/account/profile', 'PATCH', { fullName: 'Updated', profileCipher: cipher }, b.id)).status, 409);
    assert.equal((await a.request('/account/profile', 'PATCH', { fullName: 'Updated', profileCipher: cipher })).status, 200);
    assert.equal((await a.request('/account')).data.profile.fullName, 'Updated');
    assert.equal((await b.request('/account')).data.profile.cipher, null);
    const p = (await a.request('/account')).data.preferences;
    assert.equal(p.autoLockMinutes, 10);
    assert.equal((await a.request('/account/preferences', 'PUT', { ...p, autoLockMinutes: 5 })).status, 200);
    assert.equal((await a.request('/account/preferences', 'PUT', { ...p, autoLockMinutes: 2 })).status, 400);
    assert.equal((await b.request('/account')).data.preferences.autoLockMinutes, 10);
  });
  await t.test('device revocation and password changes invalidate other sessions', async () => {
    await other.login('new-a@example.test', password);
    const sessions = (await a.request('/account/sessions')).data.sessions;
    assert.equal(sessions.length, 2); assert.equal(sessions.filter((s) => s.current).length, 1);
    assert.ok(sessions.every((s) => !('sessionId' in s) && !('cookie' in s)));
    const remote = sessions.find((s) => !s.current);
    assert.equal((await b.request('/account/sessions/revoke', 'POST', { scope: 'one', handle: remote.handle })).status, 404);
    assert.equal((await a.request('/account/sessions/revoke', 'POST', { scope: 'one', handle: remote.handle })).status, 200);
    assert.equal((await other.request('/auth/me')).status, 401);
    await other.login('new-a@example.test', password);
    assert.equal((await a.request('/account/sessions/revoke', 'POST', { scope: 'others' })).status, 200);
    assert.equal((await other.request('/auth/me')).status, 401);
    assert.equal((await a.request('/vault/setup', 'POST', envelope)).status, 201);
    assert.equal((await a.request('/account/change-password', 'POST', { currentPassword: password, password: changed, confirmPassword: changed })).status, 200);
    assert.equal((await a.request('/auth/me')).status, 200);
    await other.login('new-a@example.test', changed);
  });
  await t.test('reset is generic, single-use and leaves the vault intact', async () => {
    const before = await Vault.findOne({ userId: a.id }).lean();
    const unknown = await guest.request('/account/forgot-password', 'POST', { email: 'unknown@example.test' });
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    setTestEmailTransport(async (message) => { await gate; mail.push(message); });
    try {
      const timeout = new Promise((resolve) => { const timer = setTimeout(() => resolve(null), 3000); timer.unref(); });
      const known = await Promise.race([guest.request('/account/forgot-password', 'POST', { email: 'new-a@example.test' }), timeout]);
      assert.ok(known, 'The public response must not wait for email delivery.');
      assert.deepEqual(unknown.data, known.data);
    } finally {
      release(); await drainTestEmailTasks();
      setTestEmailTransport(async (message) => { mail.push(message); });
    }
    const link = linkToken(mail.at(-1));
    const stored = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(a.id) });
    assert.ok(stored.resetToken.hash !== link.split('.')[1]);
    assert.equal((await guest.request('/account/reset-password', 'POST', { token: link, password: reset, confirmPassword: reset })).status, 200);
    assert.equal((await guest.request('/account/reset-password', 'POST', { token: link, password: reset, confirmPassword: reset })).status, 400);
    assert.equal((await a.request('/auth/me')).status, 401);
    assert.equal((await other.request('/auth/me')).status, 401);
    const after = await Vault.findOne({ userId: a.id }).lean();
    assert.ok(JSON.stringify(before) === JSON.stringify(after), 'Password reset must preserve the vault envelope.');
    await a.login('new-a@example.test', reset);
  });
  const diaryId = randomUUID(), entryId = randomUUID(), attachmentId = randomUUID();
  await t.test('storage counts ciphertext and cleanup cannot remove linked or foreign data', async () => {
    await Diary.create({ ownerId: a.id, diaryId, encryptedMetadata: encoded(32), iv: encoded(12), encryptionVersion: 1, revision: 1 });
    await Entry.create({ ownerId: a.id, diaryId, entryId, encryptedPayload: encoded(40), iv: encoded(12), encryptionVersion: 1, revision: 1 });
    const item = { _id: attachmentKey(a.id, diaryId, entryId, attachmentId), ownerId: a.id, diaryId, entryId, attachmentId,
      encryptedData: Buffer.alloc(50), encryptedThumbnail: Buffer.alloc(25), iv: encoded(12), thumbnailIv: encoded(12),
      encryptionVersion: 1, linked: false, abandonedAt: new Date(0) };
    await Attachment.create(item);
    const usage = (await a.request('/account/storage')).data;
    assert.equal(usage.diaries, 1); assert.equal(usage.entries, 1); assert.equal(usage.photographs, 1);
    assert.equal(usage.attachmentBytes, 75 + 32);
    assert.equal(usage.totalBytes, usage.entryBytes + usage.attachmentBytes + usage.otherBytes);
    const cleanup = { diaryId, entryId, attachmentId, confirmed: true };
    assert.equal((await b.request('/account/cleanup-attachment', 'POST', cleanup)).status, 409);
    await Attachment.updateOne({ _id: item._id }, { $set: { linked: true } });
    assert.equal((await a.request('/account/cleanup-attachment', 'POST', cleanup)).status, 409);
    await Attachment.updateOne({ _id: item._id }, { $set: { linked: false } });
    assert.equal((await a.request('/account/cleanup-attachment', 'POST', cleanup)).status, 200);
    await a.request('/account/backup-completed', 'POST');
    assert.ok((await a.request('/account')).data.profile.lastBackupAt);
  });
  await t.test('deletion requires reauthentication, drains writes, resumes and leaves other owners intact', async () => {
    const otherDiary = randomUUID();
    await Diary.create({ ownerId: b.id, diaryId: otherDiary, encryptedMetadata: encoded(32), iv: encoded(12), encryptionVersion: 1, revision: 1 });
    assert.equal((await a.request('/account/delete', 'POST', { confirmation: 'DELETE MY ACCOUNT' })).status, 403);
    assert.equal((await a.request('/account/reauth', 'POST', { currentPassword: reset })).status, 200);
    assert.equal((await a.request('/account/delete', 'POST', { confirmation: 'delete my account' })).status, 400);
    await User.updateOne({ _id: a.id }, { $set: { writeLeases: [{ id: randomUUID(), expiresAt: new Date(Date.now() + 60_000) }] } });
    assert.equal((await a.request('/account/delete', 'POST', { confirmation: 'DELETE MY ACCOUNT' })).status, 409);
    assert.equal((await a.request('/account')).status, 401);
    await User.updateOne({ _id: a.id }, { $set: { writeLeases: [] } });
    assert.equal((await a.request('/account/delete', 'POST', { confirmation: 'DELETE MY ACCOUNT' })).status, 200);
    assert.equal(await User.countDocuments({ _id: a.id }), 0);
    assert.equal(await Diary.countDocuments({ ownerId: a.id }), 0);
    assert.equal(await Entry.countDocuments({ ownerId: a.id }), 0);
    assert.equal(await Attachment.countDocuments({ ownerId: a.id }), 0);
    assert.equal(await Vault.countDocuments({ userId: a.id }), 0);
    assert.equal(await Diary.countDocuments({ ownerId: b.id, diaryId: otherDiary }), 1);
    assert.equal((await b.request('/auth/me')).status, 200);
  });
  await t.test('logout remains available when the general API quota is exhausted', async () => {
    let limited = false;
    for (let i = 0; i < 110; i++) {
      if ((await guest.request('/account')).status === 429) { limited = true; break; }
    }
    assert.ok(limited);
    assert.equal((await b.request('/auth/csrf')).status, 200);
    assert.equal((await b.request('/auth/logout', 'POST')).status, 204);
  });
});
