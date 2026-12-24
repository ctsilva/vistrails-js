import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettings, defineModule, Engine, listOf, loadInputs, Pipeline } from '@vistrails/dataflow';
import { describeChange, linesOf } from '../packages/provenance-view/src/words.ts';

const numbers = listOf('numbers');
const read = defineModule({
  name: 'read',
  title: 'Read',
  outputs: { out: numbers },
  defaults: { values: [1, 2], note: '' },
  run: (_, { values }) => ({ outputs: { out: values } }),
});
const shared = createSettings('shared');
const view = defineModule({
  name: 'view',
  inputs: { in: numbers, extra: { type: numbers, isOptional: true }, shared: shared.outputs.settings },
});
const types = [read, shared, view];
const pipeline = new Pipeline(types).add('a', read).add('look', shared, { color: 'red' }).add('v', view);
const connected = pipeline.connect('a.out', 'v.in').connect('look.settings', 'v.shared');

test('a definition fills in the rest of a module type', () => {
  assert.equal(read.version, 1);
  assert.deepEqual(read.resolve({ note: undefined }), { values: [1, 2], note: '' });
  assert.throws(() => read.resolve({ valeus: [] }), /"read" has no parameter "valeus"/);
  assert.throws(() => defineModule({ name: 'x', outputs: { out: numbers } }), /needs a "run"/);
  assert.equal(view.inputs.extra.isOptional, true);
  assert.equal(view.inputs.in.type, numbers);
});

test('a parameter without a default can depend on the inputs', () => {
  const limit = defineModule({
    name: 'limit',
    inputs: { in: numbers },
    outputs: { out: numbers },
    defaults: { reach: 2 },
    parameters: { level: { min: 0 } },
    resolve: ({ reach, level }, inputs) => ({ reach, level: level ?? inputs.in[0] }),
    run: (inputs) => ({ outputs: { out: inputs.in } }),
  });
  assert.deepEqual(Object.keys(limit.parameters).sort(), ['level', 'reach']);
  assert.deepEqual(limit.resolve({}, { in: [7] }), { reach: 2, level: 7 });
  assert.deepEqual(limit.resolve({ level: 0 }, { in: [7] }), { reach: 2, level: 0 });
  assert.throws(() => limit.resolve({ levle: 1 }, { in: [7] }), /no parameter "levle"/);
});

test('an output is found by name, and its value once it ran', async () => {
  const engine = new Engine(types);
  await assert.rejects(loadInputs(engine, connected, 'v'), /not computed/);
  assert.equal(await engine.run(connected), true);
  assert.deepEqual(await engine.value(connected.output('a.out')), [1, 2]);
  assert.deepEqual(await loadInputs(engine, connected, 'v'), { in: [1, 2] }, 'neither settings nor missing inputs');
  assert.throws(() => connected.output('a.in'), /no output "in"/);
  assert.throws(() => connected.output('b.out'), /no module "b"/);
});

test('changes and settings have words', () => {
  const changed = connected.configure('a', { values: [1, 2, 3], note: 'x' }).add('b', read);
  assert.equal(describeChange(changed, connected), 'Add Read, Read: 3 values, note x');
  assert.equal(describeChange(connected, changed.add('c', read)), 'Remove Read, Remove Read and 1 more');
  assert.equal(describeChange(connected.configure('look', { color: 'blue' }), connected), '');
  assert.deepEqual(linesOf(connected.configure('a', { note: 'one\ntwo', values: 3 }), 'a'), [
    'note: 2 lines',
    'values 3',
  ]);
});
