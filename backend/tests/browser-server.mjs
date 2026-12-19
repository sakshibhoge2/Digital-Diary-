// A disposable, isolated browser preview. It never uses backend/.env credentials.
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServer, request as proxyRequest } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
const uri = mongo.getUri();
if (new URL(uri).hostname !== '127.0.0.1') throw new Error('Test MongoDB must be loopback');
Object.assign(process.env, {
  NODE_ENV: 'test', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '', TRUST_PROXY_HOPS: '0',
  SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'http://localhost:5174',
});

let server, preview, mongoose, temporaryDirectory;
async function stop() {
  if (preview) await new Promise((resolve) => preview.close(resolve));
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose) await mongoose.disconnect();
  await mongo.stop();
  if (temporaryDirectory && relative(tmpdir(), temporaryDirectory).startsWith('deardiary-preview-')) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
try {
  const { connectDatabase } = await import('../src/config/database.ts');
  mongoose = (await import('mongoose')).default;
  const { ensureUserIndexes } = await import('../src/models/user.model.ts');
  const { ensureVaultIndexes } = await import('../src/models/vault.model.ts');
  const { ensureDiaryIndexes } = await import('../src/models/diary.model.ts');
  const { ensureEntryIndexes } = await import('../src/models/entry.model.ts');
  const { initializeAuth } = await import('../src/services/auth.service.ts');
  const { createApp } = await import('../src/app.ts');
  const { default: MongoStore } = await import('connect-mongo');
  await connectDatabase();
  await ensureUserIndexes();
  await ensureVaultIndexes();
  await ensureDiaryIndexes();
  await ensureEntryIndexes();
  await initializeAuth();
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: 'DearDiary', collectionName: 'sessions' });
  server = await new Promise((resolve, reject) => {
    const listener = createApp(store).listen(0, 'localhost', () => resolve(listener));
    listener.once('error', reject);
  });
  const root = fileURLToPath(new URL('../../', import.meta.url));
  temporaryDirectory = await mkdtemp(join(tmpdir(), 'deardiary-preview-'));
  const { build } = await import('vite');
  await build({ root, logLevel: 'error', build: { outDir: temporaryDirectory, emptyOutDir: true } });
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
  preview = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        const upstream = proxyRequest({ hostname: 'localhost', port: server.address().port, path: req.url,
          method: req.method, headers: req.headers }, (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        });
        upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        req.pipe(upstream);
        return;
      }
      let file = resolve(temporaryDirectory, `.${pathname}`);
      const rel = relative(temporaryDirectory, file);
      if (rel.startsWith('..') || rel.includes(':')) { res.writeHead(403).end(); return; }
      if (!extname(file)) file = join(temporaryDirectory, 'index.html');
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  const smoke = process.argv.includes('--smoke');
  await new Promise((resolve, reject) => { preview.once('error', reject); preview.listen(smoke ? 0 : 5174, 'localhost', resolve); });
  if (smoke) {
    const origin = 'http://localhost:' + preview.address().port;
    for (const path of ['/', '/login', '/settings', '/account/forgot']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /<div id="root">/);
    }
    for (const path of ['/api/health', '/api/health/ready', '/api/auth/csrf']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /application\/json/);
    }
    assert.equal((await fetch(origin + '/api/account')).status, 401);
    await stop();
    console.info('Isolated production preview and API routing passed.');
  } else {
    console.info('Isolated browser preview available at http://localhost:5174');
    const shutdown = async () => { await stop(); process.exit(0); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }
} catch {
  await stop();
  console.error('Unable to start the isolated browser preview.');
  process.exitCode = 1;
}
