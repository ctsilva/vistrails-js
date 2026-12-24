import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { contentId, describe, Pipeline } from '@faceta/dataflow';
import { sha256 } from '../packages/dataflow/src/sha256.ts';
import { birdModules, birdsPerHabitat, chart, filter, join, readTable, sum } from '../examples/birds.mjs';

const names = (pipeline) => pipeline.modules.map(({ name }) => name);

test('SHA-256 agrees with the platform at every block boundary', () => {
  for (const length of [0, 1, 3, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37) % 256);
    assert.equal(sha256(bytes), createHash('sha256').update(bytes).digest('hex'));
  }
});

test('content IDs depend on type and content only', async () => {
  assert.equal(contentId({ a: 1, b: [1, 2] }), contentId({ b: [1, 2], a: 1 }));
  assert.notEqual(contentId([1, 2]), contentId([2, 1]));
  for (const value of [undefined, NaN, new Map(), new Float64Array(1)]) assert.throws(() => contentId(value));
  const array = (name) => ({ name, parts: (values) => ({ values }), elements: ({ length }) => ({ values: length }) });
  const idOf = async (name, value) => (await describe(array(name), value)).id;
  assert.equal(await idOf('a', new Float64Array([1])), await idOf('a', new Float64Array([1])));
  assert.notEqual(await idOf('a', new Float64Array([1])), await idOf('b', new Float64Array([1])));
  assert.notEqual(await idOf('a', new Float64Array(1)), await idOf('a', new Uint32Array(2)));
});

test('a pipeline never changes, and survives saving', () => {
  const saved = JSON.parse(JSON.stringify(birdsPerHabitat));
  birdsPerHabitat.configure('season', { column: 'week' }).remove('join');
  assert.deepEqual(birdsPerHabitat.toJSON(), saved);
  const opened = new Pipeline(birdModules, saved);
  assert.deepEqual(opened.toJSON(), saved);
  assert.deepEqual(opened.signatures, birdsPerHabitat.signatures);
  // Modules are sorted however they were saved.
  const shuffled = new Pipeline(birdModules, { ...saved, modules: saved.modules.toReversed() });
  assert.ok(names(shuffled).indexOf('join') < names(shuffled).indexOf('season'));
  assert.deepEqual(shuffled.signatures.get('count'), birdsPerHabitat.signatures.get('count'));
});

test('a pipeline can be incomplete, and says what can run', () => {
  const partial = new Pipeline(birdModules)
    .add('rows', readTable, { text: 'a\n1' })
    .add('both', join, { column: 'a' })
    .add('some', filter, { column: 'a' })
    .connect('rows.table', 'both.left')
    .connect('both.table', 'some.table');
  assert.deepEqual([...partial.signatures.keys()], ['rows']);
  const complete = partial.connect('rows.table', 'both.right');
  assert.deepEqual([...complete.signatures.keys()], ['rows', 'both', 'some']);
  assert.deepEqual(complete.remove('both').connections, []);
  assert.deepEqual(
    complete.upstream('both').map(({ name }) => name),
    ['rows', 'both'],
  );
});

test('connecting an input again replaces the connection', () => {
  const swapped = birdsPerHabitat.connect('join.table', 'count.table');
  assert.deepEqual(swapped.sourceOf('count', 'table'), { module: 'join', port: 'table' });
  assert.equal(swapped.connections.length, birdsPerHabitat.connections.length);
});

test('wrong connections and names are refused', () => {
  const p = birdsPerHabitat;
  assert.throws(() => p.add('join', join), /same name/);
  assert.throws(() => p.configure('x', {}), /no module "x"/);
  assert.throws(() => p.connect('count.table', 'chart.bars'), /no output "table"/);
  assert.throws(() => p.connect('count.bars', 'chart.x'), /no input "x"/);
  assert.throws(() => p.connect('count.bars', 'season.table'), /takes table, not bars/);
  assert.throws(() => p.connect('season.table', 'join.left'), /cycle/);
  assert.throws(() => new Pipeline([join], p.toJSON()), /Unknown module type table.read/);
  const { modules, connections } = p.toJSON();
  assert.throws(() => new Pipeline(birdModules, { modules, connections: [...connections, connections[0]] }), /two/);
});

test('signatures change downstream of a change, and nowhere else', () => {
  const summer = birdsPerHabitat.configure('season', { column: 'week', min: 22 });
  const isSame = (name) => summer.signatures.get(name) === birdsPerHabitat.signatures.get(name);
  assert.deepEqual(names(summer).filter(isSame), ['sightings', 'species', 'join']);
  assert.deepEqual(summer.changesFrom(birdsPerHabitat), { added: [], changed: ['season'], removed: [] });
  assert.deepEqual(birdsPerHabitat.remove('chart').changesFrom(birdsPerHabitat).removed, ['chart']);
  const renamed = birdsPerHabitat.remove('count').add('total', sum, { group: 'habitat', column: 'count' });
  assert.equal(
    renamed.connect('season.table', 'total.table').signatures.get('total'),
    birdsPerHabitat.signatures.get('count'),
  );
});

test('a view changes nothing that is computed', () => {
  const red = birdsPerHabitat.configure('chart', { color: 'red' });
  assert.ok(red.computesLike(birdsPerHabitat));
  assert.ok(red.add('other', chart).computesLike(red));
  assert.ok(!red.configure('season', { column: 'week' }).computesLike(red));
});
