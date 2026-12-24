// The provenance panel on a small app.
import assert from 'node:assert/strict';

export const path = 'examples/birds/';

export async function run(page) {
  const nodes = page.locator('.pv-diagram .pv-node');
  const modules = page.locator('.pv-modules button');
  await nodes.first().waitFor();
  for (const [from, isAccepted] of [
    ['19', false],
    ['22', true],
    ['23', true],
  ]) {
    await page.fill('#from', from);
    await page.click('#weeks button');
    await page.locator('.pv-preview').filter({ hasText: 'Preview · Weeks' }).waitFor();
    await page.click(isAccepted ? '.pv-accept:visible' : '.pv-reject');
    // Accepting closes the preview, and the panel has to follow.
    await page.locator('.pv-preview').waitFor({ state: 'hidden' });
  }
  await nodes.nth(2).waitFor();
  assert.equal(await nodes.count(), 3);
  assert.match(await page.innerText('.pv-details p'), /weeks 23 to 30/);
  await page.locator('.pv-tools button').filter({ hasText: 'Dataflow' }).click();
  assert.equal(await modules.count(), 6);
  await modules.filter({ hasText: 'Count' }).click();
  await page.locator('#result').filter({ hasText: 'woodland' }).waitFor();
  assert.match(await page.innerText('.pv-module'), /column count/);
  // The color belongs to a view, so nothing has to run or to be accepted.
  await page.fill('#color', '#aa3311');
  await page.locator('#chart img[src*=aa3311]').waitFor();
  assert.ok(await page.isHidden('.pv-preview'));
}
