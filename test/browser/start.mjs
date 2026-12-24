// The start page has all tutorials and examples, and its links and pictures work.
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

export const path = '';

export async function run(page) {
  const all = await page.locator('main a[href^="./"]').evaluateAll((found) => found.map(({ href }) => href));
  const links = [...new Set(all)];
  const paths = links.map((link) => new URL(link).pathname);
  const tutorials = (await readdir('tutorial')).filter((name) => name.endsWith('.html'));
  const examples = (await readdir('examples', { withFileTypes: true })).filter((entry) => entry.isDirectory());
  const expected = [
    ...tutorials.map((name) => `/tutorial/${name}`),
    ...examples.map(({ name }) => `/examples/${name}/index.html`),
  ];
  assert.deepEqual(paths.toSorted(), expected.toSorted());
  await page.waitForFunction(() => [...document.images].every((image) => image.naturalWidth > 0));
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });

  const start = page.url();
  for (const link of links) {
    // The server answers unknown paths with the start page, so compare the titles.
    const title = await page.title();
    await page.goto(link);
    assert.notEqual(await page.title(), title, link);
    if (link.includes('/tutorial/')) await page.locator('nav .home').click();
    else await page.goto(start);
    assert.equal(await page.title(), 'vistrails-js');
  }
}
