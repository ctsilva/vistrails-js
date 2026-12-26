import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Dataflow } from './dataflow.mjs';
import { History } from './history.mjs';
import { drawChart, pipeline, types } from './warm-days.mjs';

/** Counts what runs. */
function counting() {
  const ran = [];
  const counted = types.map((type) => ({
    ...type,
    run: (...given) => {
      ran.push(type.name);
      if (given[1].reach === 13) throw Error('Bad luck');
      return type.run(...given);
    },
  }));
  return [counted, ran];
}

function start() {
  const [available, ran] = counting();
  const history = History.start(pipeline.toJSON(), { who: 'Ana' });
  return { flow: new Dataflow(history, available), history, ran };
}

const labels = (steps) => steps.map(({ label }) => label);
const set = (flow, module, parameters) => flow.change(`Set ${module}`, flow.pipelineOf().configure(module, parameters));

test('each module that runs is a step, and versions share them', async () => {
  const { flow, history, ran } = start();
  await flow.run();
  assert.deepEqual(ran, ['read-days', 'smooth-days', 'count-warm-days']);
  const smooth = flow.runOf('smooth');
  const limit = set(flow, 'warm', { limit: 15 });
  assert.deepEqual(limit.how, { changed: ['warm'] });
  await Promise.all([flow.run(), flow.run()]);
  assert.equal(ran.length, 4);
  assert.equal(flow.runOf('smooth'), smooth);
  assert.deepEqual(flow.runOf('warm').how.parameters, { limit: 15 });
  assert.deepEqual(labels(history.trace(flow.runOf('warm'))), [
    'Start',
    'Set warm',
    'Read days',
    'Smooth',
    'Count warm days',
  ]);
  history.undo();
  await flow.run();
  assert.equal(ran.length, 4);
  // What depends on the data that was read
  assert.deepEqual(labels(history.usesOf(flow.runOf('read'))), ['Smooth', 'Count warm days', 'Count warm days']);
});

test('a saved history has the results, so nothing runs again', async () => {
  const { flow, history } = start();
  await flow.run();
  const days = flow.runOf('smooth').to.days.value;
  const svg = drawChart({ days, smooth: days, months: flow.runOf('warm').to.months.value }, { color: 'red' });
  flow.recordView('chart', { svg });

  const [available, ran] = counting();
  const opened = await Dataflow.open(History.open(history.save()), available);
  await opened.run();
  const run = opened.runOf('warm');
  assert.deepEqual(run.to.months.value, flow.runOf('warm').to.months.value);
  assert.deepEqual(labels(opened.history.usesOf(run)), ['Chart']);
  // The engine has the same record as before, with the relations between days and months
  assert.deepEqual(new Map(opened.engine.steps), new Map(flow.engine.steps));
  const [relation] = await opened.engine.relations(opened.pipelineOf().signatures.get('warm'));
  assert.ok(relation.map.pairs.length > 0);
  assert.deepEqual(ran, []);
});

test('what failed is recorded, and what does not depend on it still runs', async () => {
  const { flow, history } = start();
  set(flow, 'smooth', { reach: 13 });
  const [failure] = await flow.run();
  assert.deepEqual([failure.how.module, failure.how.error, failure.to], ['smooth', 'Bad luck', {}]);
  assert.ok(flow.runOf('read') && !flow.runOf('warm'));
  const { how, when } = flow.runOf('read');
  assert.ok(new Date(how.start) <= when);
  const opened = History.open(history.save());
  assert.equal(opened.steps.filter(({ how }) => how?.error).length, 1);
});
