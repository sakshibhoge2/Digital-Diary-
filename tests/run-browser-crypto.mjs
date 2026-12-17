import { chromium } from 'playwright-core';

// A fresh, temporary browser context. Never use the user's Chrome profile.
let server;
let browser;
try {
  let base = process.env.BROWSER_TEST_URL || 'http://127.0.0.1:5173';
  const isPreview = async () => {
    try {
      const response = await fetch(base + '/tests/crypto-browser.html');
      return response.ok && (await response.text()).includes('Dear Diary browser cryptography tests');
    } catch { return false; }
  };
  if (process.env.BROWSER_TEST_URL) {
    if (!(await isPreview())) throw new Error('The requested preview is unavailable.');
  } else {
    const { createServer } = await import('vite');
    server = await createServer({ cacheDir: 'node_modules/.vite-crypto-test',
      server: { host: '127.0.0.1', port: 5199, strictPort: true, hmr: false } });
    await server.listen();
    base = 'http://127.0.0.1:5199';
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  let unexpectedRequest = false;
  page.on('request', (request) => {
    if (request.method() !== 'GET' || !request.url().startsWith(base + '/')) unexpectedRequest = true;
  });
  await page.goto(base + '/tests/crypto-browser.html');
  await page.waitForFunction(() => document.body.textContent?.includes('browser cryptography tests passed') ||
    document.body.textContent?.includes('Browser tests failed'), undefined, { timeout: 120000 });
  const summary = await page.locator('body > p').last().textContent();
  const results = await page.locator('#results li').allTextContents();
  for (const result of results) console.info(result);
  if (summary !== 'All browser cryptography tests passed.' || unexpectedRequest) throw new Error('Browser cryptography test failed.');
  console.info(summary);
  await context.close();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Browser cryptography test failed.');
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
}
