// Saves the Tables example with and without its data, and opens it where the data is gone.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ZipWriter } from '../../packages/dataflow/src/zip.ts';

export const path = 'examples/tables/';

const ADDRESS = 'https://data.example/days.csv';

export async function run(page) {
  const node = (name) => page.locator(`.vt-node[data-module="${name}"]`);
  const item = (title) => page.locator('.vt-items button', { hasText: title });
  const message = page.locator('header output');
  const says = (text) => message.filter({ hasText: text }).waitFor();
  const button = (name) => page.locator('header').getByRole('button', { name, exact: true });
  const cells = () => node('show').locator('td').allInnerTexts();
  const save = async (name) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(name).click()]);
    return { name: download.suggestedFilename(), mimeType: '', buffer: await readFile(await download.path()) };
  };
  const open = (file) => page.locator('#file').setInputFiles(file);
  const headers = { 'access-control-allow-origin': '*' };
  await page.route(ADDRESS, (route) => route.fulfill({ body: 'day,count\nMonday,3\nTuesday,5\n', headers }));

  await node('chart').locator('.bars i').first().waitFor();
  await item('Table from the web').click();
  await page.locator('.vt-problem', { hasText: 'Enter the address' }).waitFor();
  await page.fill('[name="web.address"]', ADDRESS);
  await page.keyboard.press('Tab');
  await page.locator('.vt-problem').waitFor({ state: 'hidden' });
  await item(/^Table$/).click();
  await page.locator('.vt-inspector label', { hasText: 'table' }).locator('select').selectOption('web.table');
  await node('show').locator('td').first().waitFor();

  // What nobody accepted is not saved, and the page says so.
  await save('Save');
  await says('nobody accepted it yet');
  await page.click('.pv-accept:visible');
  const plain = await save('Save');
  const packed = await save('Save with data');
  await says(/^Saved tables.vt$/);
  assert.deepEqual([plain.name, packed.name], ['tables.vt.json', 'tables.vt']);

  // The server is gone, and someone else opens the files.
  await page.addInitScript(() => (window.fetch = () => Promise.reject(Error('Offline'))));
  await page.reload();
  await node('chart').locator('.bars i').first().waitFor();
  await open(plain);
  await says(`Opened tables.vt.json. There is no table at ${ADDRESS}`);
  await node('show').waitFor();
  await node('chart').locator('.bars i').first().waitFor();
  assert.deepEqual(await cells(), []);
  await open(packed);
  await says(/^Opened tables.vt$/);
  await node('show').locator('td').first().waitFor();
  assert.deepEqual(await cells(), ['Monday', '3', 'Tuesday', '5']);

  // Work goes on from there. A wrong file, or a second thought, changes nothing.
  await open({ name: 'wrong.vt', mimeType: '', buffer: Buffer.from('{}') });
  await says('wrong.vt could not be opened. This is not a vistrails-js file');
  await item('Sort').click();
  await node('sort').waitFor();
  const asked = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
  await Promise.all([asked, open(plain)]);
  assert.equal((await cells()).length, 4);
  assert.ok(await node('sort').isVisible());

  // The settings are on the right, also in a small window.
  await page.setViewportSize({ width: 760, height: 700 });
  const [canvas, settings] = await Promise.all(
    ['.vt-canvas', '.vt-inspector'].map((name) => page.locator(name).boundingBox()),
  );
  assert.ok(settings.x >= canvas.x + canvas.width - 1 && Math.abs(settings.y - canvas.y) < 2);
  await page.setViewportSize({ width: 1280, height: 850 });

  // A file of the original VisTrails opens too, with its log.
  await page.click('.pv-reject:visible');
  const zip = new ZipWriter();
  const files = {
    vistrail: `<vistrail><action id="1" prevId="0" user="ana" date="2013-10-14 15:05:01">
      <add what="module" objectId="0" parentObjId=""><module id="0" name="HTTPFile" package="org.vistrails.vistrails.http" /></add>
      </action><actionAnnotation actionId="1" key="__tag__" value="First try" /></vistrail>`,
    log: `<workflowExec parentVersion="1" user="ana" tsStart="2013-10-14 15:06:00" tsEnd="2013-10-14 15:06:02">
      <moduleExec moduleId="0" moduleName="HTTPFile" cached="0" completed="-1" error="${'No server '.repeat(20)}" /></workflowExec>`,
  };
  for (const [name, content] of Object.entries(files)) await zip.add(name, new TextEncoder().encode(content));
  const buffer = Buffer.from(await zip.finish().arrayBuffer());
  await open({ name: 'old.vt', mimeType: '', buffer });
  await says(/^Opened old.vt$/);
  await node('HTTPFile 0').filter({ hasText: 'Missing: http.HTTPFile/1' }).waitFor();
  await page.locator('.pv-bar button', { hasText: 'Versions' }).click();
  await page.locator('.pv-node', { hasText: 'First try' }).waitFor();
  await page.locator('.pv-tools button', { hasText: 'Log' }).click();
  await page.locator('.pv-runs .pv-failed', { hasText: 'HTTPFile: No server' }).waitFor();
  const isWide = await page
    .locator('.pv-runs')
    .evaluate(({ parentElement: view }) => view.scrollWidth > view.clientWidth);
  assert.ok(!isWide, 'a long message fits');
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });
}
