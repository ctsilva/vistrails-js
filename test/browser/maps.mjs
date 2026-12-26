// The maps tutorial: every cell runs, and the map, the chart and the trace agree.
import assert from 'node:assert/strict';
import { checkDiagrams } from './cell-code.mjs';

export const path = 'tutorial/maps.html';

export async function run(page) {
  await checkDiagrams(page, 3);
  const cell = (title) => page.locator('.cell').filter({ has: page.getByText(title, { exact: true }) });
  const finish = (title) => page.locator('.cell[data-state=done]').filter({ hasText: title }).waitFor();

  const last = 'The calls behind the selected area';
  await cell(last).locator('.all').click();
  await finish(last);
  assert.equal(await page.locator('.cell[data-state=done]').count(), (await page.locator('.cell').count()) - 1);

  // The map has the colors of the data: a color far from gray.
  const map = cell('Draw with Autark').locator('canvas');
  await map.scrollIntoViewIfNeeded();
  const reds = async () => {
    const png = (await map.screenshot()).toString('base64');
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: bytes } = context.getImageData(0, 0, image.width, image.height);
      let count = 0;
      for (let i = 0; i < bytes.length; i += 4) if (bytes[i] - bytes[i + 2] > 60) count += 1;
      return count;
    }, png);
  };
  const end = Date.now() + 5000;
  while ((await reds()) < 500 && Date.now() < end) await page.waitForTimeout(100);
  assert.ok((await reds()) >= 500, 'the map is colored');

  // Select the loudest area at night in the chart. The trace has as many calls as the chart says.
  const bars = cell('Draw with Autark').locator('svg');
  const form = cell('Start, with a form and the versions').locator('form');
  const highest = () => bars.locator('text').nth(1).innerHTML();
  const all = await highest();
  for (const [name, value] of [
    ['hours.from', '22'],
    ['hours.to', '4'],
  ]) {
    await form.locator(`[name="${name}"]`).fill(value);
    await form.locator(`[name="${name}"]`).blur();
  }
  await page.waitForFunction(
    ([svg, old]) => svg.querySelectorAll('text')[1].textContent !== old,
    [await bars.elementHandle(), all],
  );
  await page.locator('.pv-preview').filter({ hasText: 'to 4' }).waitFor();
  assert.ok(Number(await highest()) < Number(all));
  await bars.locator('rect').first().click();
  await bars.locator('text[font-weight=bold]').first().waitFor();
  const name = await bars.locator('text').first().innerHTML();
  await cell(last).locator('.run').click();
  await cell(last)
    .locator('.out')
    .getByText(`${name}: ${await highest()} calls`)
    .waitFor();

  // The middle of the map is on the Upper West Side.
  await bars.click({ position: { x: 2, y: 2 } });
  const { width, height } = await map.boundingBox();
  await map.click({ position: { x: width / 2, y: height / 2 } });
  await page.waitForTimeout(300);
  await cell(last).locator('.run').click();
  await finish(last);
  await cell(last).locator('.out').getByText('Upper West Side (Central): ').waitFor();

  // The whole app, as one file
  const app = cell('noise.js');
  await app.locator('.run').click();
  await finish('noise.js');
  await app.locator('.out svg rect').first().waitFor();
  assert.equal(await app.locator('.out svg rect').count(), 10);
}
