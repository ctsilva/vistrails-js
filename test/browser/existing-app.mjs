// The tutorial that adds provenance to an app: every cell runs, and the app that it builds works.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkDiagrams } from './cell-code.mjs';

export const path = 'tutorial/existing-app.html';

export async function run(page) {
  await checkDiagrams(page, 4);
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const output = (title) => cell(title).locator('.out').innerText();
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  // The app as it was
  const drawing = cell('The form, and a function that draws');
  await cell('The update').locator('.all').click();
  await finish('The update');
  await drawing.getByText('woodland 10').waitFor();
  await drawing.locator('[name=from]').fill('22');
  await drawing.getByText('woodland 8').waitFor();

  const last = 'Open it without a module';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);
  const same = await output('Is it the same as before?');
  assert.match(same, /18: the same\s+\["read-table\/1",.*22: the same\s+\["choose-weeks\/1","count-birds\/1"\]/s);
  assert.equal(await output('Check a saved file'), '{"table":"verified","weeks":"verified","count":"verified"}');
  assert.match(await output(last), /\["choose-weeks\/1"\]\s+\["weeks","count","chart"\]/);
  await useApp(page, { chart: cell('Start the app'), panel: cell('The panel'), files: cell('Two buttons') });

  // The whole app, as one file
  const whole = cell('main.js');
  await whole.locator('.run').click();
  await finish('main.js');
  await useApp(page, { chart: whole, panel: whole, files: whole });
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
}

/** Try all that the app can do. The elements are those that have its parts. */
export async function useApp(page, { chart, panel, files }) {
  const slider = chart.locator('[name="weeks.from"]');
  const rows = chart.locator('.bars li');
  const nodes = panel.locator('.pv-diagram .pv-node');
  const bar = (text) => chart.locator('.bars button', { hasText: text });
  await bar('woodland 10').click();
  await rows.nth(2).waitFor();
  assert.deepEqual(await rows.allInnerTexts(), [
    'Week 19: 2 Wood Thrush',
    'Week 23: 3 Indigo Bunting',
    'Week 24: 5 Wood Thrush',
  ]);
  for (const week of ['22', '23']) {
    await slider.fill(week);
    await bar('woodland 8').waitFor();
    assert.equal(await rows.count(), 0, 'the rows were about other bars');
    await panel.locator('.pv-accept:visible').click();
    await panel.locator('.pv-preview').waitFor({ state: 'hidden' });
    if (week === '22') await nodes.first().click();
    if (week === '22') await bar('woodland 10').waitFor();
  }
  await nodes.nth(2).waitFor();
  await bar('woodland 8').click();
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(), 2);

  const downloading = page.waitForEvent('download');
  await files.getByText('Save', { exact: true }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'sightings.vt.json');
  const buffer = await readFile(await download.path());

  // Go on, and then open the file, which does not have that.
  await slider.fill('24');
  await panel.locator('.pv-accept:visible').click();
  await nodes.nth(3).waitFor();
  const open = (name, content) =>
    files.locator('[type=file]').setInputFiles({ name, mimeType: 'application/json', buffer: content });
  await open('other.json', Buffer.from('{}'));
  await files.getByText('other.json could not be opened. This is not a vistrails-js file').waitFor();
  assert.equal(await nodes.count(), 4);
  await open('sightings.vt.json', buffer);
  await files.getByText('Opened sightings.vt.json').waitFor();
  assert.equal(await nodes.count(), 3);
  assert.equal(await slider.inputValue(), '23');

  // Only the app that is open now follows the slider.
  await slider.fill('18');
  await bar('woodland 10').click();
  await rows.nth(2).waitFor();
  await panel.locator('.pv-reject:visible').click();
  await bar('woodland 8').waitFor();
}
