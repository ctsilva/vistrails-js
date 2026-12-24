import assert from 'node:assert/strict';
import test from 'node:test';
import { createPackage, defineModule, Engine, History, listOf, Pipeline, Session } from '@vistrails/dataflow';

const numbers = listOf('numbers');
const source = (name) =>
  defineModule({
    name,
    outputs: { out: numbers },
    defaults: { from: 1 },
    run: (_, { from }) => ({ outputs: { out: [from, from + 1] } }),
  });
const count = source('math.count');
const math = createPackage({ name: 'math', title: 'Math', modules: [count] });
const other = createPackage({ name: 'other', modules: [source('other.count')] });

test('an app can use packages and single types together', async () => {
  const single = source('single');
  const available = [math, other, single];
  const pipeline = new Pipeline(available).add('a', count).add('b', other.modules[0], { from: 5 }).add('c', single);
  assert.deepEqual(
    pipeline.types.map(({ name }) => name),
    ['math.count', 'other.count', 'single'],
  );
  assert.deepEqual(pipeline.configure('a', { from: 2 }).available, available);

  const engine = new Engine(available);
  await engine.run(pipeline);
  assert.equal(engine.steps.size, 3);

  // A session opens saved versions with the same packages.
  const session = new Session(available, { history: History.start(pipeline.toJSON(), 'Start').toJSON() });
  assert.equal(session.pipeline.typeOf('a'), count);
  assert.deepEqual(session.pipeline.available, available);
});

test('a package is a list that cannot change, with a title', () => {
  assert.equal(other.title, 'other');
  assert.throws(() => math.modules.push(count), TypeError);
});

test('names in packages cannot clash', () => {
  assert.throws(() => createPackage({ name: 'image', modules: [count] }), /must start with "image\."/);
  assert.throws(() => createPackage({ name: 'mat', modules: [count] }), /must start with "mat\."/);
  assert.throws(
    () => createPackage({ name: 'math', modules: [count, source('math.count')] }),
    /Two module types are called math.count\/1/,
  );
  const stranger = createPackage({ name: 'math', modules: [source('math.sum')] });
  assert.throws(() => new Pipeline([math, stranger]), /Two packages are called math/);
  // The same package twice, or one of its types besides it, is no problem.
  assert.equal(new Pipeline([math, math, count]).types.length, 1);
});
