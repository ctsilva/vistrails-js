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
  await zoom(page, modules.filter({ hasText: 'Count' }));
  // The color belongs to a view, so nothing has to run or to be accepted.
  await page.fill('[name="chart.color"]', '#aa3311');
  await page.locator('#chart img[src*=aa3311]').waitFor();
  assert.ok(await page.isHidden('.pv-preview'));
}

/** The wheel with Ctrl zooms, and what is below the pointer stays there. */
async function zoom(page, module) {
  const button = (name) => page.locator('.pv-zoom').getByRole('button', { name });
  await module.scrollIntoViewIfNeeded();
  const before = await module.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await page.waitForFunction(() => document.querySelector('.pv-view').style.getPropertyValue('--pv-zoom') > 1.15);
  // The browser can make one event of several.
  await page.waitForTimeout(200);
  const level = await page.locator('.pv-view').evaluate((view) => Number(view.style.getPropertyValue('--pv-zoom')));
  const after = await module.boundingBox();
  assert.ok(Math.abs(after.width / before.width - level) < 0.05);
  assert.ok(Math.abs(after.y + after.height / 2 - before.y - before.height / 2) < 3);
  const view = await page.locator('.pv-view').boundingBox();
  assert.ok((await page.locator('.pv-zoom').boundingBox()).y >= view.y + view.height, 'the buttons cover nothing');
  await button('Show everything').click();
  const isAllThere = await page.locator('.pv-view').evaluate((view) => view.scrollHeight <= view.clientHeight + 1);
  assert.ok(isAllThere);
}
