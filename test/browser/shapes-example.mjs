// The shapes example: an app that uses only `@vistrails/history`, and shows it in the panel.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export const path = 'examples/shapes/index.html';

export async function run(page) {
  const press = (name) => page.locator('header').getByRole('button', { name, exact: true }).click();
  const versions = page.locator('.pv-node');
  const shapes = page.locator('polygon');
  const message = page.locator('output');
  const isOpen = (label) => page.locator('.pv-node[aria-current=true]').filter({ hasText: label }).waitFor();

  await press('Add triangle');
  await press('Add box');
  const box = await shapes.last().boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 4 });
  assert.equal(await versions.count(), 3);
  await page.mouse.up();
  await isOpen('Move box');
  assert.ok((await shapes.last().boundingBox()).x > box.x + 90);

  await press('Make a picture');
  assert.equal(await message.textContent(), 'This picture comes from: Start → Add triangle → Add box → Move box');
  const [download] = await Promise.all([page.waitForEvent('download'), press('Save')]);
  const buffer = await readFile(await download.path());

  // Ana goes on
  await press('Undo');
  await press('Add triangle');
  assert.equal(await versions.count(), 5);

  // Ben continues from the file in another browser, and gives his file back.
  const context = await page.context().browser().newContext();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel('Your name').fill('Ben');
  await other.getByLabel('Your name').press('Tab');
  await other.getByLabel('File').setInputFiles({ name: 'ana.json', mimeType: 'application/json', buffer });
  await other.getByText('ana.json had 4 new versions').waitFor();
  await other.locator('header').getByRole('button', { name: 'Add box', exact: true }).click();
  const [answer] = await Promise.all([
    other.waitForEvent('download'),
    other.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  const bens = await readFile(await answer.path());
  await context.close();

  await page.getByLabel('File').setInputFiles({ name: 'ben.json', mimeType: 'application/json', buffer: bens });
  await isOpen(/^Add box\s*Ben$/);
  assert.equal(await shapes.count(), 3);
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });

  // It is all there after a reload, and a wrong file changes nothing.
  const all = await versions.allTextContents();
  await page.reload();
  await isOpen(/^Add box\s*Ben$/);
  await page
    .getByLabel('File')
    .setInputFiles({ name: 'no.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.getByText('no.json could not be opened. This is not a history').waitFor();
  assert.deepEqual(await versions.allTextContents(), all);
}
