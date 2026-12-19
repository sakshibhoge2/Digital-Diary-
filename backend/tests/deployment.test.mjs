import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

test('Vercel handler and shared rate counters use isolated MongoDB', async (t) => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  const uri = mongo.getUri();
  assert.equal(new URL(uri).hostname, '127.0.0.1');
  Object.assign(process.env, {
    VERCEL: '', VERCEL_ENV: 'preview', NODE_ENV: 'development', MONGODB_URI: uri, MONGODB_DNS_SERVERS: '',
    SESSION_SECRET: randomBytes(48).toString('base64url'), CLIENT_URL: 'https://diary.example.test',
    TRUST_PROXY_HOPS: '1',
  });
  let server, mongoose, authenticatedCookie;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose?.disconnect();
    await mongo.stop();
  });
  const { default: handler } = await import('../../api/dispatch.js');
  const { getServerlessApp } = await import('../dist/serverless.js');
  const { initializeRuntime } = await import('../dist/runtime.js');
  mongoose = (await import('mongoose')).default;
  await assert.rejects(getServerlessApp(), { code: 'DATABASE_INDEX_MISSING' }, 'Missing indexes must fail closed');
  assert.equal((await mongoose.connection.db.listCollections().toArray()).length, 0);
  // Provision the disposable fixture as an existing local installation would.
  await initializeRuntime();
  await mongoose.connection.db.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0, background: true });
  const [first, second] = await Promise.all([getServerlessApp(), getServerlessApp()]);
  assert.equal(first, second, 'Concurrent cold starts share initialization');
  assert.equal(mongoose.connection.db.databaseName, 'DearDiary');
  server = await new Promise((resolve, reject) => {
    const listener = createServer((req, res) => {
      // Vercel's Node helpers install an own query getter using the incoming URL.
      const incomingUrl = req.url;
      Object.defineProperty(req, 'query', { configurable: true, enumerable: true,
        get: () => Object.fromEntries(new URL(incomingUrl, 'http://localhost').searchParams) });
      return handler(req, res);
    }).listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  await t.test('health, readiness, CSRF and unknown API paths return JSON', async () => {
    for (const path of ['/api/health', '/api/health/ready', '/api/auth/csrf', '/api/missing',
      '/api/dispatch?ddPath=health%2Fready', '/api/dispatch?ddPath=auth%2Fcsrf',
      '/api/dispatch?ddPath=missing', '/api/dispatch?ddPath=health&ddPath=auth']) {
      const response = await fetch(base + path, { headers: { 'X-Forwarded-Proto': 'https' } });
      assert.equal(response.status, path.includes('missing') || path.includes('&ddPath') ? 404 : 200);
      assert.match(response.headers.get('content-type'), /application\/json/);
      if (path === '/api/auth/csrf') {
        assert.ok((await response.json()).csrfToken);
        const cookie = response.headers.getSetCookie()[0];
        assert.ok(/HttpOnly/i.test(cookie) && /Secure/i.test(cookie) && /SameSite=Lax/i.test(cookie));
      }
    }
  });
  await t.test('rewritten paths preserve CSRF, sessions and query parameters', async () => {
    let cookie = '';
    async function request(path, options = {}) {
      const response = await fetch(base + '/api/dispatch?ddPath=' + path, {
        ...options, headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://diary.example.test',
          ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
      });
      const next = response.headers.getSetCookie()[0];
      if (next) cookie = next.split(';')[0];
      return { status: response.status, body: await response.json() };
    }
    const csrf = await request('auth%2Fcsrf');
    const password = randomBytes(32).toString('base64url');
    const registration = await request('auth%2Fregister', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.body.csrfToken },
      body: JSON.stringify({ fullName: 'Synthetic Reader', email: 'deployment@example.test', password, confirmPassword: password }),
    });
    assert.equal(registration.status, 201);
    authenticatedCookie = cookie;
    assert.equal((await request('auth%2Fme')).status, 200);
    const shelf = await request('diaries&limit=2');
    assert.equal(shelf.status, 200);
    assert.deepEqual(shelf.body, { diaries: [], nextCursor: null });
    const original = await fetch(base + '/api/diaries?ddPath=diaries&limit=2', {
      headers: { Cookie: cookie, 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(original.status, 200);
    await original.json();
  });
  await t.test('concurrent probes share recovery and sessions survive a replaced client', async () => {
    const { ensureDatabaseConnection, trackDatabaseRequest, waitForIdleRequests } = await import('../dist/config/database.js');
    const originalClient = mongoose.connection.getClient();
    const db = mongoose.connection.db;
    const command = db.command.bind(db);
    let probes = 0;
    db.command = async (commandDoc, ...args) => {
      if (commandDoc.ping) {
        probes++;
        if (probes === 1) throw Object.assign(new Error('Transient probe failure'), { name: 'MongoNetworkError' });
      }
      return command(commandDoc, ...args);
    };
    try {
      await Promise.all(Array.from({ length: 12 }, () => ensureDatabaseConnection()));
      assert.equal(probes, 2, 'Concurrent callers share one retry sequence');
      assert.equal(mongoose.connection.getClient(), originalClient, 'A recovered driver is reused');
    } finally { db.command = command; }

    let secondProbe;
    const secondProbeStarted = new Promise((resolve) => { secondProbe = resolve; });
    let staleProbes = 0;
    db.command = async (commandDoc, ...args) => {
      if (commandDoc.ping) {
        if (++staleProbes === 2) secondProbe();
        throw Object.assign(new Error('Stale pool'), { name: 'MongoNetworkError' });
      }
      return command(commandDoc, ...args);
    };
    const responseInFlight = new EventEmitter();
    trackDatabaseRequest(responseInFlight);
    try {
      const recovering = Promise.all(Array.from({ length: 12 }, () => getServerlessApp()));
      await secondProbeStarted;
      assert.equal(mongoose.connection.getClient(), originalClient, 'Active requests keep their client');
      responseInFlight.emit('finish');
      await recovering;
    }
    finally { db.command = command; }
    assert.notEqual(mongoose.connection.getClient(), originalClient, 'A persistently stale pool is replaced');
    const recovered = await fetch(base + '/api/dispatch?ddPath=diaries', {
      headers: { Cookie: authenticatedCookie, 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(recovered.status, 200, 'The session store follows the replacement client');
    await recovered.json();
    await waitForIdleRequests();

    // A failed connection attempt must not poison the next invocation.
    await mongoose.disconnect();
    const connect = mongoose.connect;
    let attempts = 0;
    mongoose.connect = async () => {
      attempts++;
      throw Object.assign(new Error('Simulated network failure'), { name: 'MongoNetworkError' });
    };
    try {
      await assert.rejects(ensureDatabaseConnection(), { code: 'DATABASE_UNAVAILABLE' });
      assert.equal(attempts, 3, 'Retries are bounded');
    } finally { mongoose.connect = connect; }
    const apps = await Promise.all(Array.from({ length: 12 }, () => getServerlessApp()));
    assert.ok(apps.every((app) => app === apps[0]));
    assert.notEqual(mongoose.connection.getClient(), originalClient);
    assert.notEqual(apps[0], first, 'The session store follows the replacement client');
    const shelf = await fetch(base + '/api/dispatch?ddPath=diaries', {
      headers: { Cookie: authenticatedCookie, 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(shelf.status, 200);
    assert.deepEqual(await shelf.json(), { diaries: [], nextCursor: null });
  });
  await t.test('counters are atomic across instances and expire independently', async () => {
    const { MongoRateLimitStore } = await import('../dist/config/rate-limit-store.js');
    const a = new MongoRateLimitStore('test'), b = new MongoRateLimitStore('test');
    const other = new MongoRateLimitStore('other');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).increment('client')));
    assert.deepEqual(results.map((r) => r.totalHits).sort((x, y) => x - y), Array.from({ length: 12 }, (_, i) => i + 1));
    assert.equal((await other.increment('client')).totalHits, 1);
    await a.decrement('client');
    assert.equal((await b.increment('client')).totalHits, 12);
    await mongoose.connection.db.collection('sessions').updateMany(
      { _id: { $regex: '^rate:test:' } }, { $set: { expires: new Date(0) } },
    );
    assert.equal((await b.increment('client')).totalHits, 1);
    await a.resetKey('client');
    assert.equal((await b.increment('client')).totalHits, 1);
  });
});
