import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { contentId, Engine, History, openDocument, Pipeline, saveDocument, Session } from '@vistrails/dataflow';
import { above, read, types } from './example-types.mjs';
import { runGuide } from './guide-code.mjs';

const exampleIn = (file) =>
  readFileSync(new URL(`../docs/${file}`, import.meta.url), 'utf8').match(/```json\n(.*?)```/s)[1];
const text = exampleIn('FILE-FORMAT.md');
const old = JSON.parse(exampleIn('FILE-FORMAT-1.md'));
const damaged = (change, original = old) => {
  const file = structuredClone(original);
  change(file);
  return () => openDocument(JSON.stringify(file));
};
/** Every result is made again, and has to agree with the record. */
async function warmDaysIn({ history, steps }) {
  const engine = new Engine(types, { steps });
  const refs = history.versions.map(({ state }) => new Pipeline(types, state).output('warm.days'));
  return Promise.all(refs.map((ref) => engine.value(ref)));
}

test('the example in the description of the format is a file, and its record fits', async () => {
  const document = openDocument(text);
  const { history, steps } = document;
  assert.equal(new Session(types, history).current.note, 'More days count as warm');
  assert.deepEqual(await warmDaysIn(document), [[24], [19, 24]]);
  assert.deepEqual(JSON.parse(saveDocument({ history })), JSON.parse(text));
  // A program that knows nothing about pipelines can open it too.
  assert.deepEqual(
    History.open(text)
      .trace(history.steps.at(-2))
      .map(({ label }) => label),
    ['Start', 'Warm: limit 15', 'read', 'warm'],
  );

  // The signatures follow the rule in the text.
  const [first, second] = steps;
  assert.equal(first.signature, contentId({ type: first.type, parameters: first.parameters, inputs: {} }));
  const { type, parameters } = history.versions[0].state.modules[1];
  assert.equal(first.relations, contentId([]));
  assert.equal(second.signature, contentId({ type, parameters, inputs: { days: [first.signature, 'days'] } }));
});

test('a file of version 1 opens with everything that it has', async () => {
  const change = (file) => {
    Object.assign(file.history.versions[0], { isHidden: true, picture: 'data:image/png;base64,AA==' });
    file.history.preferred = 1;
    file.extra = { names: ['a'] };
  };
  const document = damaged(change)();
  const { history, steps, extra } = document;
  assert.deepEqual(extra, { names: ['a'] });
  assert.deepEqual(steps, old.steps);
  assert.deepEqual(await warmDaysIn(document), [[24], [19, 24]]);
  const [start, warm] = history.versions;
  assert.deepEqual(
    [warm.label, warm.note, warm.parent, history.current],
    ['Warm: limit 15', 'More days count as warm', start, warm],
  );
  assert.deepEqual([start.annotations.hidden, warm.annotations.preferred], [true, true]);
  assert.match(start.annotations.picture, /^data:/);
  assert.equal(start.when.toISOString(), old.history.versions[0].created);
  // Nobody knows who made it, or when it ran.
  assert.equal(start.who, undefined);
  assert.ok(history.steps.filter(({ isVersion }) => !isVersion).every(({ when }) => when === undefined));
  // It becomes the same steps every time, so copies of it can be merged.
  const { length } = history.steps;
  history.merge(openDocument(JSON.stringify(old)).history);
  assert.equal(history.steps.length, length);
  assert.deepEqual(openDocument(saveDocument({ history })).history.toJSON(), history.toJSON());
});

test('a file has the steps of its versions, and nothing that was only tried', async () => {
  const engine = new Engine(types);
  const pipeline = new Pipeline(types)
    .add('read', read, { values: [1, 2, 3] })
    .add('warm', above, { limit: 1 })
    .connect('read.days', 'warm.days');
  for (const limit of [1, 2, 3]) await engine.run(pipeline.configure('warm', { limit }));
  const session = new Session(types, History.start(pipeline.toJSON()));
  session.recordRun(engine.steps);
  session.edit(pipeline.configure('warm', { limit: 2 }));
  session.propose('Two');
  session.recordRun(engine.steps);
  session.reject();
  const { history } = session;
  const extra = { names: ['a'] };
  const opened = openDocument(saveDocument({ history, extra }), { who: 'Ben' });
  assert.equal(engine.steps.size, 4);
  assert.deepEqual(
    opened.steps.map(({ signature }) => signature),
    [...pipeline.signatures.values()],
  );
  assert.deepEqual([opened.extra, opened.history.who], [extra, 'Ben']);
  assert.deepEqual(opened.history.toJSON(), history.toJSON());
});

test('other files are refused, and say why', () => {
  for (const other of ['', '{', 'null', '[]', '{"format":"other","version":1}'])
    assert.throws(() => openDocument(other), /not a vistrails-js file/);
  assert.throws(
    damaged((file) => (file.app.version = 3), JSON.parse(text)),
    /newer version/,
  );
  assert.throws(
    damaged((file) => (file.steps[0].who = 'Ben'), JSON.parse(text)),
    /damaged: A step is missing, or was changed/,
  );
  assert.throws(
    damaged((file) => delete file.version),
    /no version/,
  );
  // These are of version 1. In version 2, the hashes tell.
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

  const newOnly = new Session([read, above2], openDocument(text).history);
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
