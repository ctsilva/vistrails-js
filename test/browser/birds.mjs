// The provenance views on data that has nothing to do with scans.
import assert from 'node:assert/strict';
import { test } from './app.mjs';

await test(
  'birds',
  async (app) => {
    const { page, text } = app;
    await page.locator('.pv-diagram .pv-node').first().waitFor();
    for (const [from, isAccepted] of [
      ['19', false],
      ['22', true],
      ['23', true],
    ]) {
      await page.fill('#from', from);
      await page.click('#weeks button');
      await app.preview('Weeks');
      await page.click(isAccepted ? '.pv-accept:visible' : '.pv-reject');
    }
    await page.locator('.pv-diagram .pv-node').nth(2).waitFor();
    assert.equal(await page.locator('.pv-diagram .pv-node').count(), 3);
    assert.match(await text('.pv-details p'), /weeks 23 to 30/);
    await app.tab('Dataflow');
    assert.equal(await page.locator('.pv-modules button').count(), 6);
    await page.locator('.pv-modules button').filter({ hasText: 'Count' }).click();
    assert.match(await text('#result'), /woodland/);
    assert.match(await text('.pv-module'), /column count/);
    // The color belongs to a view, so nothing has to run or to be accepted.
    await page.fill('#color', '#aa3311');
    await page.locator('#chart img[src*=aa3311]').waitFor();
    assert.ok(await page.isHidden('.pv-preview'));
    await app.shot('dataflow');
  },
  'birds/',
);
