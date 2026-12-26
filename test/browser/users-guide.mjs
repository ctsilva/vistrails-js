// What the user's guide says, step by step. With `PICTURES=docs/pictures`, this also takes its pictures.
import assert from 'node:assert/strict';

export const path = 'examples/birds/';

export async function run(page) {
  const panel = page.locator('.pv-panel').first();
  const nodes = panel.locator('.pv-diagram .pv-node');
  const node = (text) => nodes.filter({ hasText: text });
  const from = page.locator('[name="season.min"]');
  const preview = panel.locator('.pv-preview');
  const button = (name) => panel.getByRole('button', { name, exact: true });
  const shows = async (text) => page.waitForFunction((t) => barsText() === t, text);
  const chooseWeek = async (week) => {
    await from.fill(week);
    await from.press('Tab');
    await preview.waitFor();
  };
  const isCurrent = (text) => node(text).and(page.locator('[aria-current=true]')).waitFor();
  const takePicture = await photographer(page);
  await page.evaluate(() => {
    // The chart is a picture, so its text is in the address.
    globalThis.barsText = () => {
      const svg = decodeURIComponent(document.querySelector('#chart img').src.split(',').slice(1).join(','));
      const { children } = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      const texts = [...children].filter(({ tagName }) => tagName === 'text').map((text) => text.textContent);
      return texts.join(' ');
    };
  });

  // The observations behind a bar
  const observations = page.locator('#observations li');
  const lists = (...expected) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('#observations li')].map((item) => item.textContent).join() === text,
      expected.join(),
    );
  await page.locator('#observations').getByText('woodland').click();
  await lists('Week 19: 2 Wood Thrush', 'Week 23: 3 Indigo Bunting', 'Week 24: 5 Wood Thrush');
  assert.equal(await observations.count(), 3);

  // Try something. Without a limit, the field shows the first week of the table.
  await shows('grassland 11 woodland 10');
  await chooseWeek('19');
  await shows('woodland 10 grassland 7');
  assert.match(await preview.innerText(), /Preview · Choose weeks: min 19/);
  assert.ok(await button('Undo').isDisabled());
  await takePicture('preview', page.locator('body'));
  await button('Reject').click();
  await shows('grassland 11 woodland 10');
  assert.equal(await from.inputValue(), '18');

  // Keep it
  await chooseWeek('22');
  await shows('grassland 7 woodland 8');
  await lists('Week 23: 3 Indigo Bunting', 'Week 24: 5 Wood Thrush');
  await button('Accept').click();
  await isCurrent('min 22');

  // Say what it is
  await panel.getByLabel('Version name').fill('Without spring');
  await panel.getByLabel('Note on this version').fill('The two Wood Thrushes of week 19 are missing');
  await node('Without spring').filter({ hasText: 'note' }).waitFor();

  // The name can also be changed on the tree.
  await node('Without spring').click();
  await panel.getByLabel('Name on the tree').fill('Other');
  await node('Other').waitFor();
  await page.keyboard.press('Escape');
  await node('Without spring').click();
  await panel.getByLabel('Name on the tree').fill('No spring');
  await page.keyboard.press('Enter');
  await isCurrent('No spring');
  assert.equal(await panel.locator('.pv-rename').count(), 0);
  await panel.getByLabel('Version name').fill('Without spring');

  // Go back, and forward
  await button('Undo').click();
  await shows('grassland 11 woodland 10');
  await isCurrent('Start');
  await button('Redo').click();
  await isCurrent('Without spring');

  // A second branch
  await node('Start').click();
  await shows('grassland 11 woodland 10');
  await chooseWeek('23');
  await button('Accept').click();
  await shows('woodland 8');
  await nodes.nth(2).waitFor();
  await page.locator('#observations').getByText('grassland').click();
  await lists('None');
  await takePicture('branches', panel);

  // The color belongs to the version, and does not make one.
  await page.fill('[name="chart.color"]', '#aa3311');
  await page.locator('#chart img[src*=aa3311]').waitFor();
  assert.ok(await preview.isHidden());
  assert.equal(await nodes.count(), 3);
  await node('Without spring').click();
  await page.locator('#chart img[src*="106780"]').waitFor();
  await node('min 23').click();
  await page.locator('#chart img[src*=aa3311]').waitFor();

  // Find it again
  await panel.getByLabel('Search versions').fill('thrushes');
  await panel.locator('.pv-dimmed').nth(1).waitFor();
  assert.ok(!(await node('Without spring').getAttribute('class')).includes('pv-dimmed'));
  await takePicture('search', panel);
  await button('Gallery').click();
  assert.equal(await panel.locator('.pv-gallery button').count(), 1);
  await panel.getByLabel('Search versions').fill('');
  assert.equal(await panel.locator('.pv-gallery button').count(), 3);
  await takePicture('gallery', panel);

  await compareVersions(page, { panel, node, button, isCurrent, shows, takePicture });

  // Mark and hide
  await panel.locator('.pv-gallery button').filter({ hasText: 'Without spring' }).click();
  await button('☆ Prefer').click();
  await button('Tree').click();
  await node('★ Without spring').waitFor();
  await node('min 23').click();
  await button('Hide').click();
  await isCurrent('Start');
  assert.equal(await nodes.count(), 2);
  await panel.getByLabel('Hidden').check();
  await node('min 23').click();
  await button('Show again').click();
  assert.equal(await panel.locator('.pv-hidden').count(), 0);

  // How it was computed
  await node('Without spring').click();
  await button('Dataflow').click();
  await panel.locator('.pv-modules button', { hasText: 'Choose weeks' }).click();
  assert.match(await panel.locator('.pv-module').innerText(), /min 22/);
  await takePicture('dataflow', panel);
  await button('Tree').click();

  await tryOtherApps(page, takePicture);
}

/** From the gallery, with "Choose weeks: min 23" as the current version. */
async function compareVersions(page, { panel, node, button, isCurrent, shows, takePicture }) {
  const comparison = panel.locator('.pv-comparison');
  const names = () => comparison.locator('.pv-sides b').allInnerTexts();
  const differences = async () =>
    (await comparison.locator('li').allInnerTexts()).map((text) => text.split(/\s*\n\s*/));
  await button('Tree').click();
  await button('Compare').click();
  assert.deepEqual(await names(), ['Start', 'Choose weeks: min 23'], 'it starts with the version before');
  await node('Without spring').click();
  await isCurrent('min 23');
  assert.deepEqual(await names(), ['Without spring', 'Choose weeks: min 23']);
  assert.deepEqual(await differences(), [
    ['Choose weeks', 'min 22 → 23'],
    ['Chart', 'color #106780 → #aa3311'],
  ]);
  assert.equal(await comparison.locator('img').count(), 2);
  await takePicture('compare', panel);

  await button('Swap').click();
  await shows('grassland 7 woodland 8');
  await isCurrent('Without spring');
  assert.deepEqual(await names(), ['Choose weeks: min 23', 'Without spring']);

  // Undo leads to another version, and it is compared then. If it is the same one, somebody has to choose.
  await node('Start').click();
  await button('Undo').click();
  await comparison.getByText('Click another version').waitFor();
  assert.ok(await button('Swap').isDisabled());
  await button('Gallery').click();
  await panel.locator('.pv-gallery button').filter({ hasText: 'min 23' }).click();
  assert.deepEqual(await names(), ['Choose weeks: min 23', 'Start']);
  await button('Done').click();
  assert.ok(await comparison.isHidden());
  assert.equal(await panel.locator('.pv-other').count(), 0);
}

/** The same app with a slow module, and one that opens a file without having all of its modules. */
async function tryOtherApps(page, takePicture) {
  await page.evaluate(async () => {
    const { startApp } = await import('/packages/app/src/index.ts');
    const { Pipeline } = await import('/packages/dataflow/src/index.ts');
    const { birdModules, birdsPerHabitat, filter } = await import('/examples/birds/birds.mjs');
    const show = async (id, options) => {
      const app = await startApp({ views: { chart: () => {} }, ...options });
      app.panel.setOpen(true);
      const place = Object.assign(document.createElement('div'), { id });
      place.append(app.panel.element);
      document.body.append(place);
      return app;
    };
    const slow = birdModules.map((type) => (type === filter ? { ...type, isSlow: true } : type));
    const app = await show('slow', { pipeline: new Pipeline(slow, birdsPerHabitat.toJSON()) });
    globalThis.slowApp = app;
    const others = birdModules.filter((type) => type !== filter);
    await show('missing', { pipeline: new Pipeline(others), saved: app.save() });
    await app.change('season', { min: 22 });
  });
  const slow = page.locator('#slow');
  await slow.getByText('Changed · Needs to run').waitFor();
  assert.ok(await slow.getByRole('button', { name: 'Discard' }).isVisible());
  await takePicture('needs-to-run', slow.locator('.pv-preview'));
  await slow.getByRole('button', { name: 'Run', exact: true }).click();
  await slow.getByText('Preview · Choose weeks: min 22').waitFor();
  // A preview is not in a file.
  assert.equal(
    await page.evaluate(() => JSON.parse(globalThis.slowApp.save()).steps.filter(({ to }) => to?.state).length),
    1,
  );

  const missing = page.locator('#missing');
  await missing.getByText('Not everything can run, because this app does not have table.filter/1.').waitFor();
  await missing.getByRole('button', { name: 'Dataflow' }).click();
  await missing.getByText('Missing: table.filter/1').first().waitFor();
  await missing.getByText('Needs a missing module').first().waitFor();
  await takePicture('missing', missing.locator('.pv-panel'));
}

/** @returns A function that takes a picture, if there is a folder for them. */
async function photographer(page) {
  const { PICTURES } = process.env;
  if (!PICTURES) return async () => {};
  await page.setViewportSize({ width: 600, height: 900 });
  return async (name, locator) => {
    // Let the tree come to rest.
    await page.waitForTimeout(500);
    await locator.screenshot({ path: `${PICTURES}/${name}.png` });
  };
}
