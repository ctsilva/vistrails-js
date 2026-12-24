import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineModule, listOf, Pipeline } from '@vistrails/dataflow';
import { fragmentOf, insertFragment, parseFragment } from '../packages/editor/src/clipboard.ts';

const numbers = listOf('numbers');
const add = defineModule({
  name: 'math.add',
  inputs: { a: { type: numbers, isOptional: true } },
  outputs: { out: numbers },
  defaults: { by: 1 },
  run: ({ a = [] }) => ({ outputs: { out: a } }),
});
const chain = new Pipeline([add])
  .add('one', add)
  .add('two', add, { by: 5 })
  .add('three', add)
  .connect('one.out', 'two.a')
  .connect('two.out', 'three.a')
  .group('inner', ['two', 'three'])
  .group('outer', ['one', 'inner']);
const places = new Map([['two', { x: 1, y: 2 }]]);

test('a copy has the connections and groups inside, and new names', () => {
  const fragment = parseFragment(JSON.stringify(fragmentOf(chain, ['inner'], places)));
  assert.equal(fragment.connections.length, 1);
  const { pipeline, names } = insertFragment(chain, fragment);
  assert.deepEqual(names, ['inner2']);
  assert.deepEqual(pipeline.find('two2').parameters, { by: 5 });
  assert.deepEqual(pipeline.find('two2').position, { x: 31, y: 32 });
  assert.deepEqual(pipeline.sourceOf('three2', 'a'), { module: 'two2', port: 'out' });
  assert.equal(pipeline.sourceOf('two2', 'a'), undefined);
  assert.deepEqual(pipeline.findGroup('inner2').members, ['two2', 'three2']);
  assert.deepEqual(chain.changesFrom(pipeline).added, []);
  assert.deepEqual(insertFragment(pipeline, fragment).names, ['inner3']);
});

test('other text is not a fragment, and missing types are refused', () => {
  for (const text of ['', 'hello', '{}', '[]', '{"modules":[],"connections":[]}'])
    assert.equal(parseFragment(text), undefined);
  assert.throws(() => insertFragment(new Pipeline([]), fragmentOf(chain, ['one'], places)), /does not have math.add/);
});
