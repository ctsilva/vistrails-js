// The provenance views on data that has nothing to do with scans.
import assert from 'node:assert/strict';
import { test } from './app.mjs';

await test(
  'birds',
  async (app) => {
    const { page, text } = app;
    await page.locator('.pv-steps button').first().waitFor();
    assert.equal(await page.locator('.pv-steps button').count(), 5);
    for (const [from, isAccepted] of [
      ['19', false],
      ['22', true],
      ['23', true],
    ]) {
      await page.fill('#from', from);
      await page.click('#weeks button');
      await app.preview('Weeks');
      await page.click(isAccepted ? '.pv-accept' : '.pv-reject');
    }
    await page.locator('.pv-diagram button').nth(2).waitFor();
    assert.equal(await page.locator('.pv-diagram button').count(), 3);
    assert.match(await text('.pv-details p'), /weeks 23 to 30/);
    await page.locator('.pv-steps button').last().click();
    assert.match(await text('#result'), /woodland/);
    await app.shot('tree');
  },
  'birds/',
);
