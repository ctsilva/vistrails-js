/**
 * @module TablesPage
 * Lets people build a pipeline for tables. The app says which modules there are and how to draw the views, and the
 * editor does the rest.
 */
import { startApp } from '@vistrails/app';
import { Pipeline } from '@vistrails/dataflow';
import { PipelineEditor } from '@vistrails/editor';
import { birdsPerHabitat } from '../birds/birds.mjs';
import { tables } from './tables.mjs';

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

const byId = (id) => document.getElementById(id);
const say = (message) => (document.querySelector('output').textContent = message);

let app;
/** What `workIn` said when the work was last saved or opened. */
let saved;

/** Everything that a file would keep, and whether something waits for a decision, which it would not. */
function workIn({ session }) {
  const versions = session.history.versions.map(({ id, label, note }) => [id, label, note]);
  return JSON.stringify([versions, session.isPreview || session.isDraft]);
}

/** Show the example, or what is in a file. If the file cannot be opened, everything stays.
 * @returns What could not be shown. */
async function open(file) {
  const problems = new Set();
  app = await startApp({
    pipeline: new Pipeline([tables], birdsPerHabitat.toJSON()),
    viewTypes: { 'table.show': drawTable, 'table.chart': drawBars },
    isEditable: true,
    saved: file,
    failed({ message }) {
      problems.add(message);
      say(message);
    },
  });
  byId('editor').replaceChildren(new PipelineEditor(app).element);
  byId('versions').replaceChildren(app.panel.element);
  saved = workIn(app);
  return problems;
}

function download(file, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Say what was saved, and what is not in the file. */
function reportSaved(name, missing = []) {
  const { isPreview, isDraft } = app.session;
  const problems = missing.map(({ reason }) => reason);
  if (isPreview || isDraft) problems.push('The last change is not in it, because nobody accepted it yet');
  if (!problems.length) saved = workIn(app);
  say([`Saved ${name}`, ...problems].join('. '));
}

byId('save').onclick = () => {
  download(new Blob([app.save()], { type: 'application/json' }), 'tables.vt.json');
  reportSaved('tables.vt.json');
};
byId('pack').onclick = async () => {
  try {
    const { file, missing } = await app.pack();
    download(file, 'tables.vt');
    reportSaved('tables.vt', missing);
  } catch (error) {
    say(`The file could not be made. ${error.message}`);
  }
};
byId('open').onclick = () => byId('file').click();
byId('file').onchange = async ({ target }) => {
  const [file] = target.files;
  // The same file can be chosen again.
  target.value = '';
  if (!file) return;
  if (workIn(app) !== saved && !confirm('Open the file without saving your changes?')) return;
  try {
    const problems = await open(file);
    say([`Opened ${file.name}`, ...problems].join('. '));
  } catch (error) {
    say(`${file.name} could not be opened. ${error.message}`);
  }
};

await open();
