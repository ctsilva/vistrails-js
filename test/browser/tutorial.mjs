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
    /^Count warm days: limit 22\s+Start\s+\[.*"from":"Start"\}\]/s,
  );
  const [days, isSource] = (await output('Which days made May warm?')).trim().split(/\n+/);
  assert.equal(JSON.parse(days).length, months[4]);
  assert.equal(isSource, 'false');
  assert.match(await output('Every count so far'), /^Limit \d+: \d+ ms, done at .*\n+.*Limit 22: /s);
  assert.match(await output('What came from the temperatures?'), /Smooth .*Count warm days .*22/s);
  assert.match(await output(last), /Start, 2 versions/);

  // The trace is about the chart as it is now, not as it was at first.
  const tracing = cell('Which days made May warm?');
  const chart = cell('Draw the chart, and start').locator('.out > img');
  const countInMay = async () => {
    const svg = decodeURIComponent((await chart.getAttribute('src')).split(',').slice(1).join(','));
    return Number([...svg.matchAll(/<text[^>]*>(\d*)<\/text>/g)][4][1]);
  };
  const traceAfter = async (limit) => {
    const before = await chart.getAttribute('src');
    await cell('Sliders that change the pipeline').locator('[name="warm.limit"]').fill(limit);
    await page.waitForFunction(([image, old]) => image.src !== old, [await chart.elementHandle(), before]);
    await cell('Show the versions').locator('.pv-accept:visible').click();
    const old = await tracing.locator('.out').innerText();
    await tracing.locator('.run').click();
    await page.waitForFunction(
      ([element, text]) => element.innerText !== text && element.closest('.cell').dataset.state === 'done',
      [await tracing.locator('.out').elementHandle(), old],
    );
    return (await tracing.locator('.out').innerText()).trim();
  };
  assert.equal(await countInMay(), months[4]);
  const fewer = JSON.parse((await traceAfter('19')).split(/\n+/)[0]);
  assert.ok(fewer.length > 0 && fewer.length < months[4], `${fewer.length} of ${months[4]} days`);
  assert.equal(await countInMay(), fewer.length);
  assert.equal(await traceAfter('26'), 'May has no warm days');
  assert.equal(await countInMay(), 0);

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
