import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine, follow, NO_ELEMENT, Pipeline, statusOf, stepOf, trace, typeId, verify } from '@vistrails/dataflow';
import { birdModules, birdsPerHabitat, chart, filter, join, readTable, sum } from '../examples/birds/birds.mjs';

const save = (value) => JSON.parse(JSON.stringify(value));
const barsOf = (pipeline) => ({ step: pipeline.signatures.get('count'), output: 'bars' });
const tableOf = (pipeline, name) => ({ step: pipeline.signatures.get(name), output: 'table' });

/** Run a pipeline, and list the types that ran. */
async function run(engine, pipeline, options) {
  const ran = [];
  await engine.run(pipeline, { ...options, finished: ({ type }) => ran.push(type.split('/')[0]) });
  return ran;
}

const number = { name: 'number', parts: (value) => ({ value }), elements: () => ({}), summary: (value) => value };
/** A module on numbers. */
const module = (name, inputs, compute, more) => ({
  name,
  version: 1,
  inputs: Object.fromEntries(inputs.map((port) => [port, { type: number }])),
  outputs: { value: number },
  resolve: (parameters) => ({ ...parameters }),
  run: (given, parameters, progress) => ({ outputs: { value: compute(given, parameters, progress) } }),
  ...more,
});
const start = module('start', [], (_, { value }) => value);

test('only what changed runs again, and going back runs nothing', async () => {
  const engine = new Engine(birdModules);
  assert.deepEqual(await run(engine, birdsPerHabitat), [
    'table.read',
    'table.read',
    'table.join',
    'table.filter',
    'table.sum',
  ]);
  assert.deepEqual(await engine.value(barsOf(birdsPerHabitat)), [
    { label: 'grassland', value: 11 },
    { label: 'woodland', value: 10 },
  ]);
  const summer = birdsPerHabitat.configure('season', { column: 'week', min: 22 });
  assert.equal(statusOf(summer, engine.steps).get('join'), 'done');
  assert.equal(statusOf(summer, engine.steps).get('season'), 'outdated');
  assert.equal(statusOf(summer, engine.steps).get('chart'), 'outdated');
  assert.deepEqual(await run(engine, summer), ['table.filter', 'table.sum']);
  assert.equal(statusOf(summer, engine.steps).get('chart'), 'done');
  // The record has the default that the data decided, and the pipeline does not.
  assert.equal(stepOf(summer, engine.steps, 'season').parameters.max, 35);
  assert.equal(summer.find('season').parameters.max, undefined);
  assert.deepEqual(await run(engine, birdsPerHabitat), []);
});

test('targets and missing inputs limit what runs', async () => {
  const engine = new Engine(birdModules);
  assert.deepEqual(await run(engine, birdsPerHabitat, { targets: ['species'] }), ['table.read']);
  const partial = birdsPerHabitat.remove('sightings');
  assert.deepEqual(await run(engine, partial), []);
  assert.deepEqual([...statusOf(partial, engine.steps).values()], ['done', ...Array(4).fill('incomplete')]);
});

test('what finished before a failure is kept', async () => {
  const engine = new Engine(birdModules);
  const wrong = birdsPerHabitat.configure('season', {});
  await assert.rejects(run(engine, wrong), /Choose a column/);
  assert.equal(statusOf(wrong, engine.steps).get('join'), 'done');
  assert.deepEqual(await run(engine, birdsPerHabitat), ['table.filter', 'table.sum']);
});

test('running modules report progress', async () => {
  const slow = module('slow', [], (_, __, progress) => (progress('half'), 1));
  const reports = [];
  const progress = (...report) => reports.push(report);
  await new Engine([slow]).run(new Pipeline([slow]).add('a', slow), { progress });
  assert.deepEqual(reports, [['a', 'half']]);
});

test('a bar is traced to the rows of both joined tables', async () => {
  const engine = new Engine(birdModules);
  await engine.run(birdsPerHabitat);
  const rows = (name, elements) => ({ ref: tableOf(birdsPerHabitat, name), set: 'rows', elements, isSource: true });
  const originsOf = async (bar) => {
    const origins = await trace(engine, barsOf(birdsPerHabitat), 'bars', [bar]);
    return origins.sort((a, b) => b.elements.length - a.elements.length);
  };
  assert.deepEqual(await originsOf(0), [rows('sightings', [0, 2]), rows('species', [0])]);
  assert.deepEqual(await originsOf(1), [rows('sightings', [1, 3, 4]), rows('species', [1, 2])]);
});

test('selected rows are followed to the bars that they became', async () => {
  const engine = new Engine(birdModules);
  await engine.run(birdsPerHabitat);
  const bars = barsOf(birdsPerHabitat);
  const barsFrom = (name, elements) =>
    follow(engine, { from: tableOf(birdsPerHabitat, name), set: 'rows', elements }, { to: bars, set: 'bars' });
  assert.deepEqual(await barsFrom('sightings', [2]), { elements: [0], isComplete: true });
  assert.deepEqual(await barsFrom('sightings', [0, 1]), { elements: [0, 1], isComplete: true });
  // The first has no species, and the filter drops the second.
  assert.deepEqual(await barsFrom('sightings', [5, 6]), { elements: [], isComplete: true });
  assert.deepEqual(await barsFrom('species', [2]), { elements: [1], isComplete: true });
  await assert.rejects(barsFrom('species', [3]), RangeError);

  // Following and tracing agree on every pair of a row and a bar.
  for (const [name, count] of [
    ['sightings', 7],
    ['species', 3],
  ])
    for (let row = 0; row < count; row++)
      for (const bar of [0, 1]) {
        const origins = await trace(engine, bars, 'bars', [bar]);
        const { step } = tableOf(birdsPerHabitat, name);
        const isTraced = origins.some(({ ref, elements }) => ref.step === step && elements.includes(row));
        assert.equal((await barsFrom(name, [row])).elements.includes(bar), isTraced);
      }
});

test('a trace says so when a module does not explain its result', async () => {
  const silent = { ...filter, run: (...given) => ({ outputs: filter.run(...given).outputs }) };
  const types = [readTable, join, silent, sum, chart];
  const engine = new Engine(types);
  const pipeline = new Pipeline(types, birdsPerHabitat.toJSON());
  await engine.run(pipeline);
  const [origin] = await trace(engine, barsOf(pipeline), 'bars', [0]);
  assert.deepEqual([origin.ref.step, origin.isSource], [pipeline.signatures.get('season'), false]);
  const from = { from: tableOf(pipeline, 'species'), set: 'rows', elements: [0] };
  assert.deepEqual(await follow(engine, from, { to: barsOf(pipeline), set: 'bars' }), {
    elements: [],
    isComplete: false,
  });
});

test('relations that do not fit the data are refused, and leave no step', async () => {
  const relation = (map, more) => ({ input: 'table', from: 'rows', output: 'table', to: 'rows', map, ...more });
  const table = (targets) => ({ kind: 'table', targets: Uint32Array.from(targets) });
  const pairs = (list) => ({ kind: 'pairs', pairs: Uint32Array.from(list) });
  for (const wrong of [
    relation(table([0])),
    relation(table([0, 1, NO_ELEMENT])),
    relation(pairs([0])),
    relation(pairs([3, 0])),
    relation({ kind: 'offset', offset: 1 }),
    relation({ kind: 'same' }, { from: 'columns' }),
  ]) {
    const type = { ...filter, run: () => ({ outputs: { table: [{}] }, relations: [wrong] }) };
    const types = [readTable, type];
    const pipeline = new Pipeline(types)
      .add('species', readTable, birdsPerHabitat.find('species').parameters)
      .add('some', type, { column: 'habitat', min: 0, max: 1 })
      .connect('species.table', 'some.table');
    const engine = new Engine(types);
    await assert.rejects(engine.run(pipeline), /relation/);
    assert.equal(engine.steps.size, 1);
  }
});

test('a saved record is opened, and data is computed when something needs it', async () => {
  const first = new Engine(birdModules);
  await first.run(birdsPerHabitat);
  const engine = new Engine(birdModules, { steps: save([...first.steps.values()]) });
  assert.deepEqual(await run(engine, birdsPerHabitat), []);
  assert.deepEqual(await engine.value(barsOf(birdsPerHabitat)), await first.value(barsOf(birdsPerHabitat)));

  const steps = save([...first.steps.values()]);
  steps.at(-1).outputs.bars.id = 'sha256:0';
  const damaged = new Engine(birdModules, { steps });
  await assert.rejects(damaged.value(barsOf(birdsPerHabitat)), /another result/);
});

test('a module can restore its outputs from the record without running', async () => {
  const runs = [];
  const double = module('double', ['value'], ({ value }) => (runs.push('double'), 2 * value), {
    restore: ({ value }) => ({ outputs: { value } }),
  });
  const types = [start, double];
  const pipeline = new Pipeline(types).add('a', start, { value: 3 }).add('b', double).connect('a.value', 'b.value');
  const first = new Engine(types);
  await first.run(pipeline);
  const result = { step: pipeline.signatures.get('b'), output: 'value' };
  const steps = save([...first.steps.values()]);
  assert.equal(await new Engine(types, { steps }).value(result), 6);
  assert.equal(runs.length, 1);
  steps[1].outputs.value.summary = 7;
  await assert.rejects(new Engine(types, { steps }).value(result), /another result/);
});

test('a cache serves other engines, and damaged entries are computed again', async () => {
  const entries = new Map();
  const cache = {
    get: async (signature) => structuredClone(entries.get(signature)),
    put: async (signature, entry) => entries.set(signature, structuredClone(entry)),
  };
  const ran = [];
  const slow = {
    ...sum,
    isSlow: true,
    run: (...given) => (ran.push('sum'), sum.run(...given)),
  };
  const types = [readTable, join, filter, slow, chart];
  const pipeline = new Pipeline(types, birdsPerHabitat.toJSON());
  await new Engine(types, { cache }).run(pipeline);
  // Quick modules are not worth keeping.
  assert.deepEqual([...entries.keys()], [pipeline.signatures.get('count')]);
  const second = new Engine(types, { cache });
  await second.run(pipeline);
  assert.equal(ran.length, 1);
  assert.equal((await trace(second, barsOf(pipeline), 'bars', [0])).length, 2);
  [...entries.values()][0].result.outputs.bars[0].value = 0;
  const third = new Engine(types, { cache });
  await third.run(pipeline);
  assert.equal(ran.length, 2);
  assert.equal((await third.value(barsOf(pipeline)))[0].value, 11);
  const failing = { get: async () => assert.fail(), put: async () => assert.fail() };
  await new Engine(types, { cache: failing }).run(pipeline);
  assert.equal(ran.length, 3);
});

test('a cache does not mix results of different random draws', async () => {
  const entries = new Map();
  const cache = {
    get: async (signature) => structuredClone(entries.get(signature)),
    put: async (signature, entry) => entries.set(signature, structuredClone(entry)),
  };
  let draws = 0;
  const ran = [];
  const slow = (name) => module(name, ['value'], ({ value }) => (ran.push(name), 2 * value), { isSlow: true });
  const draw = module('draw', ['value'], ({ value }) => value + ++draws, { isDeterministic: false });
  const between = module('between', ['value'], ({ value }) => value);
  const types = [start, draw, between, slow('after'), slow('beside')];
  const [, , , after, beside] = types;
  const pipeline = new Pipeline(types)
    .add('start', start, { value: 10 })
    .add('draw', draw)
    .add('between', between)
    .add('after', after)
    .add('beside', beside)
    .connect('start.value', 'draw.value')
    .connect('draw.value', 'between.value')
    .connect('between.value', 'after.value')
    .connect('start.value', 'beside.value');
  for (const expected of [22, 24]) {
    const engine = new Engine(types, { cache });
    await engine.run(pipeline);
    assert.equal(await engine.value(pipeline.output('after.value')), expected);
    // In one engine, the draw stays.
    await engine.run(pipeline);
    assert.equal(draws, expected / 2 - 10);
  }
  assert.deepEqual([...entries.keys()], [pipeline.signatures.get('beside')]);
  assert.deepEqual(ran.sort(), ['after', 'after', 'beside']);
});

test('verifying repeats every module, and explains what differs', async () => {
  const engine = new Engine(birdModules);
  await engine.run(birdsPerHabitat);
  const verdicts = async (types, pipeline = birdsPerHabitat) => {
    const changed = new Engine(types, { steps: save([...engine.steps.values()]) });
    return [...(await verify(changed, new Pipeline(types, pipeline.toJSON()))).values()];
  };
  assert.deepEqual(await verdicts(birdModules), Array(5).fill('verified'));
  const other = { ...join, run: () => ({ outputs: { table: [] } }) };
  assert.deepEqual(await verdicts([readTable, other, filter, sum, chart]), [
    'verified',
    'verified',
    'different',
    'unverified',
    'unverified',
  ]);
  const failing = { ...sum, run: () => assert.fail() };
  assert.equal((await verdicts([readTable, join, filter, failing, chart])).at(-1), 'unverified');
  const later = birdsPerHabitat.configure('season', { column: 'week' });
  assert.deepEqual((await verdicts(birdModules, later)).slice(-2), ['unverified', 'unverified']);
});

test('verifying accepts rounding that a module allows, and takes over random results', async () => {
  let error = 0;
  const third = module('third', ['value'], ({ value }) => value / 3 + error, {
    restore: ({ value }) => ({ outputs: { value } }),
    isClose: (a, b) => Math.abs(a.value - b.value) < 1e-9,
  });
  const noise = module('noise', ['value'], ({ value }) => value + Math.random(), {
    isDeterministic: false,
    restore: ({ value }) => ({ outputs: { value } }),
  });
  const twice = module('twice', ['value'], ({ value }) => 2 * value);
  const types = [start, third, noise, twice];
  const pipeline = new Pipeline(types)
    .add('start', start, { value: 1 })
    .add('noise', noise)
    .add('third', third)
    .add('twice', twice)
    .connect('start.value', 'noise.value')
    .connect('noise.value', 'third.value')
    .connect('third.value', 'twice.value');
  const engine = new Engine(types);
  await engine.run(pipeline);
  const verdicts = async () => [...(await verify(engine, pipeline)).values()];
  assert.deepEqual(await verdicts(), ['verified', 'recorded', 'verified', 'verified']);
  error = 1e-12;
  assert.deepEqual(await verdicts(), ['verified', 'recorded', 'close', 'verified']);
  error = 1;
  assert.deepEqual(await verdicts(), ['verified', 'recorded', 'different', 'unverified']);
  assert.equal(typeId(third), 'third/1');
});

/** A chain of modules that each make some bytes. Every run is noted. */
function chain(changes = {}) {
  const ran = [];
  const bytes = { name: 'bytes', parts: (value) => ({ value }), elements: ({ length }) => ({ bytes: length }) };
  const types = ['a', 'b', 'c', 'd'].map((name, i) => ({
    name,
    version: 1,
    inputs: i ? { value: { type: bytes } } : {},
    outputs: { value: bytes },
    resolve: () => ({}),
    async run({ value = new Uint8Array(100) }) {
      ran.push(name);
      await Promise.resolve();
      return { outputs: { value: value.map((byte) => byte + 1) } };
    },
    ...changes[name],
  }));
  let pipeline = new Pipeline(types);
  types.forEach((type, i) => {
    pipeline = pipeline.add(type.name, type);
    if (i) pipeline = pipeline.connect(`${types[i - 1].name}.value`, `${type.name}.value`);
  });
  const value = (engine, name) => engine.value({ step: pipeline.signatures.get(name), output: 'value' });
  /** What has to run to get a value. */
  const costOf = async (engine, name) => {
    ran.length = 0;
    await value(engine, name);
    return ran.join('');
  };
  return { types, pipeline, ran, value, costOf };
}

test('an engine forgets old results, and makes them again', async () => {
  const { types, pipeline, ran, value, costOf } = chain();
  const engine = new Engine(types, { maxBytes: 250 });
  await engine.run(pipeline);
  assert.equal(ran.join(''), 'abcd');
  // The record is complete, so nothing runs again by itself.
  assert.ok([...statusOf(pipeline, engine.steps).values()].every((status) => status === 'done'));
  assert.deepEqual(await run(engine, pipeline), []);
  assert.equal(await costOf(engine, 'd'), '');
  assert.equal(await costOf(engine, 'b'), 'ab');
  assert.equal((await value(engine, 'b'))[0], 2);
  // Using a result keeps it: after b, d is the older one.
  assert.equal(await costOf(engine, 'c'), 'c');
  assert.equal(await costOf(engine, 'b'), '');
  assert.deepEqual([...(await verify(engine, pipeline)).values()], Array(4).fill('verified'));

  const unlimited = new Engine(types);
  await unlimited.run(pipeline);
  assert.equal(await costOf(unlimited, 'a'), '');
});

test('several requests for a forgotten result make it once', async () => {
  const { types, pipeline, ran, value } = chain();
  // Even a single result is over this limit, and the latest still stays.
  const engine = new Engine(types, { maxBytes: 1 });
  await engine.run(pipeline);
  ran.length = 0;
  const [first, second] = await Promise.all([value(engine, 'c'), value(engine, 'c'), value(engine, 'b')]);
  assert.equal(first, second);
  assert.equal(ran.join(''), 'abc');
});

test('slow results are forgotten last, and random ones never', async () => {
  const slow = chain({ a: { isSlow: true } });
  const engine = new Engine(slow.types, { maxBytes: 250 });
  await engine.run(slow.pipeline);
  assert.equal(await slow.costOf(engine, 'a'), '');
  assert.equal(await slow.costOf(engine, 'c'), 'bc');

  const random = chain({ a: { isDeterministic: false }, b: { isDeterministic: false } });
  const small = new Engine(random.types, { maxBytes: 1 });
  await small.run(random.pipeline);
  assert.equal(await random.costOf(small, 'a'), '');
  assert.equal(await random.costOf(small, 'c'), 'c');
});

test('a data type can say how large its values are', async () => {
  const large = { name: 'large', parts: () => ({ id: 1 }), elements: () => ({}), bytes: () => 200 };
  const read = { ...start, name: 'read', outputs: { large, value: number }, run: () => ({ outputs: { value: 1 } }) };
  const types = [read, start];
  const pipeline = new Pipeline(types)
    .add('a', read, { value: 1 })
    .add('b', read, { value: 2 })
    .add('c', start, { value: 3 });
  let count = 0;
  read.run = () => (count++, { outputs: { large: {}, value: 1 } });
  const engine = new Engine(types, { maxBytes: 300 });
  await engine.run(pipeline);
  await engine.value({ step: pipeline.signatures.get('b'), output: 'value' });
  assert.equal(count, 2);
  await engine.value({ step: pipeline.signatures.get('a'), output: 'value' });
  assert.equal(count, 3);
});
