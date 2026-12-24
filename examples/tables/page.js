/**
 * @module TablesPage
 * Lets people build a pipeline for tables. The app says which modules there are and how to draw the views, and the
 * editor does the rest.
 */
import { startApp } from '@vistrails/app';
import { Pipeline } from '@vistrails/dataflow';
import { PipelineEditor } from '@vistrails/editor';
import { birdsPerHabitat } from '../birds/birds.mjs';
import { tableModules } from './tables.mjs';

function cell(tag, text) {
  return Object.assign(document.createElement(tag), { textContent: text });
}

function drawTable(element, { table: rows }, { rows: limit }) {
  const columns = Object.keys(rows[0] ?? {});
  const table = document.createElement('table');
  const line = (tag, texts) => {
    const row = document.createElement('tr');
    row.append(...texts.map((text) => cell(tag, text)));
    return row;
  };
  table.append(line('th', columns));
  for (const row of rows.slice(0, limit))
    table.append(
      line(
        'td',
        columns.map((column) => row[column]),
      ),
    );
  element.replaceChildren(table, cell('p', `${Math.min(limit, rows.length)} of ${rows.length} rows`));
}

function drawBars(element, { bars }, { color }) {
  const highest = Math.max(...bars.map(({ value }) => value));
  const rows = bars.flatMap(({ label, value }) => {
    const bar = cell('i', '');
    bar.style.cssText = `width: ${(100 * value) / highest}%; background: ${color}`;
    const track = document.createElement('div');
    track.append(bar);
    return [cell('span', label), track, cell('span', value)];
  });
  const chart = Object.assign(document.createElement('div'), { className: 'bars' });
  chart.append(...rows);
  element.replaceChildren(chart);
}

const app = await startApp({
  pipeline: new Pipeline(tableModules, birdsPerHabitat.toJSON()),
  viewTypes: { 'table.show': drawTable, 'bars.chart': drawBars },
  isEditable: true,
});
document.getElementById('editor').append(new PipelineEditor(app).element);
document.getElementById('versions').append(app.panel.element);
