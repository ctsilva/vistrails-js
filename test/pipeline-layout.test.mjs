import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettings, Pipeline } from '@vistrails/dataflow';
import { layoutPipeline } from '../packages/provenance-view/src/pipeline-layout.ts';

const data = { name: 'data', parts: (value) => ({ value }), elements: () => ({}) };
const node = {
  name: 'node',
  version: 1,
  inputs: { a: { type: data, isOptional: true }, b: { type: data, isOptional: true } },
  outputs: { out: data },
  resolve: (parameters) => parameters,
  run: () => ({ outputs: { out: 0 } }),
};
const area = createSettings('area');
const view = { ...node, name: 'view', inputs: { ...node.inputs, area: { type: area.outputs.settings } }, outputs: {} };
const SIZE = { width: 100, height: 50 };
const layOut = (pipeline) => layoutPipeline(pipeline, new Map(pipeline.modules.map(({ name }) => [name, SIZE])));

test('data flows down, and nothing overlaps', () => {
  const pipeline = ['b', 'c', 'd'].reduce(
    (made, name) => made.add(name, node).connect('a.out', `${name}.a`),
    new Pipeline([node]).add('a', node),
  );
  const { corners, width } = layOut(pipeline);
  const xs = ['b', 'c', 'd'].map((name) => corners.get(name).x);
  assert.ok(corners.get('a').y + SIZE.height < corners.get('b').y);
  assert.ok(xs[0] + SIZE.width < xs[1] && xs[1] + SIZE.width < xs[2]);
  assert.equal(corners.get('a').x, xs[1], 'centered over its users');
  assert.ok(xs[2] + SIZE.width < width);
});

test('a connection that passes a row goes around its modules', () => {
  const pipeline = new Pipeline([node])
    .add('a', node)
    .add('b', node)
    .add('c', node)
    .connect('a.out', 'b.a')
    .connect('b.out', 'c.a')
    .connect('a.out', 'c.b');
  const { corners, lines } = layOut(pipeline);
  const lanes = (source, target) => lines.find(({ from, to }) => from.module === source && to.module === target).lanes;
  assert.deepEqual(lanes('a', 'b'), []);
  const [lane, ...others] = lanes('a', 'c');
  assert.equal(others.length, 0);
  const { x, y } = corners.get('b');
  assert.equal(lane.top, y);
  assert.ok(lane.x < x || lane.x > x + SIZE.width);
});

test('settings are right above the first view that uses them', () => {
  const pipeline = new Pipeline([node, area, view])
    .add('area', area)
    .add('a', node)
    .add('b', node)
    .add('view', view)
    .connect('a.out', 'b.a')
    .connect('b.out', 'view.a')
    .connect('area.settings', 'view.area');
  const { corners } = layOut(pipeline);
  assert.equal(corners.get('area').y, corners.get('b').y);
  assert.ok(corners.get('view').y > corners.get('b').y);
});

const grouped = new Pipeline([node])
  .add('a', node)
  .add('b', node)
  .add('c', node)
  .add('d', node)
  .add('e', node)
  .connect('a.out', 'b.a')
  .connect('b.out', 'c.a')
  .connect('c.out', 'd.a')
  .connect('a.out', 'e.a')
  .group('g', ['b', 'c']);

test('a closed group is one box, and says where its modules would be', () => {
  const sizes = new Map(['a', 'd', 'e', 'g'].map((name) => [name, SIZE]));
  const { corners, lines, frames } = layoutPipeline(grouped, sizes);
  assert.equal(frames.size, 0);
  assert.deepEqual(lines.map(({ from, to }) => `${from.module}>${to.module}`).sort(), ['a>e', 'a>g', 'g>d']);
  assert.ok(corners.get('a').y < corners.get('g').y && corners.get('g').y < corners.get('d').y);
  assert.equal(corners.get('e').y, corners.get('g').y);
  assert.deepEqual(corners.get('b'), corners.get('g'));
});

test('an open group is a frame around its modules, and only those', () => {
  const nested = grouped.group('outer', ['g', 'd']);
  const sizes = new Map(grouped.modules.map(({ name }) => [name, SIZE]));
  const { corners, lines, frames, width, height } = layoutPipeline(nested, sizes, () => true);
  assert.deepEqual([...frames.keys()].sort(), ['g', 'outer']);
  const isInside = (name, group, size = SIZE) => {
    const [a, b] = [corners.get(name), corners.get(group)];
    const frame = frames.get(group);
    return a.x > b.x && a.y > b.y && a.x + size.width < b.x + frame.width && a.y + size.height < b.y + frame.height;
  };
  assert.ok(isInside('b', 'g') && isInside('c', 'g') && isInside('d', 'outer'));
  assert.ok(isInside('g', 'outer', frames.get('g')));
  assert.ok(!isInside('a', 'outer') && !isInside('e', 'outer') && !isInside('d', 'g'));
  assert.ok(corners.get('outer').x + frames.get('outer').width < width);
  assert.ok(corners.get('outer').y + frames.get('outer').height < height);
  // Every connection goes from edge to edge.
  assert.equal(lines.length, 4 + 2 + 2);
});
