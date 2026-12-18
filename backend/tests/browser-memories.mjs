import assert from 'node:assert/strict';

// Called only by the isolated loopback browser harness.
export async function verifyMemories({ page, context, Entry, diaryId, first, resultsDir, bodies, urls, secrets, setStep }) {
  const title = 'Synthetic monsoon memory', text = 'पावसाची आठवण आणि garden letters.';
  const ribbon = 'Synthetic ribbon', caption = 'Synthetic garden caption';
  secrets.push(title, text, ribbon, caption, 'पावसाची');
  const turnFinished = async () => {
    await page.locator('.writing-turn:not(.writing-turn--idle)').waitFor({ state: 'hidden', timeout: 30000 });
  };
  const memoryView = async (name) => {
    await page.getByRole('navigation', { name: 'Diary memory navigation' }).getByRole('button', { name, exact: true }).click();
    await page.locator('.memory-pages').waitFor(); await turnFinished();
  };
  const saved = async () => {
    await page.keyboard.press('Control+s');
    await page.getByText('Saved', { exact: true }).waitFor({ timeout: 30000 });
  };
  const shot = (name) => page.screenshot({ path: resultsDir + '/memory-' + name + '.png' });

  setStep('creating a pre-metadata entry and encrypted photograph');
  await page.setViewportSize({ width: 1536, height: 864 });
  await page.getByLabel('Entry date').fill('2024-02-29');
  await page.getByLabel('Entry title').fill(title);
  await page.locator('.tiptap').click(); await page.keyboard.insertText(text);
  await saved();
  await page.getByRole('button', { name: 'Photos', exact: true }).click();
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#deb587'; ctx.fillRect(0, 0, 600, 400);
    ctx.fillStyle = '#63795a'; ctx.fillRect(0, 230, 600, 170);
    ctx.fillStyle = '#ebc868'; ctx.beginPath(); ctx.arc(430, 105, 45, 0, Math.PI * 2); ctx.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'synthetic-memory.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await page.locator('.photo-art').first().waitFor();
  await page.getByLabel('Caption', { exact: true }).fill(caption); await saved();
  await page.getByRole('button', { name: 'Type', exact: true }).click();
  await page.locator('.tiptap').click();
  await page.keyboard.insertText(' A longer page of synthetic writing. '.repeat(85));
  await saved();
  await page.locator('.tiptap').press('Control+Home');
  await page.waitForFunction(() => document.querySelector('.writing-pages span')?.textContent.includes('Pages 1–2'));
  await turnFinished();
  await page.getByRole('button', { name: 'Next pages' }).click(); await turnFinished();
  assert.match(await page.locator('.writing-pages span').textContent(), /Pages 3–4/);

  setStep('selecting moods, weather and a content-anchored ribbon');
  await page.getByRole('button', { name: 'Memory details' }).click();
  await page.getByRole('heading', { name: 'Memory details' }).waitFor(); await turnFinished();
  await page.getByRole('button', { name: 'Happy', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Happy', exact: true }).getAttribute('aria-pressed'), 'true');
  await shot('moods');
  await page.getByRole('button', { name: 'Content', exact: true }).click();
  await page.getByRole('button', { name: 'Remove mood' }).click();
  assert.equal(await page.getByRole('button', { name: 'Content', exact: true }).getAttribute('aria-pressed'), 'false');
  await page.getByRole('button', { name: 'Happy', exact: true }).click();
  await page.getByRole('button', { name: 'Rainy', exact: true }).click();
  await shot('weather');
  await page.getByRole('button', { name: 'Mark as favourite' }).click();
  await page.getByLabel('New bookmark name').fill(ribbon);
  await page.getByLabel('New ribbon colour').selectOption('sage-green');
  await page.getByRole('button', { name: 'Add ribbon' }).click();
  await page.getByLabel('Bookmark name', { exact: true }).fill(ribbon + ' renamed');
  await page.getByLabel('Bookmark name', { exact: true }).press('Tab');
  await page.getByLabel('Ribbon colour', { exact: true }).selectOption('lavender');
  await page.getByLabel('New bookmark name').scrollIntoViewIfNeeded();
  await shot('ribbons'); await saved();
  await memoryView('Bookmarks');
  await page.getByRole('button', { name: /Synthetic ribbon renamed/ }).click();
  await page.locator('.tiptap').waitFor(); await turnFinished();
  assert.match(await page.locator('.writing-pages span').textContent(), /Pages 3–4/);
  assert.equal(await page.getByRole('button', { name: /Bookmark: Synthetic ribbon renamed/ }).count(), 1);
  await shot('ribbon-on-page');

  setStep('checking calendar dates and earlier encrypted memories');
  await page.getByRole('button', { name: 'New entry', exact: true }).click();
  await page.getByLabel('Entry date').fill('2028-02-29');
  await page.getByLabel('Entry title').fill('Synthetic leap-day return');
  await page.locator('.tiptap').click(); await page.keyboard.insertText('A new synthetic leap day.');
  await saved();
  await page.evaluate(async () => {
    const source = performance.getEntriesByType('resource').find((entry) => /\/deps\/gsap\.js(?:\?|$)/.test(entry.name))?.name;
    if (!source) throw new Error('GSAP module unavailable');
    const { gsap } = await import(source), original = gsap.to;
    gsap.to = function (...args) {
      const tween = original.apply(gsap, args);
      if (args[1]?.duration === 1.05) {
        tween.pause().progress(.48); window.__memoryTurn = { tween, gsap, original };
      }
      return tween;
    };
  });
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.waitForFunction(() => !!window.__memoryTurn);
  await page.locator('.writing-stationary').waitFor();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await shot('calendar-turn');
  await page.evaluate(() => {
    const { tween, gsap, original } = window.__memoryTurn;
    gsap.to = original; tween.play(); delete window.__memoryTurn;
  });
  await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor(); await turnFinished();
  assert.equal(await page.getByLabel('Year').inputValue(), '2028');
  assert.equal(await page.getByLabel('Month', { exact: true }).inputValue(), '2');
  assert.equal(await page.locator('.calendar-day').count(), 29);
  await page.locator('.calendar-day[aria-pressed=true]').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.calendar-day[aria-pressed=true]').getAttribute('data-date'), '2028-02-28');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.calendar-day[aria-pressed=true]').getAttribute('data-date'), '2028-02-29');
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator('.memory-thumbnail').first().waitFor();
  await shot('calendar-desktop');
  for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.locator('.memory-leaf').count(), 2);
  }
  await page.setViewportSize({ width: 1536, height: 864 });
  await page.getByRole('button', { name: 'Previous month' }).click();
  assert.equal(await page.getByLabel('Month', { exact: true }).inputValue(), '1');
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'View memories' }).click(); await turnFinished();
  await page.locator('.memory-thumbnail').first().waitFor();
  await page.getByRole('heading', { name: title }).waitFor(); await shot('on-this-day');

  setStep('checking local multilingual search and the handwritten index');
  await memoryView('Search');
  await page.getByLabel('Search private memories').fill('पावसाची');
  await page.getByRole('button', { name: new RegExp(title) }).waitFor();
  await shot('search');
  await page.getByLabel('Search private memories').fill(caption);
  await page.getByRole('button', { name: new RegExp(title) }).waitFor();
  await memoryView('Favourites');
  await page.getByRole('button', { name: new RegExp(title) }).waitFor();
  await memoryView('Index'); await shot('index');
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByLabel('Entry title').waitFor(); await turnFinished();
  assert.equal(await page.getByLabel('Entry title').inputValue(), title);

  setStep('checking mobile calendar and writing');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor(); await turnFinished();
  assert.equal(await page.locator('.memory-leaf').count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot('calendar-mobile');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /View selected day/ }).click();
  await page.getByRole('button', { name: 'Open entry' }).first().waitFor();
  await page.getByRole('navigation', { name: 'Diary memory navigation' }).getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByLabel('Entry title').waitFor(); await turnFinished(); await shot('writing-mobile');

  setStep('checking encrypted offline recovery of memory metadata');
  await page.getByRole('button', { name: 'Memory details' }).click();
  await page.getByRole('heading', { name: 'Memory details' }).waitFor(); await turnFinished();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sad', exact: true }).click();
  await page.keyboard.press('Control+s'); await page.getByText('Offline', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Lock diary' }).click(); await page.waitForURL('**/vault/unlock');
  assert.equal(await page.locator('.memory-pages').count(), 0);
  await context.setOffline(false);
  await page.getByLabel('Diary passphrase', { exact: true }).fill(first);
  await page.getByRole('button', { name: 'Unlock diary' }).click(); await page.waitForURL('**/diary/*');
  await page.getByLabel('Entry title').waitFor();
  if (await page.getByLabel('Recover local draft').count()) await page.getByLabel('Recover local draft').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Memory details' }).click();
  await page.getByRole('button', { name: 'Sad', exact: true }).waitFor(); await turnFinished();
  assert.equal(await page.getByRole('button', { name: 'Sad', exact: true }).getAttribute('aria-pressed'), 'true');
  await saved();
  const rows = await Entry.find({ diaryId }).lean();
  assert.equal(rows.length, 2);
  const stored = JSON.stringify(rows);
  for (const secret of [title, text, ribbon, caption, '2024-02-29', '2028-02-29']) {
    assert.equal(stored.includes(secret), false);
    assert.equal([...bodies, ...urls].some((v) => v.includes(secret)), false);
  }
  const storage = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  assert.equal(secrets.some((secret) => storage.includes(secret)), false);
  console.info('Isolated calendar, memory, ribbon, search, mobile and encrypted recovery checks passed.');
}
