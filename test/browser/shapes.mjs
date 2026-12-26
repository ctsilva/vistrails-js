// The provenance tutorial: every cell runs, and each action in the drawing makes one version.
import assert from 'node:assert/strict';

export const path = 'tutorial/shapes.html';

export async function run(page) {
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const output = (title) => cell(title).locator('.out').innerText();
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  const last = 'Show how this drawing was made';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);
  assert.equal(await output('Add three shapes'), '["Start","Add triangle","Add box","Add triangle"]');
  assert.match(
    await output('Compare each version with its parent'),
    /Add box → Add triangle: 1 added, 0 deleted, 0 moved/,
  );
  assert.equal(await output(last), 'Start → Add triangle → Add box → Add triangle');

  // The whole app, as one file
  const app = cell('shapes.js');
  await app.locator('.run').click();
  await finish('shapes.js');
  const shapes = app.locator('.out > svg polygon');
  const nodes = app.locator('.pv-diagram .pv-node');
  // The tree folds long chains, but this has all versions.
  const versions = app.locator('.pv-toggle');
  const hasVersions = (count) => versions.filter({ hasText: `Versions · ${count}` }).waitFor();
  const press = (name) => app.getByRole('button', { name, exact: true }).click();
  await press('Add box');
  await hasVersions(2);
  await press('Add triangle');
  await hasVersions(3);

  // One drag is one version, and the shape follows the pointer
  await shapes.first().scrollIntoViewIfNeeded();
  const box = await shapes.first().boundingBox();
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 40);
  await page.mouse.move(box.x + 108, box.y + 48);
  await page.waitForFunction(
    ([shape, x]) => shape.querySelector('polygon').getBoundingClientRect().x > x,
    [await app.locator('.out > svg').elementHandle(), box.x + 90],
  );
  await hasVersions(3);
  await page.mouse.up();
  await hasVersions(4);
  assert.match(await nodes.last().innerText(), /Move box/);

  // A click changes nothing, and two clicks delete
  const triangle = await shapes.nth(1).boundingBox();
  const middle = [triangle.x + triangle.width / 2, triangle.y + triangle.height / 2];
  await page.mouse.click(...middle);
  await page.waitForTimeout(600);
  await hasVersions(4);
  await page.mouse.dblclick(...middle);
  await hasVersions(5);
  assert.equal(await shapes.count(), 1);

  // Going back and adding makes a branch
  await app.locator('.pv-diagram').getByText('+', { exact: true }).click();
  await nodes.filter({ hasText: 'Add triangle' }).click();
  await page.waitForFunction((svg) => svg.childElementCount === 2, await app.locator('.out > svg').elementHandle());
  await press('Add box');
  await hasVersions(6);
  assert.equal(await shapes.count(), 3);
  // After the tree has moved, no version covers another.
  await page.waitForTimeout(600);
  const boxes = await Promise.all((await nodes.all()).map((node) => node.boundingBox()));
  const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  assert.ok(!boxes.some((a, i) => boxes.slice(i + 1).some((b) => overlap(a, b))));
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
}
