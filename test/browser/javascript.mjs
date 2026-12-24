// The JavaScript introduction: every cell runs, and shows what the text says.
import assert from 'node:assert/strict';

export const path = 'tutorial/javascript.html';

export async function run(page) {
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const lines = async (title) => (await cell(title).locator('.out pre').allInnerTexts()).map((line) => line.trim());

  const last = 'All of it together';
  await cell(last).locator('.all').click();
  await page.locator('.cell[data-state=done]').filter({ hasText: last }).waitFor();
  assert.equal(await page.locator('.cell[data-state=done]').count(), await page.locator('.cell').count());

  assert.deepEqual(await lines('A week of temperatures'), ['7', '14 degrees is cool', '24 degrees is warm']);
  const lists = (await lines('Keep some, change each, add up')).map((line) => JSON.parse(line));
  assert.deepEqual(lists[0], [21, 24, 23]);
  assert.deepEqual(lists[4], [21, 24, 23]);
  assert.equal((await lines('Put in, take out, copy'))[3], 'New York');
  assert.deepEqual(await lines('Arguments with names'), ['3', '6']);
  assert.deepEqual(await lines('Half a second later'), ['Counting…', '3']);
  assert.deepEqual(await lines(last), ['{"outputs":{"days":[24,23]}}']);

  const bars = cell('Bars, and a button').locator('.out');
  await bars.getByRole('button').click();
  const colors = await bars
    .locator('div > div')
    .evaluateAll((all) => all.map((bar) => getComputedStyle(bar).backgroundColor));
  assert.equal(colors.filter((color) => color === 'rgb(210, 105, 30)').length, 3);
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
}
