// Saves the Tables example with and without its data, and opens it where the data is gone.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export const path = 'examples/tables/';

const ADDRESS = 'https://data.example/days.csv';

export async function run(page) {
  const node = (name) => page.locator(`.vt-node[data-module="${name}"]`);
  const item = (title) => page.locator('.vt-items button', { hasText: title });
  const message = page.locator('header output');
  const says = (text) => message.filter({ hasText: text }).waitFor();
  const button = (name) => page.locator('header').getByRole('button', { name, exact: true });
  const cells = () => node('show').locator('td').allInnerTexts();
  const save = async (name) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(name).click()]);
    return { name: download.suggestedFilename(), mimeType: '', buffer: await readFile(await download.path()) };
  };
  const open = (file) => page.locator('#file').setInputFiles(file);
  const headers = { 'access-control-allow-origin': '*' };
  await page.route(ADDRESS, (route) => route.fulfill({ body: 'day,count\nMonday,3\nTuesday,5\n', headers }));

  await node('chart').locator('.bars i').first().waitFor();
  await item('Table from the web').click();
  await page.locator('.vt-problem', { hasText: 'Enter the address' }).waitFor();
  await page.fill('[name="web.address"]', ADDRESS);
  await page.keyboard.press('Tab');
  await page.locator('.vt-problem').waitFor({ state: 'hidden' });
  await item(/^Table$/).click();
  await page.locator('.vt-inspector label', { hasText: 'table' }).locator('select').selectOption('web.table');
  await node('show').locator('td').first().waitFor();

  // What nobody accepted is not saved, and the page says so.
  await save('Save');
  await says('nobody accepted it yet');
  await page.click('.pv-accept:visible');
  const plain = await save('Save');
  const packed = await save('Save with data');
  await says(/^Saved tables.vt$/);
  assert.deepEqual([plain.name, packed.name], ['tables.vt.json', 'tables.vt']);

  // The server is gone, and someone else opens the files.
  await page.addInitScript(() => (window.fetch = () => Promise.reject(Error('Offline'))));
  await page.reload();
  await node('chart').locator('.bars i').first().waitFor();
  await open(plain);
  await says(`Opened tables.vt.json. There is no table at ${ADDRESS}`);
  await node('show').waitFor();
  await node('chart').locator('.bars i').first().waitFor();
  assert.deepEqual(await cells(), []);
  await open(packed);
  await says(/^Opened tables.vt$/);
  await node('show').locator('td').first().waitFor();
  assert.deepEqual(await cells(), ['Monday', '3', 'Tuesday', '5']);

  // Work goes on from there. A wrong file, or a second thought, changes nothing.
  await open({ name: 'wrong.vt', mimeType: '', buffer: Buffer.from('{}') });
  await says('wrong.vt could not be opened. This is not a vistrails-js file');
  await item('Sort').click();
  await node('sort').waitFor();
  const asked = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
  await Promise.all([asked, open(plain)]);
  assert.equal((await cells()).length, 4);
  assert.ok(await node('sort').isVisible());
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });
}
