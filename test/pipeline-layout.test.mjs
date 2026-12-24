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
  const { corners, lanes } = layOut(pipeline);
  assert.deepEqual(lanes('a', 'out', 'b'), []);
  const [lane, ...others] = lanes('a', 'out', 'c');
  assert.equal(others.length, 0);
  const { x, y } = corners.get('b');
  assert.equal(lane.y, y);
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
