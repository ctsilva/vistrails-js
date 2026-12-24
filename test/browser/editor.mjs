// Builds a pipeline with the mouse and the keyboard in the tables example.
import assert from 'node:assert/strict';

export const path = 'examples/tables/';

export async function run(page) {
  const node = (name) => page.locator(`.vt-node[data-module="${name}"]`);
  const field = (name) => page.locator(`[name="${name}"]`);
  const lines = page.locator('.vt-line');
  const item = (title) => page.locator('.vt-items button', { hasText: title });
  const tool = (title) => page.locator('.vt-tools button', { hasText: title });
  const center = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
    await page.mouse.move(...to);
    await page.mouse.up();
  };
  const hasLines = (count) => page.waitForFunction((n) => document.querySelectorAll('.vt-line').length === n, count);

  await node('chart').locator('.bars i').first().waitFor();
  assert.equal(await lines.count(), 5);

  // The list can be searched
  await page.fill('.vt-list input', 'histogram');
  assert.equal(await page.locator('.vt-items button').count(), 1);
  await page.fill('.vt-list input', '');

  // Drag a module from the list, and connect it by dropping a connection anywhere on it
  const stage = await page.locator('.vt-canvas').boundingBox();
  await drag(await center(item('Sort')), [stage.x + 30, stage.y + 480]);
  await node('sort').waitFor();
  assert.match(await node('sort').innerText(), /Needs an input/);
  await drag(await center(node('join').locator('.vt-output')), await center(node('sort').locator('b')));
  await hasLines(6);

  // It fails until it has a column, which comes from the table
  await page.locator('.vt-problem', { hasText: 'Choose a column to sort by' }).waitFor();
  await field('sort.column').selectOption('count');
  await field('sort.isDescending').check();
  await page.locator('.vt-problem').waitFor({ state: 'hidden' });

  // Connect a view in the form, without the mouse
  await item(/^Table$/).click();
  await page.locator('.vt-inspector label', { hasText: 'table' }).locator('select').selectOption('sort.table');
  await node('show').locator('td').first().waitFor();
  assert.deepEqual(await node('show').locator('tr:nth-child(2) td').allInnerTexts(), [
    'Bobolink',
    'grassland',
    '22',
    '7',
  ]);

  // Accept, and find everything where it was
  const corner = async (name) => {
    const { x, y } = await node(name).boundingBox();
    return [x, y];
  };
  const place = await corner('show');
  await page.click('.pv-accept:visible');
  assert.deepEqual(await corner('show'), place);

  // Data that does not fit is refused
  await drag(await center(node('season').locator('.vt-output')), await center(node('chart').locator('.vt-input')));
  await page.locator('.vt-message', { hasText: 'do not fit' }).waitFor();
  await hasLines(7);

  // Remove, undo and redo
  await node('sort').locator('b').click();
  await page.keyboard.press('Delete');
  await node('sort').waitFor({ state: 'detached' });
  await hasLines(5);
  assert.equal(await node('show').locator('td').count(), 0);
  await tool('Undo').click();
  await node('show').locator('td').first().waitFor();
  await hasLines(7);
  await tool('Redo').click();
  await hasLines(5);
  await page.keyboard.press('ControlOrMeta+z');
  await hasLines(7);

  // Moving needs no decision, and pulling a connection off an input removes it
  const before = await node('chart').boundingBox();
  const [x, y] = await center(node('chart').locator('b'));
  await drag([x, y], [x + 40, y + 20]);
  const after = await node('chart').boundingBox();
  assert.ok(after.x > before.x + 20 && after.y > before.y + 10);
  await drag(await center(node('chart').locator('.vt-input')), [stage.x + 60, stage.y + 100]);
  await hasLines(6);
  assert.match(await node('chart').innerText(), /Needs an input/);
}
