import { preview } from 'vite';
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';

// Measures the built landing experience on loopback without contacting an API.
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
const address = server.httpServer.address();
const origin = 'http://127.0.0.1:' + address.port;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: 'networkidle', timeout: 60000 });
    await page.locator('canvas').first().waitFor({ timeout: 60000 });
    await page.waitForLoadState('networkidle');
    const result = await page.evaluate(() => ({
      readyMs: Math.round(performance.now()),
      scripts: performance.getEntriesByType('resource').map((entry) => entry.name)
        .filter((url) => new URL(url).origin === location.origin && /\.js$/.test(new URL(url).pathname)),
    }));
    const paths = [...new Set(result.scripts.map((url) => new URL(url).pathname))];
    let gzipBytes = 0;
    for (const path of paths) gzipBytes += gzipSync(await readFile(resolve('dist', '.' + path))).length;
    samples.push({ readyMs: result.readyMs, jsFiles: paths.length, jsGzipKiB: Math.round(gzipBytes / 1024) });
    await context.close();
  }
  console.info(JSON.stringify(samples));
} finally {
  await browser?.close();
  await new Promise((done) => server.httpServer.close(done));
}
