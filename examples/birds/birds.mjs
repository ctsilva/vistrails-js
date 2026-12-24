/**
 * @module Birds
 * A pipeline on tables: which sightings are behind a bar?
 *
 *     sightings ─┐
 *                ├─ join ─ season ─ count ─ chart
 *     species ───┘
 *
 * `npm run example` prints the result, and `index.html` shows it. The sightings are invented.
 */
import { NO_ELEMENT, Pipeline } from '@vistrails/dataflow';

/** A list of rows. Each row is an object with one value per column. */
export const table = {
  name: 'table',
  parts: (rows) => ({ rows }),
  elements: (rows) => ({ rows: rows.length }),
};

/** What a bar chart draws. */
export const bars = {
  name: 'bars',
  parts: (value) => ({ bars: value }),
  elements: (value) => ({ bars: value.length }),
};

/** Read a table from text with commas, whose first line has the names of the columns. The parameter
 * is the content itself, so the pipeline has everything that it needs. */
export const readTable = {
  name: 'table.read',
  title: 'Read table',
  version: 1,
  inputs: {},
  outputs: { table },
  resolve({ text }) {
    if (typeof text !== 'string') throw Error('Choose a table');
    return { text };
  },
  run(_, { text }) {
    const [columns, ...rows] = text
      .trim()
      .split('\n')
      .map((line) => line.split(','));
    const valueOf = (cell) => (Number.isNaN(Number(cell)) ? cell : Number(cell));
    return {
      outputs: { table: rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, valueOf(row[i])]))) },
    };
  },
};

/** Add the columns of the matching right row to each left row. Rows without a match are left
 * out. A right row can match many left rows. */
export const join = {
  name: 'table.join',
  title: 'Join',
  version: 1,
  inputs: { left: { type: table }, right: { type: table } },
  outputs: { table },
  resolve({ column }) {
    if (typeof column !== 'string') throw Error('Choose a column to join by');
    return { column };
  },
  run({ left, right }, { column }) {
    const positions = new Map(right.map((row, i) => [row[column], i]));
    const rows = [];
    const fromLeft = [];
    const fromRight = [];
    left.forEach((row, i) => {
      const match = positions.get(row[column]);
      if (match === undefined) return;
      fromLeft.push(i, rows.length);
      fromRight.push(match, rows.length);
      rows.push({ ...right[match], ...row });
    });
    return {
      outputs: { table: rows },
      relations: [rowsTo('left', 'table', fromLeft), rowsTo('right', 'table', fromRight)],
    };
  },
};

/** Keep the rows whose value lies in a range. */
export const filter = {
  name: 'table.filter',
  title: 'Choose weeks',
  version: 1,
  inputs: { table: { type: table } },
  outputs: { table },
  /** Without limits, use the range of the data. */
  resolve({ column, min, max }, inputs) {
    if (typeof column !== 'string') throw Error('Choose a column to filter by');
    const values = inputs.table.map((row) => row[column]);
    return { column, min: min ?? Math.min(...values), max: max ?? Math.max(...values) };
  },
  run(inputs, { column, min, max }) {
    const rows = [];
    const targets = Uint32Array.from(inputs.table, (row) =>
      row[column] >= min && row[column] <= max ? rows.push(row) - 1 : NO_ELEMENT,
    );
    const map = { kind: 'table', targets };
    return {
      outputs: { table: rows },
      relations: [{ input: 'table', from: 'rows', output: 'table', to: 'rows', map }],
    };
  },
};

/** Add up a column for each group, in the order in which the groups appear. */
export const sum = {
  name: 'table.sum',
  title: 'Count',
  version: 1,
  inputs: { table: { type: table } },
  outputs: { bars },
  resolve({ group, column }) {
    if (typeof group !== 'string' || typeof column !== 'string') throw Error('Choose a group and a column');
    return { group, column };
  },
  run(inputs, { group, column }) {
    const result = new Map();
    const pairs = [];
    inputs.table.forEach((row, i) => {
      const label = row[group];
      const bar = result.get(label) ?? { label, value: 0, position: result.size };
      bar.value += row[column];
      result.set(label, bar);
      pairs.push(i, bar.position);
    });
    const values = [...result.values()].map(({ label, value }) => ({ label, value }));
    return { outputs: { bars: values }, relations: [{ ...rowsTo('table', 'bars', pairs), to: 'bars' }] };
  },
};

function rowsTo(input, output, pairs) {
  return { input, from: 'rows', output, to: 'rows', map: { kind: 'pairs', pairs: Uint32Array.from(pairs) } };
}

/** Draws bars. A module without outputs is a view, which the app draws. */
export const chart = {
  name: 'table.chart',
  title: 'Chart',
  version: 1,
  inputs: { bars: { type: bars } },
  outputs: {},
  resolve: ({ color = '#106780' }) => ({ color }),
  run: () => ({ outputs: {} }),
};

const sightings = `
species,week,count
Bobolink,18,4
Wood Thrush,19,2
Bobolink,22,7
Indigo Bunting,23,3
Wood Thrush,24,5
Unknown,24,1
Bobolink,35,6`;

const species = `
species,habitat
Bobolink,grassland
Indigo Bunting,woodland
Wood Thrush,woodland`;

export const birdModules = [readTable, join, filter, sum, chart];

/** Sightings per habitat in a range of weeks. */
export const birdsPerHabitat = new Pipeline(birdModules)
  .add('sightings', readTable, { text: sightings })
  .add('species', readTable, { text: species })
  .add('join', join, { column: 'species' })
  .add('season', filter, { column: 'week', max: 30 })
  .add('count', sum, { group: 'habitat', column: 'count' })
  // A view never runs, so the record has no defaults for it. The form can only show a color that is here.
  .add('chart', chart, { color: '#106780' })
  .connect('sightings.table', 'join.left')
  .connect('species.table', 'join.right')
  .connect('join.table', 'season.table')
  .connect('season.table', 'count.table')
  .connect('count.bars', 'chart.bars');
