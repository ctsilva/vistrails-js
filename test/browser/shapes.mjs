// The provenance tutorial: every cell runs, and the whole app remembers what people do.
import assert from 'node:assert/strict';
import { checkDiagrams } from './cell-code.mjs';

export const path = 'tutorial/shapes.html';

export async function run(page) {
  await checkDiagrams(page, 2);
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const output = (title) => cell(title).locator('.out').innerText();
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  const last = 'Pretend that somebody else did it';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);
  const path = 'Start → Add triangle → Add box → Add triangle';
  assert.equal(await output('Add three shapes'), '["Start","Add triangle","Add box","Add triangle"]');
  assert.match(await output('What each version says'), /^Add triangle: {"add":"[^"]+"}/);
  assert.match(
    await output('Compare each version with its parent'),
    /Add box → Add triangle: 1 added, 0 deleted, 0 moved/,
  );
  assert.equal(await output('Show how this drawing was made'), path);
  assert.equal(await output('Make a picture, and ask where it is from'), `${path} → Picture`);
  assert.equal(await output('What was made from the first shape?'), '["Add box","Add triangle","Picture"]');
  assert.equal(await output('Ana and Ben'), 'Ben made “Remove everything” from “Add triangle”');
  assert.equal(await output('Close the drawing, and open it again'), 'Add box, 6 versions');
  assert.equal(await output(last), 'A step is missing, or was changed');
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });

  // The whole app, as one file
  const app = cell('shapes.js');
  await app.locator('.run').click();
  await finish('shapes.js');
  const shapes = app.locator('.out > svg polygon');
  const versions = app.locator('.pv-node b');
  // The tree folds long chains, but this has all versions.
  const hasVersions = (count) =>
    app
      .locator('.pv-toggle')
      .filter({ hasText: `Versions · ${count}` })
      .waitFor();
  const press = (name) => app.locator('.out > button').getByText(name, { exact: true }).click();
  await press('Add box');
  await press('Add triangle');
  assert.deepEqual(await versions.allTextContents(), ['Start', 'Add box', 'Add triangle']);

  // One drag is one version, and the shape follows the pointer
  await shapes.first().scrollIntoViewIfNeeded();
  const box = await shapes.first().boundingBox();
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 40);
  await page.mouse.move(box.x + 108, box.y + 48);
  assert.ok((await shapes.first().boundingBox()).x > box.x + 90);
  await hasVersions(3);
  await page.mouse.up();
  assert.equal(await versions.last().textContent(), 'Move box');

  // A click changes nothing, and two clicks delete
  const triangle = await shapes.nth(1).boundingBox();
  const middle = [triangle.x + triangle.width / 2, triangle.y + triangle.height / 2];
  await page.mouse.click(...middle);
  await hasVersions(4);
  // Longer than a double click, so that the next one is not a third
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...middle);
  await hasVersions(5);
  assert.deepEqual(await versions.allTextContents(), ['Start', 'Delete triangle']);
  assert.equal(await shapes.count(), 1);

  // Going back and adding makes a branch
  await app.locator('.pv-diagram').getByText('+', { exact: true }).click();
  await app.locator('.pv-node').filter({ hasText: 'Add triangle' }).click();
  assert.equal(await shapes.count(), 2);
  await press('Add box');
  assert.equal(await shapes.count(), 3);
  await hasVersions(6);
  await press('Undo');
  assert.equal(await shapes.count(), 2);

  // The panel compares drawings, and has a picture of each
  await app.locator('.pv-node').filter({ hasText: 'Move box' }).click();
  await app.getByRole('button', { name: 'Compare', exact: true }).click();
  assert.match(await app.locator('.pv-comparison li').innerText(), /^box\s+x 20 → \d+\s+y 20 → \d+$/);
  await app.getByRole('button', { name: 'Done', exact: true }).click();
  await app.getByRole('button', { name: 'Gallery', exact: true }).click();
  assert.equal(await app.locator('.pv-gallery img').count(), 6);
  assert.equal(await app.getByRole('button', { name: 'Dataflow', exact: true }).count(), 0);
}
