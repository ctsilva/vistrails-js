/**
 * @module Birds
 * The dataflow library on tables, without geometry: which sightings are behind a bar?
 *
 *     sightings ─┐
 *                ├─ join ─ filter ─ count ─ bars
 *     species ───┘
 *
 * Run it with `npm run example`. The sightings are invented.
 */
import { fileURLToPath } from 'node:url';
import { Dataflow, NO_ELEMENT, Provenance, trace } from '@faceta/dataflow';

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

/** Add the columns of the matching right row to each left row. Rows without a match are left
 * out. A right row can match many left rows. */
export const join = {
  name: 'table.join',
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

export const sightings = [
  { species: 'Bobolink', week: 18, count: 4 },
  { species: 'Wood Thrush', week: 19, count: 2 },
  { species: 'Bobolink', week: 22, count: 7 },
  { species: 'Indigo Bunting', week: 23, count: 3 },
  { species: 'Wood Thrush', week: 24, count: 5 },
  { species: 'Unknown', week: 24, count: 1 },
  { species: 'Bobolink', week: 35, count: 6 },
];

export const species = [
  { species: 'Bobolink', habitat: 'grassland' },
  { species: 'Indigo Bunting', habitat: 'woodland' },
  { species: 'Wood Thrush', habitat: 'woodland' },
];

/** Sightings per habitat in a range of weeks. */
export const birdsPerHabitat = new Dataflow([join, filter, sum])
  .source('sightings', table)
  .source('species', table)
  .add('joined', join, { left: { source: 'sightings' }, right: { source: 'species' } }, { column: 'species' })
  .add('season', filter, { table: { node: 'joined', output: 'table' } }, { column: 'week', max: 30 })
  .add('chart', sum, { table: { node: 'season', output: 'table' } }, { group: 'habitat', column: 'count' });

async function main() {
  const provenance = new Provenance();
  const sources = {
    sightings: await provenance.import(table, sightings, 'sightings'),
    species: await provenance.import(table, species, 'species'),
  };
  const run = await birdsPerHabitat.run(provenance, sources);
  const chart = { step: run.steps.chart, output: 'bars' };
  for (const [bar, { label, value }] of provenance.value(chart).entries()) {
    console.log(`\n${label}: ${value} birds, from`);
    for (const { ref, elements } of trace(provenance, chart, 'bars', [bar]))
      for (const row of elements) console.log('  ', provenance.value(ref)[row]);
  }

  const stepsBefore = provenance.steps.length;
  const summer = birdsPerHabitat.change('season', { column: 'week', min: 22, max: 30 });
  const changed = await summer.run(provenance, sources, { previous: run });
  console.log('\nFrom week 22:', provenance.value({ step: changed.steps.chart, output: 'bars' }));
  console.log(`Changing the weeks ran ${provenance.steps.length - stepsBefore} of 3 operations again.`);
}

// Tests import this file without running it.
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
