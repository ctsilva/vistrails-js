/** The code in the cells of a tutorial. The page itself only has the lines that are visible. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** @returns A function that gives the original code of the cell with a title. */
export async function readCells(path) {
  const html = await readFile(path, 'utf8');
  return (title) => {
    const [, code] = html.split(`data-title="${title}">`)[1].split(/<script type="text\/plain">\n|\n\s*<\/script>/);
    const lines = code.split('\n');
    return lines.map((line) => line.slice(lines[0].search(/\S/))).join('\n');
  };
}

/** The pictures of modules, pipelines and versions are there before any cell runs. */
export async function checkDiagrams(page, count) {
  const isDrawn = (expected) => document.querySelectorAll('.diagram .drawing > *').length === expected;
  await page.waitForFunction(isDrawn, count);
  assert.equal(await page.locator('.diagram').count(), count);
  assert.equal(await page.locator('.cell[data-state]').count(), 0);
}
