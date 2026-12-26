/** Modules that run once for each item of a list. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defineComposite,
  defineEach,
  defineModule,
  Engine,
  follow,
  History,
  itemsOf,
  listOf,
  openDocument,
  Pipeline,
  recordRun,
  saveDocument,
  trace,
  verify,
} from '@vistrails/dataflow';
import { filter, table } from '../examples/birds/birds.mjs';

const tables = itemsOf(table);
const rows = (...weeks) => weeks.map((week) => ({ week }));
const read = defineModule({
  name: 'read-all',
  outputs: { tables },
  defaults: { all: [] },
  run: (_, { all }) => ({ outputs: { tables: all } }),
});
const filterEach = defineEach(filter);
const types = [read, filterEach];

const pipelineOf = (all, parameters) =>
  new Pipeline(types)
    .add('read', read, { all })
    .add('filter', filterEach, { column: 'week', ...parameters })
    .connect('read.tables', 'filter.table');

async function run(pipeline) {
  const engine = new Engine(pipeline.types);
  await engine.run(pipeline);
  const ref = pipeline.output('filter.table');
  return { engine, ref, step: engine.steps.get(ref.step), value: await engine.value(ref) };
}

test('a module runs for each item, and traces lead through the right one', async () => {
  const pipeline = pipelineOf([rows(1, 5, 9), rows(), rows(6, 2)], { min: 3, max: 10 });
  const { engine, ref, step, value } = await run(pipeline);
  assert.deepEqual(value, [rows(5, 9), [], rows(6)]);
  assert.deepEqual([step.type, step.outputs.table.elements], ['table.filter.each/1', { 'table[]': 3, rows: 3 }]);
  const originOf = async (set, element) => {
    const [{ elements, isSource }] = await trace(engine, ref, set, [element]);
    return [elements, isSource];
  };
  assert.deepEqual(await originOf('table[]', 2), [[2], true]);
  // The only row of the third table is the fourth of all rows before.
  assert.deepEqual(await originOf('rows', 2), [[3], true]);
  const from = pipeline.output('read.tables');
  const descendants = await follow(engine, { from, set: 'rows', elements: [0, 1, 3] }, { to: ref, set: 'rows' });
  assert.deepEqual(descendants, { elements: [0, 2], isComplete: true });
});

test('the record has the parameters that all items share, and can be checked', async () => {
  // Without limits, each table gives its own.
  const pipeline = pipelineOf([rows(1, 5), rows(1, 7)], { min: undefined });
  const { engine, step, value } = await run(pipeline);
  assert.deepEqual(step.parameters, { column: 'week', min: 1 });
  assert.deepEqual(value, [rows(1, 5), rows(1, 7)]);
  const history = History.start(pipeline.toJSON());
  recordRun(history, history.current, pipeline, engine.steps);
  const { steps } = openDocument(saveDocument({ history }));
  const reopened = new Engine(types, { steps });
  assert.deepEqual(await reopened.value(pipeline.output('filter.table')), value);
  assert.deepEqual([...(await verify(reopened, pipeline)).values()], ['verified', 'verified']);
});

test('a list can be empty, and a failure says which item it is about', async () => {
  const { value, step } = await run(pipelineOf([]));
  assert.deepEqual([value, step.parameters], [[], { column: 'week' }]);
  const broken = defineModule({
    name: 'broken',
    inputs: { table },
    outputs: { table },
    run({ table }) {
      if (!table.length) throw Error('No rows');
      return { outputs: { table } };
    },
  });
  const each = defineEach(broken);
  const pipeline = new Pipeline([read, each])
    .add('read', read, { all: [rows(1), rows()] })
    .add('broken', each)
    .connect('read.tables', 'broken.table');
  await assert.rejects(new Engine(pipeline.types).run(pipeline), /^RunError: Item 2: No rows$/);
});

test('several lists go together, and other inputs are the same for all items', async () => {
  const numbers = listOf('numbers');
  const source = (name, value, type) =>
    defineModule({ name, outputs: { out: type }, run: () => ({ outputs: { out: value } }) });
  const scale = defineModule({
    name: 'scale',
    inputs: { values: numbers, factor: numbers, offset: numbers },
    outputs: { out: numbers },
    run: ({ values, factor, offset }) => ({
      outputs: { out: values.map((value) => value * factor[0] + offset[0]) },
      relations: [
        { input: 'values', from: 'numbers', output: 'out', to: 'numbers', map: { kind: 'same' } },
        {
          input: 'offset',
          from: 'numbers',
          output: 'out',
          to: 'numbers',
          map: { kind: 'pairs', pairs: Uint32Array.from(values.flatMap((_, i) => [0, i])) },
        },
      ],
    }),
  });
  assert.throws(() => defineEach(scale), /Say which inputs/);
  assert.throws(() => defineEach(scale, { over: 'value' }), /no input "value"/);
  const each = defineEach(scale, { over: ['values', 'factor'], name: 'scale-all' });
  const build = (factors) => {
    const all = [
      source('a', [[1, 2], [3]], itemsOf(numbers)),
      source('b', factors, itemsOf(numbers)),
      source('c', [5], numbers),
      each,
    ];
    return all
      .reduce((pipeline, type) => pipeline.add(type.name, type), new Pipeline(all))
      .connect('a.out', 'scale-all.values')
      .connect('b.out', 'scale-all.factor')
      .connect('c.out', 'scale-all.offset');
  };
  const pipeline = build([[10], [100]]);
  const engine = new Engine(pipeline.types);
  await engine.run(pipeline);
  const ref = pipeline.output('scale-all.out');
  assert.deepEqual(await engine.value(ref), [[15, 25], [305]]);
  const origins = await trace(engine, ref, 'numbers', [2]);
  const found = origins.map(({ ref, elements }) => [engine.steps.get(ref.step).type, elements]);
  assert.deepEqual(found.toSorted(), [
    ['a/1', [2]],
    ['c/1', [0]],
  ]);
  const wrong = build([[10]]);
  await assert.rejects(new Engine(wrong.types).run(wrong), /same length/);
  // A list does not fit where a single value goes.
  assert.throws(() => pipeline.connect('a.out', 'scale-all.offset'), /takes numbers, not numbers\[\]/);
});

test('views and composites cannot run for each item', () => {
  assert.throws(() => defineEach(defineModule({ name: 'chart', inputs: { table } })), /can draw a whole list/);
  const inside = new Pipeline([filter]).add('filter', filter);
  const made = defineComposite({
    name: 'made',
    pipeline: inside,
    inputs: { table: 'filter.table' },
    outputs: { table: 'filter.table' },
  });
  assert.throws(() => defineEach(made), /made of modules/);
});

test('what a data type says about one value, a list says about all', () => {
  const named = { ...table, summary: (value) => value.length, bytes: (value) => 10 * value.length };
  const all = itemsOf(named);
  assert.deepEqual([all.summary([rows(1), rows(1, 2)]), all.bytes([rows(1), rows(1, 2)])], [[1, 2], 30]);
  const nested = itemsOf(all);
  assert.deepEqual(nested.elements([[rows(1), rows(2)], [rows(3)]]), { 'table[][]': 2, 'table[]': 3, rows: 3 });
});
