// A small app with a form, and the provenance panel.
import assert from 'node:assert/strict';

export const path = 'examples/birds/';

export async function run(page) {
  const nodes = page.locator('.pv-diagram .pv-node');
  const modules = page.locator('.pv-modules button');
  const from = page.locator('[name="season.min"]');
  await nodes.first().waitFor();
  assert.equal(await page.inputValue('[name="chart.color"]'), '#106780', 'the form shows the color of the bars');
  for (const [week, isAccepted] of [
    ['19', false],
    ['22', true],
    ['23', true],
  ]) {
    await from.fill(week);
    await from.blur();
    await page
      .locator('.pv-preview')
      .filter({ hasText: `Preview · Choose weeks: min ${week}` })
      .waitFor();
    await page.click(isAccepted ? '.pv-accept:visible' : '.pv-reject');
    await page.locator('.pv-preview').waitFor({ state: 'hidden' });
  }
  await nodes.nth(2).waitFor();
  assert.equal(await nodes.count(), 3);
  assert.match(await nodes.nth(2).innerText(), /Weeks 23–30/);
  assert.match(await page.innerText('.pv-details p'), /Choose weeks: min 23/);
  // The form follows the version.
  await nodes.nth(1).click();
  assert.equal(await from.inputValue(), '22');
  await page.locator('.pv-tools button').filter({ hasText: 'Dataflow' }).click();
  assert.equal(await modules.count(), 6);
  await modules.filter({ hasText: 'Count' }).click();
  assert.match(await page.innerText('.pv-module'), /column count/);
  // The color belongs to a view, so nothing has to run or to be accepted.
  await page.fill('[name="chart.color"]', '#aa3311');
  await page.locator('#chart img[src*=aa3311]').waitFor();
  assert.ok(await page.isHidden('.pv-preview'));
}
