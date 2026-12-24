// What the browser scripts share: a page, short names for common actions, and a report.
import { readFileSync } from 'node:fs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
export const data = process.env.BUNNY_DATA || '../BPA.jl/data/bunny/data';
export const scanFiles = (names) => names.flatMap((name) => ['xf', 'off'].map((type) => `${data}/${name}.${type}`));

/** Open a page of the app, run a script on it, and fail if the page reported any error. */
export async function test(name, script, path = '') {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(30000);
  // Stop at the first error instead of waiting for something that will not appear.
  const failure = new Promise((_, reject) => {
    page.on('pageerror', reject);
    page.on('response', (response) => response.status() >= 400 && reject(Error('Missing ' + response.url())));
    page.on('console', (message) => message.type() === 'error' && reject(Error(message.text())));
  });
  const app = {
    page,
    click: (id) => page.click('#' + id),
    text: (selector) => page.innerText(selector),
    status: (text) => page.locator('#status').filter({ hasText: text }).waitFor(),
    /** Wait until nothing runs. */
    ready: () => page.locator('main[aria-busy=false] #layers:enabled').waitFor(),
    async accept() {
      await page.click('.pv-accept:visible');
      await page.locator('.pv-preview').waitFor({ state: 'hidden' });
    },
    preview: (text) =>
      page
        .locator('.pv-preview')
        .filter({ hasText: 'Preview · ' + text })
        .waitFor(),
    /** Wait for a change that waits for the user. */
    draft: () => page.locator('.pv-preview').filter({ hasText: 'Needs to run' }).waitFor(),
    /** Show one tab of the open panel: Tree, Gallery or Dataflow. */
    tab: (name) => page.locator('.pv-tools button').filter({ hasText: name }).click(),
    module: (title) => page.locator('.pv-modules button').filter({ hasText: title }),
    current: () => page.innerText('.pv-current'),
    node: (label) => page.locator('.pv-diagram .pv-node').filter({ hasText: label }),
    openDetails: (id) => page.click(`#${id} > summary`),
    async save() {
      const download = page.waitForEvent('download');
      await page.click('#saveProject');
      const file = await (await download).path();
      return { file, project: JSON.parse(readFileSync(file, 'utf8')) };
    },
    async shot(label) {
      if (process.env.SCREENSHOT) await page.screenshot({ path: `${process.env.SCREENSHOT}.${name}-${label}.png` });
    },
  };
  try {
    await page.goto((process.env.VIEWER_URL || 'http://127.0.0.1:5173/') + path);
    await Promise.race([script(app), failure]);
  } catch (error) {
    console.log('Status:', await page.innerText('#status').catch(() => 'none'));
    await app.shot('error');
    throw error;
  } finally {
    await browser.close();
  }
}
