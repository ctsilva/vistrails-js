// Every cell of the tutorial runs and shows what the text says, and the app that it builds works.
import assert from 'node:assert/strict';

export const path = 'tutorial/first-app.html';

export async function run(page) {
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const output = (title) => cell(title).locator('.out').innerText();
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  const last = 'Close the app, and open it again';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);

  const months = JSON.parse(await output('Run it, and look at a result'));
  assert.equal(months.length, 12);
  assert.ok(months[4] > 0 && months[4] < 31, 'May is partly warm');
  assert.match(await output('Count from 20 degrees'), /\["count-warm-days\/1"\]/);
  assert.match(
    await output('Keep a change, without the mouse'),
    /^Count warm days: limit 22\s+Start\s+\[.*"parent":0\}\]/s,
  );
  const [days, isSource] = (await output('Which days made May warm?')).trim().split(/\n+/);
  assert.equal(JSON.parse(days).length, months[4]);
  assert.equal(isSource, 'false');
  assert.match(await output(last), /Start, 2 versions/);

  // The whole app, as one file
  const app = cell('app.js');
  await app.locator('.run').click();
  await finish('app.js');
  const picture = app.locator('.out > img');
  const slide = async (name, value) => {
    const before = await picture.getAttribute('src');
    await app.locator(`[name="${name}"]`).fill(value);
    await page.waitForFunction(([image, old]) => image.src !== old, [await picture.elementHandle(), before]);
  };
  await slide('warm.limit', '22');
  await app.locator('.pv-accept:visible').click();
  await app.locator('.pv-diagram .pv-node').nth(1).waitFor();
  await slide('smooth.reach', '10');
  await app.locator('.pv-reject').click();
  await app.locator('.pv-preview').waitFor({ state: 'hidden' });
  assert.equal(await app.locator('.pv-diagram .pv-node').count(), 2);
  assert.equal(await app.locator('[name="smooth.reach"]').inputValue(), '3');
  await slide('chart.color', '#3366aa');
  assert.ok(await app.locator('.pv-preview').isHidden(), 'a color needs no decision');
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
}
