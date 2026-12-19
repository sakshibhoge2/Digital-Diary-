import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

// Run against `vercel build` output. All database traffic stays on loopback.
const output = resolve(process.argv[2] || '.vercel/output');
const config = JSON.parse(await readFile(resolve(output, 'config.json'), 'utf8'));
const routes = config.routes.filter((route) => route.src && route.dest);
function destination(pathname) {
  for (const route of routes) {
    const match = new RegExp(route.src).exec(pathname);
    if (match) return route.dest.replace(/\$(\d+)/g, (_, index) => match[Number(index)] || '');
  }
  return null;
}

for (const path of ['/login', '/register', '/privacy', '/terms', '/help', '/about', '/bookshelf', '/settings', '/account/forgot', '/account/action',
  '/account/delete', '/account/deleted', '/vault/setup', '/vault/unlock', '/vault/recover', '/diary/example']) {
  assert.ok(destination(path)?.startsWith('/index.html'), `Missing SPA rewrite for ${path}`);
}
assert.ok((await readFile(resolve(output, 'static/index.html'), 'utf8')).includes('<div id="root">'));
for (const asset of ['favicon.svg', 'robots.txt', '404.html']) await readFile(resolve(output, 'static', asset));
const headerFor = (path, name) => config.routes.find((route) => route.src && route.headers?.[name] &&
  new RegExp(route.src).test(path))?.headers[name];
for (const path of ['/bookshelf', '/settings', '/vault/unlock', '/diary/example', '/account/forgot', '/api/health']) {
  assert.equal(headerFor(path, 'X-Robots-Tag'), 'noindex, nofollow', `Missing indexing protection for ${path}`);
}
assert.equal(headerFor('/privacy', 'X-Robots-Tag'), undefined);
for (const file of await readdir(resolve(output, 'static/assets'))) {
  if (file.endsWith('.js')) {
    assert.doesNotMatch(await readFile(resolve(output, 'static/assets', file), 'utf8'),
      /(?:localhost|127\.0\.0\.1):5000/, `Local API destination in ${file}`);
  }
}
for (const path of ['/api/health', '/api/health/ready', '/api/auth/csrf', '/api/account', '/api/account/email-status', '/api/account/sessions', '/api/account/forgot-password', '/api/restores', '/api/restores/example/complete', '/api/diaries/example/entries',
  '/api/diaries/example/entries/example/attachments/example/thumbnail']) {
  assert.ok(destination(path)?.startsWith('/api/dispatch?'), `Missing API rewrite for ${path}`);
}

const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
let server, mongoose;
try {
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, {
    VERCEL: '', VERCEL_ENV: '', NODE_ENV: 'production', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5173',
    TRUST_PROXY_HOPS: '1', RESEND_API_KEY: '', EMAIL_FROM: '', DOTENV_CONFIG_PATH: resolve(output, 'no-env-file'),
  });
  const handlerPath = resolve(output, 'functions/api/dispatch.func/api/dispatch.js');
  const { default: handler } = await import(pathToFileURL(handlerPath).href);
  mongoose = (await import(pathToFileURL(resolve(output, 'functions/api/dispatch.func/node_modules/mongoose/index.js')).href)).default;
  const { initializeRuntime } = await import(pathToFileURL(resolve(output, 'functions/api/dispatch.func/backend/dist/runtime.js')).href);
  // Only the disposable test database is initialized here.
  await initializeRuntime();
  await mongoose.connection.db.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0, background: true });
  server = await new Promise((resolveServer, reject) => {
    const listener = createServer((req, res) => {
      const original = new URL(req.url, 'http://localhost');
      const target = destination(original.pathname);
      if (!target?.startsWith('/api/dispatch?')) { res.writeHead(404).end(); return; }
      const rewritten = new URL(target, 'http://localhost');
      for (const [key, value] of original.searchParams) rewritten.searchParams.append(key, value);
      req.url = rewritten.pathname + rewritten.search;
      void handler(req, res);
    }).listen(0, '127.0.0.1', () => resolveServer(listener));
    listener.once('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  async function request(path, options = {}) {
    const response = await fetch(base + path, { ...options, headers: {
      'X-Forwarded-Proto': 'https', Origin: 'https://digital-diary-five-sandy.vercel.app',
      ...(cookie ? { Cookie: cookie } : {}), ...options.headers,
    } });
    const next = response.headers.getSetCookie()[0];
    if (next) cookie = next.split(';')[0];
    assert.match(response.headers.get('content-type'), /application\/json/);
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await request('/api/health')).status, 200);
  assert.equal((await request('/api/health/ready')).body.database, 'connected');
  assert.equal((await request('/api/missing')).status, 404);
  const csrf = await request('/api/auth/csrf');
  const password = randomBytes(32).toString('base64url');
  const registration = await request('/api/auth/register', { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': csrf.body.csrfToken,
  }, body: JSON.stringify({ fullName: 'Synthetic Reader', email: 'artifact@example.test', password, confirmPassword: password }) });
  assert.equal(registration.status, 201);
  assert.equal((await request('/api/auth/me')).status, 200);
  assert.equal((await request('/api/diaries?limit=2')).status, 200);
  const token = (await request('/api/auth/csrf')).body.csrfToken;
  const account = registration.body.user.id, diary = randomUUID(), entry = randomUUID(), attachment = randomUUID();
  const settings = await request('/api/account');
  assert.equal(settings.status, 200); assert.equal(settings.body.preferences.autoLockMinutes, 10);
  assert.equal((await request('/api/account/sessions')).body.sessions.length, 1);
  const envelope = () => ({ encryptedPayload: randomBytes(64).toString('base64url'),
    iv: randomBytes(12).toString('base64url'), encryptionVersion: 1 });
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': token, 'X-Expected-Account': account };
  assert.deepEqual((await request('/api/account/email-status')).body, { emailConfigured: false });
  const reset = await request('/api/account/forgot-password', { method: 'POST', headers,
    body: JSON.stringify({ email: 'artifact@example.test' }) });
  assert.equal(reset.status, 503);
  assert.equal(reset.body.error.code, 'EMAIL_DELIVERY_UNAVAILABLE');
  const metadata = envelope();
  assert.equal((await request('/api/diaries', { method: 'POST', headers,
    body: JSON.stringify({ diaryId: diary, encryptedMetadata: metadata.encryptedPayload, iv: metadata.iv, encryptionVersion: 1 }) })).status, 201);
  const path = '/api/diaries/' + diary + '/entries/' + entry + '/attachments';
  const full = randomBytes(512), thumb = randomBytes(64), prefix = Buffer.alloc(4); prefix.writeUInt32BE(full.length);
  const upload = await fetch(base + path, { method: 'POST', headers: {
    ...headers, 'Content-Type': 'application/octet-stream', 'X-Forwarded-Proto': 'https',
    Origin: 'https://digital-diary-five-sandy.vercel.app', Cookie: cookie, 'X-Attachment-Id': attachment,
    'X-Photo-IV': randomBytes(12).toString('base64url'), 'X-Thumbnail-IV': randomBytes(12).toString('base64url'),
    'X-Encryption-Version': '1',
  }, body: Buffer.concat([prefix, full, thumb]) });
  assert.equal(upload.status, 201);
  const download = await fetch(base + path + '/' + attachment + '/thumbnail', { headers: {
    'X-Forwarded-Proto': 'https', Origin: 'https://digital-diary-five-sandy.vercel.app', Cookie: cookie,
  } });
  assert.equal(download.status, 200); assert.deepEqual(Buffer.from(await download.arrayBuffer()), thumb);
  assert.equal((await request('/api/diaries/' + diary + '/entries', { method: 'POST', headers,
    body: JSON.stringify({ entryId: entry, ...envelope(), attachmentIds: [attachment] }) })).status, 201);
  const stagedMetadata = envelope(), restoreId = randomBytes(32).toString('hex');
  const staged = await request('/api/restores', { method: 'POST', headers, body: JSON.stringify({ restoreId,
    encryptedMetadata: stagedMetadata.encryptedPayload, iv: stagedMetadata.iv, encryptionVersion: 1,
    entryCount: 0, attachmentCount: 0 }) });
  assert.equal(staged.status, 200); assert.equal(staged.body.state, 'staging');
  const restored = staged.body.diaryId;
  assert.equal((await request('/api/diaries/' + restored)).status, 404);
  assert.equal((await request('/api/restores/' + restored + '/complete', { method: 'POST', headers,
    body: '{}' })).body.state, 'complete');
  assert.equal((await request('/api/diaries/' + restored)).status, 200);
  console.info('Vercel build routes and bundled API passed isolated checks.');
} finally {
  if (server) await new Promise((done) => server.close(done));
  await mongoose?.disconnect();
  await mongo.stop();
}
