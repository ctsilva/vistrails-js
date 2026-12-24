import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSettings,
  defineModule,
  Engine,
  History,
  listOf,
  Pipeline,
  Session,
  statusOf,
  verify,
} from '@vistrails/dataflow';
import { statusText } from '../packages/provenance-view/src/words.ts';

const numbers = listOf('numbers');
const change = (name, apply) =>
  defineModule({
    name,
    inputs: { in: numbers },
    outputs: { out: numbers },
    defaults: { by: 2 },
    run: ({ in: values }, { by }) => ({ outputs: { out: values.map((value) => apply(value, by)) } }),
  });
const read = defineModule({
  name: 'read',
  outputs: { out: numbers },
  defaults: { values: [1, 2] },
  run: (_, { values }) => ({ outputs: { out: values } }),
});
const scale = change('scale', (value, by) => value * by);
const add = change('add', (value, by) => value + by);
const look = createSettings('look');
const chart = defineModule({ name: 'chart', inputs: { in: numbers, look: look.outputs.settings } });
const all = [read, scale, add, look, chart];

/** read → scale → add → chart, and read → other */
const complete = new Pipeline(all)
  .add('read', read)
  .add('scale', scale, { by: 3 })
  .add('add', add)
  .add('look', look, { color: 'red' })
  .add('chart', chart)
  .add('other', add, { by: 1 })
  .connect('read.out', 'scale.in')
  .connect('scale.out', 'add.in')
  .connect('add.out', 'chart.in')
  .connect('look.settings', 'chart.look')
  .connect('read.out', 'other.in');
const without = (...missing) =>
  Pipeline.open(
    all.filter((type) => !missing.includes(type)),
    complete.toJSON(),
  );

test('a pipeline opens without some of its types, and loses nothing', () => {
  assert.throws(() => new Pipeline([read, add, look, chart], complete.toJSON()), /Unknown module type scale\/1/);
  for (const missing of [[scale], [read], [chart], [look], [scale, add], all]) {
    const opened = without(...missing);
    assert.deepEqual(opened.missingTypes.toSorted(), missing.map(({ name }) => `${name}/1`).toSorted());
    assert.deepEqual(opened.toJSON(), complete.toJSON());
    // So the record still fits.
    assert.deepEqual(opened.signatures, complete.signatures);
  }
  assert.deepEqual([...without(scale).unavailable], ['scale', 'add', 'chart']);
  assert.deepEqual([...complete.unavailable], []);
  assert.equal(complete.runnable, complete);
});

test('the rest of the pipeline runs', async () => {
  const opened = without(scale);
  const engine = new Engine(opened.available);
  await engine.run(opened);
  const statuses = statusOf(opened, engine.steps);
  assert.deepEqual(Object.fromEntries(statuses), {
    read: 'done',
    scale: 'unavailable',
    add: 'unavailable',
    look: 'done',
    chart: 'unavailable',
    other: 'done',
  });
  assert.deepEqual(await engine.value(opened.output('other.out')), [2, 3]);
  assert.equal(statusText(opened, 'scale', 'unavailable'), 'Missing: scale/1');
  assert.equal(statusText(opened, 'add', 'unavailable'), 'Needs a missing module');
  const verdicts = Object.fromEntries(await verify(engine, opened));
  assert.deepEqual(verdicts, { read: 'verified', scale: 'unverified', add: 'unverified', other: 'verified' });
});

test('a pipeline with unknown modules can be changed', () => {
  const opened = without(scale);
  const changed = opened.configure('other', { by: 5 }).add('more', add).connect('scale.out', 'more.in');
  assert.ok(changed.unavailable.has('more'));
  assert.deepEqual(changed.find('scale'), complete.find('scale'));
  // Without the unknown module, the ones after it are only incomplete.
  const removed = opened.remove('scale');
  assert.deepEqual([...removed.unavailable], []);
  assert.equal(statusOf(removed, new Map()).get('add'), 'incomplete');
  // A type has to be available before it can be added.
  assert.throws(() => opened.add('scale2', scale), /Unknown module type scale\/1/);
  assert.throws(() => new Pipeline([read]).add('scale', scale), /Unknown module type scale\/1/);
});

test('saved results are there again when the type comes back', async () => {
  const engine = new Engine(all);
  await engine.run(complete);
  const steps = [...engine.steps.values()];
  const poor = new Engine([read, add, look, chart], { steps });
  const opened = without(scale);
  await poor.run(opened);
  // The record stays complete, but the data cannot be made.
  assert.equal(poor.steps.size, steps.length);
  await assert.rejects(poor.value(opened.output('add.out')), /Unknown module type scale\/1/);

  const history = History.start(complete.toJSON(), 'Start').toJSON();
  const session = new Session(opened.available, { history });
  session.edit(session.pipeline.configure('other', { by: 7 }));
  session.propose('Other');
  session.accept();
  const again = new Session(all, session.acceptedDocument);
  assert.deepEqual(again.pipeline.missingTypes, []);
  const rich = new Engine(all, { steps: [...poor.steps.values()] });
  assert.deepEqual(await rich.value(again.pipeline.output('add.out')), [5, 8]);
});
