// The parts of the editor that need no page, and what the other packages do for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineModule, Engine, listOf, Pipeline, RunError } from '@vistrails/dataflow';
import { canConnect, EditHistory, freeInput, nameFor, outputsFor } from '@vistrails/editor';
import { Session, History } from '@vistrails/dataflow';

const numbers = listOf('numbers');
const words = listOf('words');
const read = defineModule({
  name: 'math.read',
  outputs: { out: numbers },
  defaults: { by: 1, color: '#aabbcc', isOn: true, list: [1], label: 'a' },
  parameters: { by: { min: 0, max: 5 } },
  run: (_, { by }) => ({ outputs: { out: [by] } }),
});
const add = defineModule({
  name: 'math.add',
  inputs: { a: numbers, b: { type: numbers, isOptional: true } },
  outputs: { out: numbers },
  defaults: { isBroken: false },
  run({ a }, { isBroken }) {
    if (isBroken) throw Error('Broken');
    return { outputs: { out: a } };
  },
});
const spell = defineModule({
  name: 'spell',
  inputs: { words },
  outputs: { words },
  run: ({ words: w }) => ({ outputs: { words: w } }),
});
const chain = new Pipeline([read, add, spell])
  .add('read', read)
  .add('one', add)
  .add('two', add)
  .add('spell', spell)
  .connect('read.out', 'one.a')
  .connect('one.out', 'two.a');
const port = (text) => {
  const [module, name] = text.split('.');
  return { module, port: name };
};

test('connections need the same data and no cycle', () => {
  const can = (from, to) => canConnect(chain, port(from), port(to));
  assert.ok(can('read.out', 'two.a'));
  assert.ok(!can('two.out', 'one.b'), 'cycle');
  assert.ok(!can('one.out', 'one.b'), 'itself');
  assert.ok(!can('read.out', 'spell.words'), 'other data');
  assert.ok(!can('read.nothing', 'one.a'));
  assert.equal(freeInput(chain, port('read.out'), 'two'), 'b');
  assert.equal(freeInput(chain.connect('read.out', 'two.b'), port('read.out'), 'two'), 'a');
  assert.equal(freeInput(chain, port('read.out'), 'spell'), undefined);
  assert.deepEqual(outputsFor(chain, port('one.b')), [port('read.out')]);
});

test('names are new and have no dots', () => {
  assert.equal(nameFor(chain, read), 'read2');
  assert.equal(nameFor(chain, add), 'add');
});

test('parameters are described by their defaults', () => {
  const kinds = Object.entries(read.parameters).map(([name, { kind }]) => [name, kind]);
  assert.deepEqual(Object.fromEntries(kinds), {
    by: 'number',
    color: 'color',
    isOn: 'flag',
    list: 'data',
    label: 'text',
  });
  assert.deepEqual(read.parameters.by, { kind: 'number', default: 1, min: 0, max: 5 });
});

test('a position changes no result', () => {
  const placed = chain.place(new Map([['one', { x: 5, y: 6 }]]));
  assert.deepEqual(placed.changesFrom(chain), { added: [], changed: [], removed: [], moved: ['one'], regrouped: [] });
  assert.equal(placed.signatures.get('two'), chain.signatures.get('two'));
  assert.deepEqual(new Pipeline(chain.types, placed.toJSON()).find('one').position, { x: 5, y: 6 });
  assert.equal(chain.disconnect('two.a').signatures.get('two'), undefined);
});

test('what does not depend on a failure still runs', async () => {
  const engine = new Engine([read, add, spell]);
  const broken = chain.configure('one', { isBroken: true }).add('three', add).connect('read.out', 'three.a');
  await assert.rejects(engine.run(broken), (error) => {
    assert.ok(error instanceof RunError);
    assert.deepEqual(error.failures, [{ module: 'one', signature: broken.signatures.get('one'), message: 'Broken' }]);
    return true;
  });
  assert.ok(engine.steps.has(broken.signatures.get('three')));
  assert.ok(!engine.steps.has(broken.signatures.get('two')));
});

test('single edits can be undone until the user goes to another version', () => {
  const session = new Session(chain.types, { history: History.start(chain.toJSON(), 'Start').toJSON() });
  const app = { session, edit: async (p) => session.edit(p), subscribe: (f) => session.subscribe(f) };
  const history = new EditHistory(app);
  const reach = () => session.settled.find('read').parameters.by;
  for (const by of [2, 3]) session.edit(session.settled.configure('read', { by }));
  history.undo();
  assert.equal(reach(), 2);
  history.redo();
  assert.equal(reach(), 3);
  history.undo();
  session.edit(session.settled.configure('read', { by: 4 }));
  assert.ok(!history.canRedo);
  session.propose('Four');
  session.accept();
  assert.ok(history.canUndo, 'accepting keeps the edits');
  session.undo();
  assert.ok(!history.canUndo);
});
