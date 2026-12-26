import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPackage,
  createSettings,
  defineComposite,
  defineModule,
  Engine,
  History,
  knownParameters,
  listOf,
  loadInputs,
  openDocument,
  Pipeline,
  recordRun,
  RunError,
  saveDocument,
  statusOf,
  trace,
  verify,
} from '@vistrails/dataflow';

const numbers = listOf('numbers');
const source = defineModule({
  name: 'math.source',
  outputs: { out: numbers },
  defaults: { list: [1, 2, 3] },
  run: (_, { list }) => ({ outputs: { out: list } }),
});
const add = defineModule({
  name: 'math.add',
  inputs: { in: numbers, other: { type: numbers, isOptional: true } },
  outputs: { out: numbers },
  defaults: { by: 1 },
  run: ({ in: list, other = [] }, { by }) => {
    if (by === 'bad') throw Error('Not a number');
    return { outputs: { out: list.map((value, i) => value + by + (other[i] ?? 0)) } };
  },
});
const look = createSettings('math.look');
const chart = defineModule({
  name: 'math.chart',
  inputs: { in: numbers, look: { type: look.outputs.settings, isOptional: true } },
  defaults: { title: 'Chart' },
});
const TYPES = [source, add, look, chart];
const flat = new Pipeline(TYPES)
  .add('read', source)
  .add('one', add)
  .add('two', add, { by: 10 })
  .add('chart', chart)
  .add('look', look, { color: 'red' })
  .connect('read.out', 'one.in')
  .connect('one.out', 'two.in')
  .connect('read.out', 'two.other')
  .connect('two.out', 'chart.in')
  .connect('look.settings', 'chart.look');

const twice = defineComposite({
  name: 'math.twice',
  title: 'Add twice',
  pipeline: new Pipeline([add]).add('one', add).add('two', add, { by: 10 }).connect('one.out', 'two.in'),
  inputs: { in: ['one.in', 'two.other'] },
  outputs: { out: 'two.out' },
  parameters: { first: 'one.by', second: 'two.by' },
});
const panel = defineComposite({
  name: 'math.panel',
  pipeline: new Pipeline([twice, chart]).add('sum', twice).add('chart', chart).connect('sum.out', 'chart.in'),
  inputs: { in: 'sum.in', look: 'chart.look' },
  outputs: { out: 'sum.out' },
  parameters: { first: 'sum.first', title: 'chart.title' },
});
const nested = new Pipeline([source, look, panel])
  .add('read', source)
  .add('panel', panel)
  .add('look', look, { color: 'red' })
  .connect('read.out', 'panel.in')
  .connect('look.settings', 'panel.look');

test('a composite computes the same as its modules, and shares their results', async () => {
  const engine = new Engine(TYPES);
  await engine.run(flat);
  const { size } = engine.steps;
  const ran = [];
  await engine.run(nested, { finished: (step) => ran.push(step) });
  assert.deepEqual([size, ran.length], [3, 0]);
  assert.deepEqual(nested.output('panel.out'), flat.output('two.out'));
  assert.deepEqual(await engine.value(nested.output('panel.out')), [13, 15, 17]);
  assert.deepEqual(nested.partsOf('panel'), ['panel/sum/one', 'panel/sum/two', 'panel/chart']);
  assert.deepEqual(
    [...statusOf(nested, engine.steps).values()].filter((status) => status !== 'done'),
    [],
  );
  const verdicts = await verify(engine, nested);
  assert.equal(verdicts.get('panel/sum/two'), 'verified');
  // Views inside find their inputs and settings in the expanded pipeline.
  assert.deepEqual(await loadInputs(engine, nested.expanded, 'panel/chart'), { in: [13, 15, 17] });
  assert.deepEqual(nested.expanded.parametersOf('panel/chart'), { color: 'red' });
});

test('parameters lead inside, and only those of the definition', async () => {
  const engine = new Engine(TYPES);
  const changed = nested.configure('panel', { first: 5 });
  assert.deepEqual(changed.expanded.find('panel/sum/one').parameters, { by: 5 });
  assert.deepEqual(changed.expanded.find('panel/sum/two').parameters, { by: 10 });
  assert.deepEqual(nested.configure('panel/sum/one', { by: 5 }).toJSON(), changed.toJSON());
  assert.deepEqual(changed.configure('panel/chart', { title: 'x' }).find('panel').parameters, { first: 5, title: 'x' });
  assert.throws(() => nested.configure('panel/sum/two', { by: 5 }), /cannot be set from outside/);
  assert.throws(() => nested.configure('panel/nothing', {}), /no module/);
  assert.ok(!changed.computesLike(nested));
  assert.ok(nested.configure('panel', { title: 'x' }).computesLike(nested));
  await engine.run(nested, { targets: ['panel'] });
  assert.deepEqual(knownParameters(nested, engine.steps, 'panel').first, 1);
  assert.deepEqual(knownParameters(changed, engine.steps, 'panel').first, 5);
});

test('what is missing or fails inside shows outside', async () => {
  const engine = new Engine(TYPES);
  assert.equal(statusOf(nested, engine.steps).get('panel'), 'outdated');
  const free = nested.disconnect('panel.in');
  assert.equal(statusOf(free, engine.steps).get('panel'), 'incomplete');
  assert.throws(() => free.output('panel.out'), /needs an input/);
  const bad = nested.configure('panel', { first: 'bad' });
  await assert.rejects(engine.run(bad), (error) => {
    assert.ok(error instanceof RunError);
    return error.failures[0].module === 'panel/sum/one';
  });
});

test('elements are traced through a composite', async () => {
  const related = {
    ...add,
    name: 'math.related',
    run: (inputs, parameters) => {
      const { outputs } = add.run(inputs, parameters);
      return {
        outputs,
        relations: [
          {
            input: 'in',
            from: 'numbers',
            output: 'out',
            to: 'numbers',
            map: { kind: 'table', targets: Uint32Array.of(2, 1, 0) },
          },
        ],
      };
    },
  };
  const type = defineComposite({
    name: 'math.whole',
    pipeline: new Pipeline([related]).add('a', related),
    inputs: { in: 'a.in' },
    outputs: { out: 'a.out' },
  });
  const pipeline = new Pipeline([source, type]).add('read', source).add('b', type).connect('read.out', 'b.in');
  const engine = new Engine(pipeline.types);
  await engine.run(pipeline);
  const [origin] = await trace(engine, pipeline.output('b.out'), 'numbers', [0]);
  assert.deepEqual([origin.ref, origin.elements], [pipeline.output('read.out'), [2]]);
});

test('a pipeline carries its definitions', async () => {
  const saved = JSON.parse(JSON.stringify(nested));
  assert.deepEqual(Object.keys(saved.definitions), ['math.panel/1']);
  const opened = new Pipeline(TYPES, saved);
  assert.deepEqual(opened.toJSON(), nested.toJSON());
  assert.equal(opened.signatures.get('panel'), nested.signatures.get('panel'));
  // The types stay the same when the pipeline changes.
  assert.equal(opened.configure('panel', { first: 2 }).typeOf('panel'), opened.typeOf('panel'));
  assert.equal(opened.remove('panel').toJSON().definitions, undefined);
  // The definition of the pipeline counts, even if the app has another one.
  const other = defineComposite({ name: 'math.panel', pipeline: new Pipeline([source]).add('s', source) });
  assert.equal(new Pipeline([...TYPES, other], saved).typeOf('panel').outputs.out, numbers);
  // Without some modules inside, it can still be opened.
  const partial = Pipeline.open([source, look, chart], saved);
  assert.deepEqual(partial.missingTypes, ['math.add/1']);
  assert.equal(statusOf(partial, new Map()).get('panel'), 'unavailable');
  assert.ok(partial.expanded.runnable.find('read'));
  assert.throws(() => new Pipeline([source, look, chart], saved), /math.add/);

  const engine = new Engine(TYPES);
  await engine.run(nested);
  const history = History.start(nested.toJSON());
  recordRun(history, history.current, nested, engine.steps);
  const text = saveDocument({ history });
  const document = openDocument(text);
  assert.equal(document.steps.length, 3);
  assert.deepEqual(JSON.parse(text).app.types, ['math.add/1', 'math.chart/1', 'math.look/1', 'math.source/1']);
});

test('a group becomes a module, and a group again', () => {
  const grouped = flat.group('sum', ['one', 'two'], { title: 'Sum' }).group('all', ['sum', 'chart']);
  const made = grouped.compose('sum', { name: 'own.sum', title: 'Sum' });
  assert.deepEqual(made.modules.map(({ name }) => name).sort(), ['chart', 'look', 'read', 'sum']);
  assert.deepEqual(made.findGroup('all').members, ['sum', 'chart']);
  assert.ok(made.computesLike(made.configure('chart', { title: 'x' })));
  // Both inputs had the same source, so they are one.
  assert.deepEqual(Object.keys(made.typeOf('sum').inputs), ['in']);
  assert.deepEqual(Object.keys(made.typeOf('sum').parameters), ['by', 'two_by']);
  assert.equal(made.signatures.get('chart'), flat.signatures.get('chart'));

  assert.ok(made.computesLike(grouped));
  const again = made.expand('sum');
  assert.ok(again.computesLike(made));
  assert.ok(!again.configure('sum/one', { by: 7 }).computesLike(made));
  assert.ok(!made.remove('read').computesLike(made));
  assert.deepEqual(again.findGroup('sum').members, ['sum/one', 'sum/two']);
  assert.equal(again.findGroup('sum').title, 'Sum');
  assert.deepEqual(again.findGroup('all').members, ['sum', 'chart']);
  assert.equal(again.signatures.get('sum/two'), flat.signatures.get('two'));
  // The same definition is the same type, and another one is a new version.
  assert.equal(again.compose('sum', { name: 'own.sum', title: 'Sum' }).find('sum').type, 'own.sum/1');
  const other = again.configure('sum/one', { by: 7 }).compose('sum', { name: 'own.sum', title: 'Sum' });
  assert.equal(other.find('sum').type, 'own.sum/2');
  assert.equal(other.expanded.find('sum/one').parameters.by, 7);
  assert.throws(() => flat.compose('sum', { name: 'own.sum' }), /no group/);
  // Everything together, with a group and a view inside
  const whole = made.compose('all', { name: 'own.all' });
  assert.equal(whole.signatures.get('all/chart'), flat.signatures.get('chart'));
  assert.equal(whole.signatures.get('all/sum/two'), flat.signatures.get('two'));
});

test('settings cannot leave a group that becomes a module', () => {
  const pipeline = flat.group('g', ['look', 'one']);
  assert.throws(() => pipeline.compose('g', { name: 'own.g' }), /settings/);
});

test('definitions are checked', () => {
  const define = (parts) => () =>
    defineComposite({ name: 'x.y', pipeline: new Pipeline([add, look]).add('a', add).add('b', add), ...parts });
  const inputs = { in: ['a.in', 'b.in'] };
  assert.throws(define({}), /"a.in" needs a connection/);
  assert.throws(define({ inputs: { in: 'c.in' } }), /no module "c"/);
  assert.throws(define({ inputs: { in: 'a.nothing' } }), /no input "nothing"/);
  assert.throws(define({ inputs, outputs: { out: 'a.nothing' } }), /no output "nothing"/);
  assert.throws(define({ inputs, parameters: { x: 'a.nothing' } }), /no parameter "nothing"/);
  assert.doesNotThrow(define({ inputs, outputs: { out: 'a.out' }, parameters: { by: ['a.by', 'b.by'] } }));
  const settings = new Pipeline(TYPES).add('look', look).add('twice', add);
  assert.throws(() => settings.connect('look.settings', 'twice.in'), /takes numbers/);
});

test('two definitions with the same name and version are an error', () => {
  const other = defineComposite({
    name: 'math.twice',
    pipeline: new Pipeline([source]).add('s', source),
    outputs: { out: 's.out' },
  });
  assert.throws(() => new Pipeline([other, panel]), /Two module types are called math.twice/);
  const saved = nested.toJSON();
  const both = {
    ...saved,
    modules: [...saved.modules, { name: 'x', type: 'math.twice/1', parameters: {} }],
    definitions: { ...saved.definitions, 'math.twice/1': other.inside.description },
  };
  assert.throws(() => new Pipeline(TYPES, both), /two definitions of math.twice/);
  const redefined = { ...saved, definitions: { 'math.panel/1': { ...saved.definitions['math.panel/1'], name: 'z' } } };
  assert.throws(() => new Pipeline(TYPES, redefined), /another name/);
  assert.doesNotThrow(() => createPackage({ name: 'math', modules: [...TYPES, twice, panel] }));
});
