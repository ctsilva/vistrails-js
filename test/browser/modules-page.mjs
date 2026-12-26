// The tutorial on modules: every cell runs, and what it suggests to try works.
import assert from 'node:assert/strict';
import { checkDiagrams, readCells } from './cell-code.mjs';

export const path = 'tutorial/modules.html';

export async function run(page) {
  await checkDiagrams(page, 4);
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const output = (title) => cell(title).locator('.out').innerText();
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  const last = 'A package is missing';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);
  const { level } = JSON.parse(await output('Which level does it choose?'));
  assert.ok(level > 0.4 && level < 0.6);
  assert.match(await output('The same work, with another blur'), /\["image.blur\/1","image.blur\/2"\]\s+false/);

  // Two packages: the list has both, and they can be folded and searched.
  const shared = cell('Two packages in one editor').locator('.out');
  await shared.locator('.vt-node[data-module="picture"] canvas').waitFor();
  assert.deepEqual(await shared.locator('.vt-list summary').allInnerTexts(), ['Images', 'Mirrors']);
  await shared.locator('.vt-list summary', { hasText: 'Images' }).click();
  await shared.locator('.vt-items button', { hasText: 'Blur' }).waitFor({ state: 'hidden' });
  await shared.locator('.vt-list input').fill('blur');
  assert.deepEqual(await shared.locator('.vt-items button').allInnerTexts(), ['Blur']);
  await shared.locator('.vt-list input').fill('mirrors');
  assert.deepEqual(await shared.locator('.vt-items button').allInnerTexts(), ['Turn']);
  await shared.locator('.vt-list input').fill('');
  await shared.locator('.vt-items button', { hasText: 'Blur' }).waitFor({ state: 'hidden' });
  await shared.locator('.vt-items button', { hasText: 'Turn' }).waitFor();
  if (process.env.SCREENSHOT) await shared.screenshot({ path: process.env.SCREENSHOT });

  // Without the second package, the file still opens, and can be repaired.
  const opened = cell(last).locator('.out');
  const box = (name) => opened.locator(`.vt-node[data-module="${name}"]`);
  await box('turn').getByText('Missing: mirror.turn/1').waitFor();
  await box('picture').getByText('Needs a missing module').waitFor();
  assert.equal(await box('picture').locator('canvas').count(), 0);
  await opened.locator('.pv-missing', { hasText: 'does not have mirror.turn/1' }).waitFor();
  await box('turn').locator('b').click();
  await opened.locator('.vt-inspector', { hasText: 'This app does not have mirror.turn/1' }).waitFor();
  if (process.env.SCREENSHOT) await opened.screenshot({ path: process.env.SCREENSHOT });
  await opened.locator('.vt-remove').click();
  await box('picture').getByText('Needs an input').waitFor();
  await box('picture').locator('b').click();
  await opened.locator('.vt-inspector select').selectOption('pattern.image');
  await box('picture').locator('canvas').waitFor();
  await opened.locator('.pv-missing').waitFor({ state: 'hidden' });

  // The whole app, as one file
  const app = cell('images.js');
  await app.locator('.run').click();
  await finish('images.js');
  const node = (name) => app.locator(`.vt-node[data-module="${name}"]`);
  const field = (name) => app.locator(`[name="${name}"]`);
  const pictureOf = (name) =>
    node(name)
      .locator('canvas')
      .evaluate((canvas) => canvas.toDataURL());
  const center = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const connect = async (from, to) => {
    await page.mouse.move(...(await center(node(from).locator('.vt-output'))));
    await page.mouse.down();
    await page.mouse.move(...(await center(node(to).locator('b'))));
    await page.mouse.up();
  };
  const add = (title) => app.locator('.vt-items button', { hasText: title }).click();
  await node('picture').locator('canvas').waitFor();
  await app.locator('.vt-editor').scrollIntoViewIfNeeded();

  // The level that it chose is in the form, and emptying the field brings it back.
  const automatic = await pictureOf('picture');
  await node('threshold').locator('b').click();
  await field('threshold.level').waitFor();
  assert.equal(await field('threshold.level').inputValue(), String(level));
  await field('threshold.level').fill('0.6');
  await field('threshold.level').blur();
  await page.waitForTimeout(200);
  assert.notEqual(await pictureOf('picture'), automatic);
  await field('threshold.level').fill('');
  await field('threshold.level').blur();
  await page.waitForFunction((input) => input.value !== '', await field('threshold.level').elementHandle());
  assert.equal(await field('threshold.level').inputValue(), String(level));

  // What the blur takes away
  await add('Mix');
  await connect('pattern', 'mix');
  await connect('blur', 'mix');
  await add('Picture');
  await connect('mix', 'show');
  await node('show').locator('canvas').waitFor();

  // Another size does not fit, and the mix says so.
  await add('Pattern');
  await field('pattern2.width').fill('64');
  await field('pattern2.width').blur();
  // The text makes the box wider, which moves its port.
  await node('pattern2').getByText('width 64').waitFor();
  await connect('pattern2', 'mix');
  await node('mix').getByText('The images need the same size').waitFor();
  await node('mix').locator('b').click();
  await app.locator('.vt-problem', { hasText: '64 and 128 wide' }).waitFor();

  await invert(page, { cell, finish });
}

/** The exercise, with its cells in order from a page that has run nothing. The file with the changes has it too. */
async function invert(page, { cell, finish }) {
  await page.reload();
  const codeOf = await readCells(path);
  const edit = (title, change) =>
    cell(title)
      .locator('.cm-content')
      .fill(change(codeOf(title)));
  await edit('Invert', (code) => code.replace('(value) => value', '(value) => 1 - value'));
  await edit('A workbench for images', (code) => code.replace('mix, picture]', 'mix, invert, picture]'));
  await cell('A workbench for images').locator('.all').click();
  await finish('A workbench for images');
  await cell('A workbench for images').locator('.vt-items button', { hasText: 'Invert' }).waitFor();
  const whole = cell('images.js');
  await whole.getByText('Use my changes').click();
  await whole.locator('.run').click();
  await finish('images.js');
  await whole.locator('.vt-items button', { hasText: 'Invert' }).waitFor();
}
