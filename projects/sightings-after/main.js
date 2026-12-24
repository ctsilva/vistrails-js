import { listOf } from '@vistrails/dataflow';
import { defineModule } from '@vistrails/dataflow';
import { Pipeline } from '@vistrails/dataflow';
import { startApp } from '@vistrails/app';
import { trace } from '@vistrails/dataflow';

const out = document.body;

const text = `species,habitat,week,birds
Bobolink,grassland,18,4
Wood Thrush,woodland,19,2
Bobolink,grassland,22,7
Indigo Bunting,woodland,23,3
Wood Thrush,woodland,24,5`;

function readTable(text) {
  const [names, ...lines] = text.split('\n').map((line) => line.split(','));
  const valueOf = (cell) => (Number.isNaN(Number(cell)) ? cell : Number(cell));
  return lines.map((cells) => Object.fromEntries(names.map((name, i) => [name, valueOf(cells[i])])));
}

function chooseWeeks(rows, from) {
  return rows.filter(({ week }) => week >= from);
}

function countBirds(rows) {
  const counts = new Map();
  for (const { habitat, birds } of rows) counts.set(habitat, (counts.get(habitat) ?? 0) + birds);
  return [...counts].map(([habitat, birds]) => ({ habitat, birds }));
}

const form = document.createElement('form');
form.innerHTML = '<label>From week <input name="from" type="range" min="18" max="24" value="18"></label>';

const chart = document.createElement('div');
chart.className = 'bars';

function drawChart(bars) {
  const elements = bars.map(({ habitat, birds }) => {
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.textContent = `${habitat} ${birds}`;
    bar.style.width = `${100 + 25 * birds}px`;
    return bar;
  });
  chart.replaceChildren(...elements);
}

out.append(form, chart);

const rowList = listOf('rows');
const barList = listOf('bars');

const read = defineModule({
  name: 'read-table',
  title: 'Read table',
  outputs: { rows: rowList },
  defaults: { text: '' },
  run: (_, { text }) => ({ outputs: { rows: readTable(text) } }),
});

/** Says which input row became which element of an output, as pairs of positions. */
const relate = (output, pairs) => ({
  input: 'rows',
  from: 'rows',
  output,
  to: output,
  map: { kind: 'pairs', pairs: Uint32Array.from(pairs.flat()) },
});

const choose = defineModule({
  name: 'choose-weeks',
  title: 'Choose weeks',
  inputs: { rows: rowList },
  outputs: { rows: rowList },
  defaults: { from: 18 },
  run({ rows }, { from }) {
    const chosen = chooseWeeks(rows, from);
    const pairs = chosen.map((row, i) => [rows.indexOf(row), i]);
    return { outputs: { rows: chosen }, relations: [relate('rows', pairs)] };
  },
});

const count = defineModule({
  name: 'count-birds',
  title: 'Count birds',
  inputs: { rows: rowList },
  outputs: { bars: barList },
  run({ rows }) {
    const bars = countBirds(rows);
    const pairs = rows.map(({ habitat }, i) => [i, bars.findIndex((bar) => bar.habitat === habitat)]);
    return { outputs: { bars }, relations: [relate('bars', pairs)] };
  },
});

const view = defineModule({ name: 'chart', title: 'Chart', inputs: { bars: barList } });

const pipeline = new Pipeline([read, choose, count, view])
  .add('table', read, { text })
  .add('weeks', choose, { from: 18 })
  .add('count', count)
  .add('chart', view)
  .connect('table.rows', 'weeks.rows')
  .connect('weeks.rows', 'count.rows')
  .connect('count.bars', 'chart.bars');

form.querySelector('input').name = 'weeks.from';

/** What is open now. */
const work = {};

/** @param saved - The text of a file, to continue from there. */
async function start(saved) {
  const app = await startApp({ pipeline, views: { chart: ({ bars }) => drawChart(bars) }, saved });
  work.disconnect?.();
  work.disconnect = app.bind(form);
  work.app = app;
}

await start();
out.append(form, chart);

const versions = document.createElement('div');

function showVersions() {
  work.app.panel.setOpen(true);
  versions.replaceChildren(work.app.panel.element);
}

showVersions();
out.append(versions);

const list = document.createElement('ul');

chart.addEventListener('click', async ({ target }) => {
  const bar = [...chart.querySelectorAll('button')].indexOf(target);
  if (bar < 0) return;
  const { engine, pipeline } = work.app;
  const [{ ref, elements }] = await trace(engine, pipeline.output('count.bars'), 'bars', [bar]);
  const rows = await engine.value(ref);
  const items = elements.map((row) => {
    const item = document.createElement('li');
    const { species, week, birds } = rows[row];
    item.textContent = `Week ${week}: ${birds} ${species}`;
    return item;
  });
  list.replaceChildren(...items);
  // The next time that the chart is drawn, the list goes away, because it is about these bars.
  chart.append(list);
});

const saveButton = document.createElement('button');
saveButton.type = 'button';
saveButton.textContent = 'Save';
saveButton.onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([work.app.save()], { type: 'application/json' }));
  link.download = 'sightings.vt.json';
  link.click();
  URL.revokeObjectURL(link.href);
};

const message = document.createElement('p');
const opener = document.createElement('input');
opener.type = 'file';
opener.accept = '.json';
opener.ariaLabel = 'Open a file';
opener.onchange = async () => {
  const [file] = opener.files;
  if (!file) return;
  try {
    await start(await file.text());
    showVersions();
    message.textContent = `Opened ${file.name}`;
  } catch (error) {
    // The app goes on with what it had.
    message.textContent = `${file.name} could not be opened. ${error.message}`;
  }
};

out.append(saveButton, opener, message);
