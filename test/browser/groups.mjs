// Groups, selections and copies in the tables example, in the editor and in the panel.
import assert from 'node:assert/strict';

export const path = 'examples/tables/';

export async function run(page) {
  const shot = process.env.SHOTS ? (name) => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : () => {};
  const node = (name) => page.locator(`.vt-node[data-module="${name}"]`);
  const group = (name) => page.locator(`.vt-node[data-group="${name}"]`);
  const frame = (name) => page.locator(`.vt-frame[data-group="${name}"]`);
  const button = (text) => page.locator('.vt-inspector button', { hasText: text });
  const count = (selector, n) =>
    page.waitForFunction(([s, m]) => document.querySelectorAll(s).length === m, [selector, n]);
  const versions = () => page.locator('.pv-current').first().innerText();
  const place = async (locator) => {
    const { x, y } = await locator.boundingBox();
    return [Math.round(x), Math.round(y)];
  };
  await node('chart').locator('.bars i').first().waitFor();
  const version = await versions();
  const bars = await node('chart').innerText();

  // Select with Shift, and group
  await node('join').locator('b').click();
  await node('season')
    .locator('b')
    .click({ modifiers: ['Shift'] });
  assert.match(await page.locator('.vt-inspector').innerText(), /2 selected/);
  const before = [await place(node('join')), await place(node('season'))];
  await page.keyboard.press('ControlOrMeta+g');
  await group('group').waitFor();
  await node('join').waitFor({ state: 'detached' });
  assert.match(await group('group').innerText(), /Group\n2 modules/);
  await count('.vt-line', 4);
  assert.equal(await versions(), version, 'a group is no new version');
  assert.equal(await node('chart').innerText(), bars, 'and changes no result');
  await page.fill('[name=group-title]', 'Birds of the season');
  await page.keyboard.press('Enter');
  await group('group').locator('b', { hasText: 'Birds of the season' }).waitFor();
  await shot('editor-closed');

  // Open it in place. Its modules are where they were, and nothing is covered.
  await group('group').locator('.vt-toggle').click();
  await frame('group').waitFor();
  await count('.vt-line', 5);
  const opened = [await place(node('join')), await place(node('season'))];
  assert.deepEqual([opened[0][0], opened[1][0]], [before[0][0], before[1][0]]);
  assert.equal(opened[1][1] - opened[0][1], before[1][1] - before[0][1], 'they move together');
  await shot('editor-open');
  const boxOf = async (locator) => locator.boundingBox();
  const outer = await boxOf(frame('group'));
  assert.ok((await boxOf(node('count'))).y > outer.y + outer.height, 'the next module made room');
  const above = await boxOf(page.locator('.vt-node').first());
  assert.ok(above.y + above.height < outer.y, 'and so did the group');

  // Moving the title moves the modules
  const [x, y] = await place(frame('group'));
  await page.mouse.move(x + 60, y + 14);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 4, { steps: 3 });
  await page.mouse.up();
  const moved = await place(node('join'));
  assert.ok(Math.abs(moved[0] - opened[0][0] + 30) < 3 && Math.abs(moved[1] - opened[0][1] + 10) < 3);
  await page.keyboard.press('ControlOrMeta+z');
  // The editor draws in the next frame, which can take a while if other tests run too.
  const isBack = ([x, y]) => {
    const box = document.querySelector('.vt-node[data-module="join"]')?.getBoundingClientRect();
    return box && Math.round(box.x) === x && Math.round(box.y) === y;
  };
  await page.waitForFunction(isBack, opened[0]);

  // Close it with the keyboard
  await page.locator('.vt-title').click();
  await page.keyboard.press('Enter');
  await group('group').waitFor();

  // What leads out of a group cannot come back
  await node('read').or(page.locator('.vt-node').first()).first().waitFor();
  await group('group').locator('b').click();
  await page.keyboard.press('ControlOrMeta+Shift+g');
  await node('season').waitFor();
  await node('join').locator('b').click();
  await node('count')
    .locator('b')
    .click({ modifiers: ['Shift'] });
  await button('Group').click();
  await page.locator('.vt-message', { hasText: 'come back' }).waitFor();

  // Duplicate two modules with the connection between them
  await node('join').locator('b').click();
  await node('season')
    .locator('b')
    .click({ modifiers: ['Shift'] });
  const lines = await page.locator('.vt-line').count();
  await button('Duplicate').click();
  await node('season2').waitFor();
  await count('.vt-line', lines + 1);
  await page.keyboard.press('ControlOrMeta+z');
  await node('season2').waitFor({ state: 'detached' });

  // Select an area, remove it, and get it back
  const stage = await page.locator('.vt-canvas').boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(stage.x + 4, stage.y + stage.height - 4);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 4, stage.y + 4, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const all = await page.locator('.vt-node').count();
  assert.equal(await page.locator('.vt-node[data-selected]').count(), all);
  await page.keyboard.press('Delete');
  await count('.vt-node', 0);
  await page.keyboard.press('ControlOrMeta+z');
  await count('.vt-node', all);
  await copyAndPaste(page, { node, count });
  await showPanel(page, { node, group, shot });
  await makeModule(page, { node, group, button, count, versions, shot });
  await openNested(page);
}

async function copyAndPaste(page, { node, count }) {
  await node('season').locator('b').click();
  // The real clipboard belongs to the person at the computer, so this sends the events.
  const text = await page.evaluate(() => {
    const send = (type, data) => {
      const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(event);
      return data;
    };
    const copied = send('copy', new DataTransfer());
    send('paste', copied);
    return copied.getData('text/plain');
  });
  assert.equal(JSON.parse(text).modules.length, 1);
  await node('season2').waitFor();
  await page.keyboard.press('Delete');
  await node('season2').waitFor({ state: 'detached' });
  await count('.vt-node[data-selected]', 0);
}

/** The panel shows the same groups, and opens them without changing anything. */
async function showPanel(page, { node, group, shot }) {
  await node('join').locator('b').click();
  await node('season')
    .locator('b')
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await group('group').waitFor();
  await page.waitForTimeout(200);
  if (await page.locator('.pv-accept:visible').count()) await page.click('.pv-accept:visible');
  const tab = page.locator('.pv-tools button', { hasText: 'Dataflow' });
  if (!(await tab.isVisible())) await page.locator('.pv-bar button', { hasText: 'Versions' }).click();
  await tab.click();
  const box = page.locator('.pv-box.pv-group');
  await box.waitFor();
  await box.click();
  assert.match(await page.locator('.pv-module').innerText(), /A group of 2 modules/);
  await shot('panel-closed');
  await page.locator('.pv-modules .pv-more').click();
  await page.locator('.pv-frame').waitFor();
  await shot('panel-open');
  const frame = await page.locator('.pv-frame').boundingBox();
  for (const title of ['Join', 'Filter']) {
    const inner = await page.locator('.pv-box', { hasText: title }).first().boundingBox();
    assert.ok(inner.x > frame.x && inner.y > frame.y && inner.x + inner.width < frame.x + frame.width, title);
  }
  assert.ok(await group('group').isVisible(), 'the editor keeps its own state');
  await page.locator('.pv-modules .pv-more').click();
  await box.waitFor();
}

/** A group becomes a module of a new type, with a form for what is inside, and a group again. */
async function makeModule(page, { node, group, button, count, versions, shot }) {
  const bars = await node('chart').innerText();
  const version = await versions();
  await group('group').locator('b').click();
  await page.fill('[name=group-title]', 'Season');
  await page.keyboard.press('Enter');
  await button('Make a module').click();
  await node('group').waitFor();
  assert.match(await page.locator('.vt-inspector').innerText(), /Season\s+Made of 2 modules/);
  assert.equal(await node('chart').innerText(), bars, 'it computes the same');
  assert.equal(await versions(), version, 'without a new version');
  await page.locator('.vt-list summary, .vt-list h3', { hasText: 'In this pipeline' }).first().waitFor();
  await shot('editor-composite');

  // Its form changes a module inside.
  const field = page.locator('.vt-inspector form :is(input[type=number], input[type=text], textarea)').first();
  assert.ok(await field.count());

  // The panel opens it in place, and the pipeline stays as it is.
  await page.locator('.pv-composite').waitFor();
  await page.locator('.pv-modules .pv-more').click();
  await page.locator('.pv-frame').waitFor();
  await page.locator('.pv-box', { hasText: 'Join' }).click();
  assert.match(await page.locator('.pv-module').innerText(), /Join/);
  assert.ok(await node('group').isVisible());
  await shot('panel-composite-open');
  await page.locator('.pv-modules .pv-more').click();
  await page.locator('.pv-composite').waitFor();

  // Another one from the list, and then none again
  await page.locator('.vt-list button', { hasText: 'Season' }).click();
  await node('season').waitFor();
  await page.keyboard.press('ControlOrMeta+z');
  await node('season').waitFor({ state: 'detached' });
  await node('group').locator('b').click();
  await button('Take apart').click();
  await group('group').waitFor();
  await count('.pv-composite', 0);
  assert.equal(await node('chart').innerText(), bars);
}

/** A composite inside an open one has run too, and says so. */
async function openNested(page) {
  await page.evaluate(async () => {
    const { startApp } = await import('/packages/app/src/index.ts');
    const { birdsPerHabitat } = await import('/examples/birds/birds.mjs');
    const pipeline = birdsPerHabitat
      .group('inner', ['season'])
      .compose('inner', { name: 'inner', title: 'Inner' })
      .group('outer', ['join', 'inner'])
      .compose('outer', { name: 'outer', title: 'Outer' });
    const { panel } = await startApp({ pipeline, views: { chart: () => {} } });
    panel.setOpen(true);
    const place = Object.assign(document.createElement('div'), { id: 'nested' });
    place.append(panel.element);
    document.body.replaceChildren(place);
  });
  const nested = page.locator('#nested');
  await nested.getByRole('button', { name: 'Dataflow' }).click();
  await nested.locator('.pv-composite', { hasText: 'Outer' }).waitFor();
  await nested.locator('.pv-modules .pv-more').click();
  const inner = nested.locator('.pv-composite', { hasText: 'Inner' });
  assert.match(await inner.innerText(), /Inner\s+1 module$/);
}
