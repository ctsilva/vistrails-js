import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contentId,
  defineModule,
  digest,
  Engine,
  follow,
  listOf,
  NO_ELEMENT,
  Pipeline,
  trace,
  verify,
} from '@vistrails/dataflow';

const save = (value) => JSON.parse(JSON.stringify(value));
const rows = listOf('rows');
const relation = (map) => ({ input: 'rows', from: 'rows', output: 'rows', to: 'rows', map });
const table = (...targets) => relation({ kind: 'table', targets: Uint32Array.from(targets) });
const pairs = (...list) => relation({ kind: 'pairs', pairs: Uint32Array.from(list) });

const read = defineModule({
  name: 'read',
  outputs: { rows },
  defaults: { values: [] },
  run: (_, { values }) => ({ outputs: { rows: values } }),
});
/** A module that gives certain rows and relations. */
const pick = (values, relations, more) =>
  defineModule({
    name: 'pick',
    inputs: { rows },
    outputs: { rows },
    run: () => ({ outputs: { rows: values }, relations }),
    ...more,
  });

/** Two equal rows, of which one is chosen. */
function example(type, values = [7, 7]) {
  const pipeline = new Pipeline([read, type])
    .add('read', read, { values })
    .add('pick', type)
    .connect('read.rows', 'pick.rows');
  return { pipeline, result: pipeline.output('pick.rows'), source: pipeline.output('read.rows') };
}

async function stepsOf(type, values) {
  const engine = new Engine([read, type]);
  await engine.run(example(type, values).pipeline);
  return save([...engine.steps.values()]);
}

/** What another version of the code says about a record. */
async function check(type, steps) {
  const { pipeline } = example(type);
  return Object.fromEntries(await verify(new Engine([read, type], { steps }), pipeline));
}

test('verifying notices that an equal output now comes from another row', async () => {
  const steps = await stepsOf(pick([7], [table(0, NO_ELEMENT)]));
  assert.deepEqual(await check(pick([7], [table(0, NO_ELEMENT)]), steps), { read: 'verified', pick: 'verified' });
  const changed = pick([7], [table(NO_ELEMENT, 0)]);
  assert.deepEqual(await check(changed, steps), { read: 'verified', pick: 'other-relations' });
  assert.equal((await check(pick([7]), steps)).pick, 'other-relations');

  // The value is still right, but nobody should get the wrong row.
  const { result, source } = example(changed);
  const engine = new Engine([read, changed], { steps });
  assert.deepEqual(await engine.value(result), [7]);
  await assert.rejects(trace(engine, result, 'rows', [0]), /pick gave other relations than the recorded ones/);
  await assert.rejects(
    follow(engine, { from: source, set: 'rows', elements: [0] }, { to: result, set: 'rows' }),
    /other relations/,
  );
});

test('a record without relations says so, and can still be traced', async () => {
  const type = pick([7], [table(0, NO_ELEMENT)]);
  const steps = (await stepsOf(type)).map(({ relations, ...step }) => step);
  assert.deepEqual(await check(type, steps), { read: 'values-only', pick: 'values-only' });
  const engine = new Engine([read, type], { steps });
  assert.deepEqual((await trace(engine, example(type).result, 'rows', [0]))[0].elements, [0]);
});

test('relations are checked when a result is made again, even if the record has none', async () => {
  const type = pick([7], [table(0, NO_ELEMENT)]);
  const steps = (await stepsOf(type)).map(({ relations, ...step }) => step);
  const wrong = [table(5, NO_ELEMENT)];
  for (const more of [{}, { restore: () => ({ outputs: { rows: [7] }, relations: wrong }) }]) {
    const engine = new Engine([read, pick([7], wrong, more)], { steps });
    await assert.rejects(trace(engine, example(type).result, 'rows', [0]), /does not fit/);
  }
});

test('a cached result with damaged relations is computed again', async () => {
  const entries = new Map();
  const cache = {
    get: async (signature) => structuredClone(entries.get(signature)),
    put: async (signature, entry) => entries.set(signature, structuredClone(entry)),
  };
  let runs = 0;
  const type = pick([7], [], {
    isSlow: true,
    run: () => (runs++, { outputs: { rows: [7] }, relations: [table(0, NO_ELEMENT)] }),
  });
  const { pipeline, result } = example(type);
  const find = async () => {
    const engine = new Engine([read, type], { cache });
    await engine.run(pipeline);
    return (await trace(engine, result, 'rows', [0]))[0].elements;
  };
  assert.deepEqual([await find(), await find(), runs], [[0], [0], 1]);
  const [entry] = entries.values();
  for (const targets of [
    [NO_ELEMENT, 0],
    [5, NO_ELEMENT],
  ]) {
    entries.set(entry.step.signature, { ...entry, result: { ...entry.result, relations: [table(...targets)] } });
    assert.deepEqual(await find(), [0]);
  }
  assert.equal(runs, 3);
});

test('a random module that restores its outputs also has to give the recorded relations', async () => {
  const random = (...targets) =>
    pick([7], [table(...targets)], {
      isDeterministic: false,
      outputs: { rows: { ...rows, summary: (values) => values } },
      restore: (summaries) => ({ outputs: { rows: summaries.rows }, relations: [table(...targets)] }),
    });
  const steps = await stepsOf(random(0, NO_ELEMENT));
  assert.equal((await check(random(0, NO_ELEMENT), steps)).pick, 'recorded');
  assert.equal((await check(random(NO_ELEMENT, 0), steps)).pick, 'other-relations');
});

test('only what relations say counts, not how they say it', async () => {
  const idOf = async (...relations) => (await stepsOf(pick([1, 2, 3], relations), [1, 2, 3])).at(-1).relations;
  const same = await idOf(relation({ kind: 'same' }));
  // This is the rule in the description of the file format.
  const ends = { input: 'rows', from: 'rows', output: 'rows', to: 'rows' };
  assert.equal(same, contentId([{ ...ends, pairs: await digest(Uint32Array.of(0, 0, 1, 1, 2, 2)) }]));
  for (const relations of [
    [relation({ kind: 'offset', offset: 0 })],
    [table(0, 1, 2)],
    [pairs(0, 0, 1, 1, 2, 2)],
    [pairs(2, 2, 0, 0, 1, 1, 0, 0)],
    [pairs(2, 2), table(0, 1, NO_ELEMENT)],
  ])
    assert.equal(await idOf(...relations), same);
  const others = [
    await idOf(),
    await idOf(pairs()),
    await idOf(table(0, 2, 1)),
    await idOf(pairs(0, 0, 0, 1, 1, 1, 2, 2)),
  ];
  assert.equal(new Set([same, ...others]).size, 5);
});
