import assert from 'node:assert/strict';
import test from 'node:test';
import { Dataflow, History, Provenance, replay, trace } from '@faceta/dataflow';
import { birdsPerHabitat, filter, join, sightings, species, sum, table } from '../examples/birds.mjs';

const operations = [join, filter, sum];

async function example() {
  const provenance = new Provenance();
  const sources = {
    sightings: await provenance.import(table, sightings, 'sightings'),
    species: await provenance.import(table, species, 'species'),
  };
  const run = await birdsPerHabitat.run(provenance, sources);
  const summer = birdsPerHabitat.change('season', { column: 'week', min: 22 });
  const changed = await summer.run(provenance, sources, { previous: run });
  const history = History.start(run, 'Spring').add(changed, 'Summer').select(0).add(run, 'Again');
  return { provenance, sources, history };
}

const save = (value) => JSON.parse(JSON.stringify(value));

test('a history branches and never changes', async () => {
  const { history } = await example();
  assert.deepEqual(
    history.versions.map(({ parent }) => parent),
    [null, 0, 0],
  );
  assert.equal(history.current.label, 'Again');
  const renamed = history.rename(1, 'Late');
  assert.equal(renamed.versions[1].label, 'Late');
  assert.equal(history.versions[1].label, 'Summer');
  assert.deepEqual(save(new History(save(history))), save(history));
  assert.throws(() => history.select(3), /no such version/);
  assert.throws(() => history.rename(0, ' '), /name/);
  const saved = save(history);
  for (const change of [
    (h) => (h.versions[1].parent = 2),
    (h) => (h.versions[1].id = 2),
    (h) => (h.versions[0].parent = 0),
    (h) => (h.versions[2].created = 'now'),
    (h) => (h.current = 9),
  ]) {
    const damaged = save(saved);
    change(damaged);
    assert.throws(() => new History(damaged));
  }
});

test('a saved record is reopened, and missing data is computed when needed', async () => {
  const { provenance, history } = await example();
  const opened = await Provenance.open(save(provenance.steps));
  const { run } = new History(save(history)).versions[1];
  const flow = new Dataflow(operations, run.dataflow);
  flow.assertRun(opened, run);
  const chart = { step: run.steps.chart, output: 'bars' };
  assert.throws(() => opened.value(chart), /not available/);
  await assert.rejects(opened.restore(run.steps.chart, operations), /import\/1 is not available/);
  await opened.provide(table, sightings);
  await opened.provide(table, species);
  await assert.rejects(opened.provide(table, []), /does not contain/);

  // A change after opening computes the join again, but adds no step for it.
  const count = opened.steps.length;
  const changed = await flow.change('season', { column: 'week', max: 20 }).run(opened, run.sources, { previous: run });
  assert.equal(opened.steps.length, count + 2);
  assert.equal(changed.steps.joined, run.steps.joined);

  await opened.restore(run.steps.chart, operations);
  assert.deepEqual(opened.value(chart), provenance.value(chart));
  assert.deepEqual(trace(opened, chart, 'bars', [0]), trace(provenance, chart, 'bars', [0]));
});

test('damaged records and other results are refused', async () => {
  const { provenance, history } = await example();
  for (const change of [
    (steps) => (steps[3].parameters.max = 1),
    (steps) => (steps[0].outputs.data.id = steps[1].outputs.data.id),
    (steps) => (steps[2].inputs.left.step = 1),
    (steps) => (steps[2].inputs.left.step = 2),
    (steps) => (steps[2].relations[0].from = 'columns'),
    (steps) => steps.reverse(),
  ]) {
    const steps = save(provenance.steps);
    change(steps);
    await assert.rejects(Provenance.open(steps));
  }

  const { run } = history.versions[1];
  const flow = new Dataflow(operations, run.dataflow);
  const swapped = { ...run, steps: { ...run.steps, season: run.steps.joined } };
  assert.throws(() => flow.assertRun(provenance, swapped), /does not match/);
  const old = { ...run, steps: { ...run.steps, chart: history.versions[0].run.steps.chart } };
  assert.throws(() => flow.assertRun(provenance, old), /does not match/);

  const opened = await Provenance.open(save(provenance.steps));
  await opened.provide(table, sightings);
  await opened.provide(table, species);
  const wrong = { ...sum, run: () => ({ outputs: { bars: [] } }) };
  await assert.rejects(opened.restore(run.steps.chart, [join, filter, wrong]), /another result/);
});

test('a cache serves other records, and damaged entries are computed again', async () => {
  const entries = new Map();
  const cache = {
    get: async (computation) => structuredClone(entries.get(computation)),
    put: async (computation, operation, result) => {
      if (operation !== 'table.join/1') entries.set(computation, structuredClone(result));
    },
  };
  const ran = [];
  const counted = operations.map((operation) => ({
    ...operation,
    run(...given) {
      ran.push(operation.name);
      return operation.run(...given);
    },
  }));
  const flow = new Dataflow(counted, birdsPerHabitat.toJSON());
  const chartOf = async (provenance) => {
    ran.length = 0;
    const sources = {
      sightings: await provenance.import(table, sightings, 'sightings'),
      species: await provenance.import(table, species, 'species'),
    };
    const run = await flow.run(provenance, sources);
    const chart = { step: run.steps.chart, output: 'bars' };
    return [provenance.value(chart), trace(provenance, chart, 'bars', [0])];
  };
  const first = await chartOf(new Provenance(cache));
  assert.deepEqual(ran, ['table.join', 'table.filter', 'table.sum']);
  assert.deepEqual(await chartOf(new Provenance(cache)), first);
  // The cache chose not to keep the join.
  assert.deepEqual(ran, ['table.join']);
  for (const entry of entries.values()) (entry.outputs.bars ?? entry.outputs.table).pop();
  assert.deepEqual(await chartOf(new Provenance(cache)), first);
  assert.deepEqual(ran, ['table.join', 'table.filter', 'table.sum']);
  const broken = { get: () => Promise.reject(Error('blocked')), put: () => Promise.reject(Error('full')) };
  assert.deepEqual(await chartOf(new Provenance(broken)), first);
});

test('a replay can check one version, and running nodes report progress', async () => {
  const { provenance, history } = await example();
  const { run } = history.versions[1];
  const { verdicts } = await replay(save(provenance.steps), {
    operations,
    types: [table],
    load: (id) => [sightings, species][provenance.steps.findIndex(({ outputs }) => outputs.data?.id === id)],
    targets: [run.steps.chart],
  });
  assert.deepEqual(verdicts, ['recorded', 'recorded', 'verified', 'skipped', 'skipped', 'verified', 'verified']);

  const slow = { ...sum, run: (inputs, parameters, progress) => (progress?.(0.5), sum.run(inputs, parameters)) };
  const reports = [];
  const flow = new Dataflow([join, filter, slow], birdsPerHabitat.toJSON());
  const fresh = new Provenance();
  const sources = {
    sightings: await fresh.import(table, sightings, 'sightings'),
    species: await fresh.import(table, species, 'species'),
  };
  await flow.run(fresh, sources, { progress: (...report) => reports.push(report) });
  assert.deepEqual(reports, [['chart', 0.5]]);
});
