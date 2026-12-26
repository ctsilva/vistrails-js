import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine, Pipeline } from '@vistrails/dataflow';
import { birdModules, birdsPerHabitat as birds, chart, filter, readTable } from '../examples/birds/birds.mjs';
import { listDifferences } from '../packages/provenance-view/src/differences.ts';
import { listStateDifferences } from '../packages/provenance-view/src/state-differences.ts';

const from = (min) => birds.configure('season', { column: 'week', max: 30, min });

test('two versions differ in their settings', () => {
  const expected = [{ title: 'Choose weeks', kind: 'changed', lines: ['min 22 → 23'] }];
  assert.deepEqual(listDifferences(from(22), from(23)), expected);
  assert.deepEqual(listDifferences(from(22), from(22)), []);
});

test('the record knows what a module chose itself', async () => {
  const linesOf = (steps) => listDifferences(birds, from(22), steps).flatMap(({ lines }) => lines);
  assert.deepEqual(linesOf(), ['min not set → 22']);
  const engine = new Engine(birdModules);
  await engine.run(birds);
  // Only one of them ran, so what the other one takes from its defaults is not a difference.
  assert.deepEqual(linesOf(engine.steps), ['min 18 → 22']);
  await engine.run(from(22));
  assert.deepEqual(linesOf(engine.steps), ['min 18 → 22']);
  // Someone typed what the module had chosen.
  await engine.run(from(18));
  assert.deepEqual(
    listDifferences(birds, from(18), engine.steps).flatMap(({ lines }) => lines),
    [],
  );
});

test('modules, connections and views can differ', () => {
  const other = birds
    .configure('chart', { color: '#aa3311' })
    .add('later', filter, { column: 'week', min: 20 })
    .connect('join.table', 'later.table')
    .connect('later.table', 'count.table');
  assert.deepEqual(listDifferences(birds, other), [
    { title: 'Count', kind: 'changed', lines: ['table from Choose weeks → Choose weeks (later)'] },
    { title: 'Chart', kind: 'changed', lines: ['color #106780 → #aa3311'] },
    { title: 'Choose weeks (later)', kind: 'added', lines: [] },
  ]);
  const removed = listDifferences(birds, birds.remove('chart'));
  assert.deepEqual(removed, [{ title: 'Chart', kind: 'removed', lines: [] }]);
  const loose = listDifferences(birds, birds.disconnect('chart.bars'));
  assert.deepEqual(loose[0].lines, ['bars from Count → nothing']);
});

test('long values and new versions of a module are short', () => {
  const read = (text) => new Pipeline([readTable]).add('read', readTable, { text });
  const linesOf = (a, b) => listDifferences(read(a), read(b))[0].lines;
  assert.deepEqual(linesOf('a\n1', 'a\n1\n2'), ['text 2 lines → 3 lines']);
  assert.deepEqual(linesOf('a\n1', 'a\n2'), ['text differs']);
  const newChart = { ...chart, version: 2 };
  const [difference] = listDifferences(
    new Pipeline([chart]).add('chart', chart),
    new Pipeline([newChart]).add('chart', newChart),
  );
  assert.deepEqual(difference.lines, ['table.chart/1 → table.chart/2']);
});

test('states without a pipeline can be compared', () => {
  const box = { id: 'a', name: 'Box', x: 1, style: { color: 'red' } };
  const circle = { id: 'b', x: 5 };
  assert.deepEqual(listStateDifferences([box, circle], [{ id: 'c' }, { ...box, x: 2, style: { color: 'blue' } }]), [
    { title: 'Item 1', kind: 'added', lines: [] },
    { title: 'Box', kind: 'changed', lines: ['x 1 → 2', 'style.color red → blue'] },
    { title: 'Item 2', kind: 'removed', lines: [] },
  ]);
  const before = { size: 1, points: Float32Array.of(1, 2), same: [1] };
  assert.deepEqual(listStateDifferences(before, { size: 2, points: Float32Array.of(1, 3), same: [1] }), [
    { title: 'size', kind: 'changed', lines: ['1 → 2'] },
    { title: 'points', kind: 'changed', lines: ['value differs'] },
  ]);
  assert.deepEqual(listStateDifferences(before, structuredClone(before)), []);
  assert.equal(listStateDifferences(1, 2).length, 1);
  const many = Array.from({ length: 100 }, (_, i) => i);
  const [last, ...others] = listStateDifferences(
    many,
    many.map((i) => i + 1),
  ).reverse();
  assert.deepEqual([last.title, others.length], ['and 80 more', 20]);
});
