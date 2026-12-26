import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { contentId, Engine, History, openDocument, Pipeline, saveDocument, Session } from '@vistrails/dataflow';
import { above, read, types } from './example-types.mjs';
import { runGuide } from './guide-code.mjs';

const text = readFileSync(new URL('../docs/FILE-FORMAT.md', import.meta.url), 'utf8').match(/```json\n(.*?)```/s)[1];
const example = JSON.parse(text);
const damaged = (change) => {
  const file = structuredClone(example);
  change(file);
  return () => openDocument(JSON.stringify(file));
};

test('the example in the description of the format is a file, and its record fits', async () => {
  const { history, steps } = openDocument(text);
  const session = new Session(types, { history });
  assert.equal(session.current.note, 'More days count as warm');
  const engine = new Engine(types, { steps });
  // Every result is made again, and has to agree with the record.
  const warm = history.versions.map(({ pipeline }) => engine.value(new Pipeline(types, pipeline).output('warm.days')));
  assert.deepEqual(await Promise.all(warm), [[24], [19, 24]]);
  assert.deepEqual(JSON.parse(saveDocument({ history, steps: engine.steps })), example);

  // The signatures follow the rule in the text.
  const [first, second] = steps;
  assert.equal(first.signature, contentId({ type: first.type, parameters: first.parameters, inputs: {} }));
  const { type, parameters } = history.versions[0].pipeline.modules[1];
  assert.equal(first.relations, contentId([]));
  assert.equal(second.signature, contentId({ type, parameters, inputs: { days: [first.signature, 'days'] } }));
});

test('a file has the steps of its versions, and nothing that was only tried', async () => {
  const engine = new Engine(types);
  const pipeline = new Pipeline(types)
    .add('read', read, { values: [1, 2, 3] })
    .add('warm', above, { limit: 1 })
    .connect('read.days', 'warm.days');
  for (const limit of [1, 2, 3]) await engine.run(pipeline.configure('warm', { limit }));
  const history = History.start(pipeline.toJSON(), 'Start').toJSON();
  const extra = { names: ['a'] };
  const opened = openDocument(saveDocument({ history, steps: engine.steps, extra }));
  assert.equal(engine.steps.size, 4);
  assert.deepEqual(
    opened.steps.map(({ signature }) => signature),
    [...pipeline.signatures.values()],
  );
  assert.deepEqual(opened.extra, extra);
  assert.deepEqual(opened.history, history);
});

test('other files are refused, and say why', () => {
  for (const other of ['', '{', 'null', '[]', '{"format":"other","version":1}'])
    assert.throws(() => openDocument(other), /not a vistrails-js file/);
  assert.throws(
    damaged((file) => (file.version = 2)),
    /newer version/,
  );
  assert.throws(
    damaged((file) => delete file.version),
    /no version/,
  );
  const cases = [
    [(file) => delete file.history, /damaged/],
    [(file) => (file.history.versions[1].parent = 5), /damaged: Invalid version tree/],
    [(file) => file.history.versions[0].pipeline.modules.pop(), /damaged/],
    [(file) => delete file.steps, /damaged: It has no record/],
    [(file) => file.steps.shift(), /damaged: A step uses a result that is not there/],
    [(file) => (file.steps[1].inputs.days.output = 'other'), /damaged: A step uses/],
    [(file) => (file.steps[0].outputs = null), /damaged: Invalid step/],
    [(file) => file.steps.push(file.steps[0]), /damaged: Two steps have the signature sha256:/],
    [(file) => (file.steps[1].outputs.days.elements.days = -1), /damaged: .*days\.above\/1.*"days"/],
    [(file) => (file.steps[1].outputs.days.elements.days = 1.5), /damaged: .*days\.above\/1.*"days"/],
    [(file) => delete file.steps[1].outputs.days.elements, /damaged: .*days\.above\/1.*"days"/],
    [(file) => (file.steps[1].outputs.days.id = 'other'), /damaged: .*days\.above\/1.*"days"/],
    [(file) => (file.steps[1].relations = 'other'), /damaged: .*days\.above\/1 has invalid relations/],
    [(file) => (file.steps[1].outputs.days = null), /damaged: .*days\.above\/1.*"days"/],
  ];
  for (const [change, message] of cases) assert.throws(damaged(change), message);
  // A newer program can add names.
  assert.doesNotThrow(damaged((file) => (file.other = 1)));
});

test('an old file works with a new version of a module, as the description says', async () => {
  const page = readFileSync(new URL('../docs/FILE-FORMAT.md', import.meta.url), 'utf8');
  const [open, upgrade] = [...page.matchAll(/```js\n(.*?)```/gs)].map(([, code]) => code);
  const { above2, engine, session } = await runGuide(open, { above, read, text }, 'above2, engine, session');
  const days = () => engine.value(session.pipeline.output('warm.days'));

  const newOnly = new Session([read, above2], openDocument(text));
  assert.equal(newOnly.current.note, 'More days count as warm');
  assert.deepEqual(newOnly.pipeline.missingTypes, ['days.above/1']);
  assert.deepEqual([...newOnly.pipeline.unavailable], ['warm']);

  assert.deepEqual(await days(), [19, 24]);
  session.edit(session.pipeline.configure('warm', { limit: 19 }));
  await engine.run(session.pipeline);
  assert.deepEqual(await days(), [24]);
  session.propose('From 19');
  session.accept();
  await runGuide(upgrade, { engine, session, types: [read, above, above2] });
  assert.deepEqual(await days(), [19, 24]);
  assert.equal(session.isPreview, true);
  session.reject();
  assert.deepEqual(await days(), [24]);
});
