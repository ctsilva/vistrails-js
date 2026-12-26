/** Files that have the data too. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  defineEach,
  defineModule,
  Engine,
  History,
  itemsOf,
  openFile,
  packDocument,
  Pipeline,
  pruneFile,
  recordRun,
  saveDocument,
  trace,
  verify,
} from '@vistrails/dataflow';

const points = {
  name: 'points',
  parts: ({ xs, names }) => ({ xs, names }),
  elements: ({ xs }) => ({ points: xs.length }),
};
const source = { xs: Float64Array.of(1, 2.5, NaN, 4), names: ['a', 'b', 'é', null] };

/** A source outside, which can be out of reach, and modules that count how often they run. */
function createTypes({ isReachable = true } = {}) {
  const ran = [];
  const read = defineModule({
    name: 'read',
    outputs: { points },
    defaults: { url: 'here' },
    run() {
      ran.push('read');
      if (!isReachable) throw Error('Not found');
      return { outputs: { points: source } };
    },
  });
  const pick = (name, isDeterministic) =>
    defineModule({
      name,
      inputs: { points },
      outputs: { points },
      defaults: { from: 1 },
      isDeterministic,
      run({ points: { xs, names } }, { from }) {
        ran.push(name);
        const start = isDeterministic === false ? from + Math.random() : from;
        const kept = xs.slice(from).map((x) => x * start);
        const pairs = Uint32Array.from([...kept.keys()].flatMap((i) => [i + from, i]));
        const ends = { input: 'points', from: 'points', output: 'points', to: 'points' };
        return {
          outputs: { points: { xs: kept, names: names.slice(from) } },
          relations: [{ ...ends, map: { kind: 'pairs', pairs } }],
        };
      },
    });
  return { types: [read, pick('pick', true), pick('shake', false)], ran };
}

const pipelineOf = (types) =>
  new Pipeline(types)
    .add('read', types[0])
    .add('shake', types[2])
    .add('pick', types[1])
    .connect('read.points', 'shake.points')
    .connect('shake.points', 'pick.points');

async function make(options) {
  const { types } = createTypes();
  const pipeline = pipelineOf(types);
  const engine = new Engine(types);
  await engine.run(pipeline);
  const history = History.start(pipeline.toJSON(), { who: 'Ana' });
  recordRun(history, history.current, pipeline, engine.steps);
  const packed = await packDocument(engine, saveDocument({ history, extra: { a: 1 } }), options);
  const value = await engine.value(pipeline.output('pick.points'));
  return { ...packed, value };
}

/** Another computer, without the source. */
async function reopen(file, setup = createTypes({ isReachable: false })) {
  const opened = await openFile(file, { who: 'Ben' });
  const engine = new Engine(setup.types, opened);
  const pipeline = new Pipeline(setup.types, opened.history.state);
  return { ...setup, ...opened, engine, pipeline, ref: pipeline.output('pick.points') };
}

const packedSteps = ({ steps, data }) => steps.filter((step) => data.has(step)).map(({ type }) => type);

test('a file with its data works where the source is out of reach', async () => {
  const { file, missing, value } = await make();
  assert.deepEqual(missing, []);
  const other = await reopen(file);
  assert.deepEqual([other.extra, other.history.who], [{ a: 1 }, 'Ben']);
  // The last one can be computed again.
  assert.deepEqual(packedSteps(other), ['read/1', 'shake/1']);
  assert.deepEqual(await other.engine.value(other.ref), value);
  assert.deepEqual(other.ran, ['pick']);
  const [{ elements }] = await trace(other.engine, other.ref, 'points', [0]);
  assert.deepEqual(elements, [2]);
  const verdicts = await verify(other.engine, other.pipeline);
  assert.deepEqual([...verdicts.values()], ['recorded', 'recorded', 'verified']);

  // New work goes on from the data in the file.
  other.ran.length = 0;
  await other.engine.run(other.pipeline.configure('pick', { from: 2 }));
  assert.deepEqual(other.ran, ['pick']);
});

test('with all results, nothing runs', async () => {
  const { file, value } = await make({ data: 'all' });
  const other = await reopen(file);
  assert.equal(packedSteps(other).length, 3);
  assert.deepEqual(await other.engine.value(other.ref), value);
  assert.deepEqual(other.ran, []);
});

test('the data survives when someone without the modules saves the file again', async () => {
  const { file, value } = await make();
  const stranger = await reopen(file, { types: [], ran: [] }).catch((error) => error);
  assert.match(stranger.message, /Unknown module type/);
  const opened = await openFile(file);
  const again = await packDocument(new Engine([], opened), saveDocument(opened));
  assert.deepEqual(again.missing, []);
  const other = await reopen(again.file);
  assert.deepEqual(await other.engine.value(other.ref), value);
});

test('data can be pruned, and the history stays', async () => {
  const { file } = await make({ data: 'all' });
  const sizes = [];
  const smaller = await pruneFile(file, {
    keep({ type }, bytes) {
      sizes.push(bytes);
      return type === 'read/1';
    },
  });
  const empty = await pruneFile(smaller);
  assert.ok(empty.size < smaller.size && smaller.size < file.size);
  assert.ok(sizes.length === 3 && sizes.every((size) => size > 0));
  const [before, after, last] = await Promise.all([file, smaller, empty].map((one) => openFile(one)));
  assert.deepEqual([packedSteps(before).length, packedSteps(after), packedSteps(last)], [3, ['read/1'], []]);
  for (const { history, extra, steps } of [after, last]) {
    assert.deepEqual(history.toJSON(), before.history.toJSON());
    assert.deepEqual([extra, steps], [before.extra, before.steps]);
  }
  // Without its data, the source is needed again.
  const other = await reopen(empty);
  await assert.rejects(other.engine.value(other.ref), /Not found/);
  await assert.rejects(pruneFile(new Blob(['{}'])), /not a .vt file/);
});

test('changed or damaged data is never used', async () => {
  const { file } = await make();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  // Small arrays are stored as they are, right after their names.
  const at = text.indexOf('.Float64Array') + '.Float64Array'.length;
  bytes[at] ^= 1;
  const other = await reopen(new Blob([bytes]));
  await assert.rejects(other.engine.value(other.pipeline.output('read.points')), /Not found/);
  // The rest of the file is fine.
  await other.engine.value(other.ref);
  await assert.rejects(openFile(file.slice(0, file.size - 40)), /The file is damaged/);
});

test('what cannot be packed is reported, and the rest is saved', async () => {
  const counts = { name: 'counts', parts: (map) => Object.fromEntries(map), elements: () => ({}) };
  const packable = { ...counts, pack: (map) => [...map], unpack: (list) => new Map(list) };
  const all = [];
  for (const type of [counts, packable, itemsOf(packable)]) {
    const map = new Map([['a', 1]]);
    const value = type.name === 'counts' ? map : [map, map];
    const count = defineModule({ name: 'count', outputs: { out: type }, run: () => ({ outputs: { out: value } }) });
    const pipeline = new Pipeline([count]).add('count', count);
    const engine = new Engine([count]);
    await engine.run(pipeline);
    const history = History.start(pipeline.toJSON());
    recordRun(history, history.current, pipeline, engine.steps);
    const { file, missing } = await packDocument(engine, saveDocument({ history }));
    const opened = await openFile(file);
    all.push(missing.map(({ reason }) => reason));
    if (!missing.length) assert.deepEqual(await new Engine([count], opened).value(pipeline.output('count.out')), value);
  }
  assert.deepEqual(all, [['A Map needs a data type with "pack" and "unpack"'], [], []]);
});

const hasPython = spawnSync('python3', ['--version']).status === 0;

test('other programs can open the file, and an original one is recognized', { skip: !hasPython }, async () => {
  const { file } = await make();
  const folder = mkdtempSync(join(tmpdir(), 'packed-'));
  try {
    const path = join(folder, 'study.vt');
    writeFileSync(path, new Uint8Array(await file.arrayBuffer()));
    const run = (...args) => execFileSync('python3', ['-c', ...args], { encoding: 'utf8' });
    const code = 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); print(z.testzip(), *z.namelist())';
    const [damaged, history, ...names] = run(code, path).trim().split(' ');
    assert.deepEqual([damaged, history], ['None', 'history.json']);
    assert.ok(names.every((name) => /^(data|arrays|relations)\/[0-9a-f]{64}\.\w+$/.test(name)));
    // And the other way around.
    const write = `import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('vistrail', '<vistrail/>')`;
    run(write, path);
    await assert.rejects(openFile(new Blob([readFileSync(path)])), /original VisTrails/);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('a file without data opens in the same way', async () => {
  const history = History.start(new Pipeline([]).toJSON());
  const { data, ...opened } = await openFile(new Blob([saveDocument({ history })]));
  assert.equal(data, undefined);
  assert.equal(opened.history.versions.length, 1);
});

test('lists of items are packed with their relations', async () => {
  const { types } = createTypes();
  const all = defineModule({
    name: 'all',
    outputs: { out: itemsOf(points) },
    run: () => ({ outputs: { out: [source, source] } }),
  });
  const each = defineEach(types[1]);
  const pipeline = new Pipeline([all, each]).add('all', all).add('each', each).connect('all.out', 'each.points');
  const engine = new Engine([all, each]);
  await engine.run(pipeline);
  const history = History.start(pipeline.toJSON());
  recordRun(history, history.current, pipeline, engine.steps);
  const { file, missing } = await packDocument(engine, saveDocument({ history }), { data: 'all' });
  assert.deepEqual(missing, []);
  const other = new Engine([all, each], await openFile(file));
  const ref = pipeline.output('each.points');
  assert.deepEqual(await trace(other, ref, 'points', [3]), await trace(engine, ref, 'points', [3]));
});
