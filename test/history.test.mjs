import assert from 'node:assert/strict';
import test from 'node:test';
import { Dataflow, History, Provenance, replay, Session, trace } from '@faceta/dataflow';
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
  const noted = history.annotate(1, ' Too few birds ').prefer(1);
  assert.equal(noted.versions[1].note, 'Too few birds');
  assert.deepEqual([noted.preferred, noted.select(0).preferred, noted.prefer(undefined).preferred], [1, 1, undefined]);
  assert.deepEqual(save(noted.annotate(1, ' ').prefer(undefined)), save(history));
  assert.deepEqual(save(new History(save(noted))), save(noted));
  assert.throws(() => history.annotate(3, 'x'), /no such version/);
  assert.equal(new Set(history.versions.map(({ uuid }) => uuid)).size, 3);
  const acted = history.add(history.current.run, 'Moved', { parent: 1, action: { type: 'move', x: 1 } });
  assert.deepEqual(save(acted).versions[3].action, { type: 'move', x: 1 });
  const hidden = acted.hide(1);
  assert.equal(hidden.current.id, 0);
  assert.deepEqual(
    [0, 1, 2, 3].map((id) => hidden.isHidden(id)),
    [false, true, false, true],
  );
  assert.deepEqual(save(hidden.reveal(1).select(3)), save(acted));
  assert.throws(() => history.hide(0), /first/);
  const saved = save(history);
  for (const change of [
    (h) => (h.versions[1].parent = 2),
    (h) => (h.versions[1].id = 2),
    (h) => (h.versions[0].parent = 0),
    (h) => (h.versions[2].created = 'now'),
    (h) => (h.current = 9),
    (h) => (h.preferred = 9),
    (h) => (h.versions[1].note = 5),
    (h) => (h.versions[1].uuid = h.versions[0].uuid),
    (h) => (h.versions[1].picture = 'https://example.com/a.png'),
    (h) => (h.versions[1].action = 'move'),
  ]) {
    const damaged = save(saved);
    change(damaged);
    assert.throws(() => new History(damaged));
  }
});

test('a session remembers where redo goes', async () => {
  const { history } = await example();
  const session = new Session({ history: save(history) });
  let changes = 0;
  const stop = session.subscribe(() => changes++);
  session.undo();
  assert.deepEqual([session.current.id, session.undoTarget, session.redoTarget], [0, null, 2]);
  session.undo();
  session.select(1);
  session.undo();
  assert.equal(session.redoTarget, 1);
  session.redo();
  assert.equal(session.current.label, 'Summer');
  assert.equal(changes, 4);
  stop();
  session.togglePreferred(1);
  assert.equal(session.document.history.preferred, 1);
  session.togglePreferred(1);
  assert.equal(session.document.history.preferred, undefined);
  assert.equal(changes, 4);
});

test('a preview becomes a version only when it is accepted', async () => {
  const { history } = await example();
  const start = { history: save(history.select(1)), names: [] };
  const session = new Session(start);
  const next = () => {
    const { document } = session;
    const grown = new History(document.history).add(history.current.run, 'Try');
    return { ...document, history: grown.toJSON() };
  };
  session.propose(next());
  assert.deepEqual([session.isPreview, session.current.label, session.undoTarget], [true, 'Try', null]);
  assert.throws(() => session.select(0), /preview/);
  assert.throws(() => session.propose(next()), /preview/);
  session.annotate(3, 'Not good');
  session.annotate(0, 'Kept');
  session.edit((document) => ({ ...document, names: ['A'] }));
  session.reject();
  assert.deepEqual([session.isPreview, session.current.id], [false, 1]);
  // Only what belonged to the preview is gone.
  assert.deepEqual(session.document, { history: save(history.select(1).annotate(0, 'Kept')), names: ['A'] });

  session.propose(next());
  session.annotate(3, 'Good');
  session.accept();
  assert.deepEqual([session.isPreview, session.current.note, session.current.parent], [false, 'Good', 1]);
  session.undo();
  assert.equal(session.redoTarget, 3);
  // Without a new version there is nothing to decide.
  session.propose({ ...session.document, history: new History(session.document.history).select(0).toJSON() });
  assert.deepEqual([session.isPreview, session.current.id], [false, 0]);
  assert.throws(() => session.propose(start), /one version/);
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
