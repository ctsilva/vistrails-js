import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine, History, isHidden, openDocument, saveDocument, Session } from '@vistrails/dataflow';
import { birdModules, birdsPerHabitat } from '../examples/birds/birds.mjs';

const weeks = (min) => birdsPerHabitat.configure('season', { column: 'week', min });

/** Two versions, Spring and Summer. The first is open. */
function newSession() {
  const history = History.start(birdsPerHabitat.toJSON(), { label: 'Spring' });
  history.change('Summer', weeks(22).toJSON());
  history.undo();
  const [spring, summer] = history.versions;
  return Object.assign(new Session(birdModules, history), { spring, summer });
}

test('notes, names and marks belong to versions', () => {
  const session = newSession();
  const { spring, summer } = session;
  session.annotate(summer, { note: ' why ' });
  assert.equal(summer.note, 'why');
  session.annotate(summer, { note: ' ' });
  assert.equal(summer.note, '');
  session.annotate(spring, { preferred: true });
  session.annotate(summer, { preferred: true });
  assert.deepEqual([session.preferred, spring.annotations.preferred], [summer, undefined]);
  session.annotate(summer, { preferred: false });
  assert.equal(session.preferred, undefined);
  assert.throws(() => session.annotate(spring, { label: ' ' }), /needs a name/);
  assert.throws(() => session.annotate(spring, { picture: 'https://example.org/a.png' }), /data URL/);
  assert.throws(() => session.annotate({ id: 'other' }, { note: 'x' }), /no such version/);
});

test('only one version is preferred, also after a merge', () => {
  const session = newSession();
  const { history, spring, summer } = session;
  const fork = history.fork({ who: 'Ben' });
  fork.annotate(fork.change('Autumn', weeks(30).toJSON()), { preferred: true });
  session.annotate(summer, { preferred: true });
  history.merge(fork);
  session.annotate(spring, { preferred: true });
  assert.deepEqual(
    session.versions.filter(({ annotations }) => annotations.preferred),
    [spring],
  );
});

test('hiding a version hides what was made from it, and deletes nothing', () => {
  const session = newSession();
  const { spring, summer } = session;
  session.select(summer);
  session.edit(weeks(30));
  session.propose('Autumn');
  session.accept();
  const autumn = session.current;
  session.annotate(summer, { hidden: true });
  assert.equal(session.current, spring);
  assert.deepEqual([spring, summer, autumn].map(isHidden), [false, true, true]);
  session.annotate(summer, { hidden: false });
  assert.equal(isHidden(autumn), false);
  assert.equal(session.versions.length, 3);
  assert.throws(() => session.annotate(spring, { hidden: true }), /first version/);
});

test('an edit is a draft, then a preview, then a version', () => {
  const session = newSession();
  let changes = 0;
  session.subscribe(() => changes++);
  session.edit(weeks(30));
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [true, false, 'Spring']);
  assert.equal(session.pipeline.find('season').parameters.min, 30);
  assert.equal(session.undoTarget, undefined);
  session.propose('Autumn');
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [false, true, 'Autumn']);
  assert.throws(() => session.select(session.spring), /preview/);
  // Changing a preview makes it a draft again.
  session.edit(weeks(31));
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [true, false, 'Spring']);
  session.propose('Late autumn');
  session.accept();
  assert.deepEqual([session.versions.length, session.current.parent, session.isPreview], [3, session.spring, false]);
  assert.deepEqual(session.current.how, { changed: ['season'] });
  assert.equal(changes, 5);
});

test('returning to the settings of the version leaves no draft', () => {
  const session = newSession();
  session.edit(weeks(30));
  session.edit(birdsPerHabitat);
  assert.equal(session.isDraft, false);
  session.edit(weeks(30));
  session.propose('Autumn');
  session.edit(birdsPerHabitat);
  assert.deepEqual([session.isDraft, session.isPreview, session.current], [false, false, session.spring]);
});

test('rejecting a preview keeps what did not belong to it', () => {
  const session = newSession();
  session.edit(weeks(30));
  session.propose('Autumn', { who: 'Assistant' });
  assert.equal(session.current.who, 'Assistant');
  session.annotate(session.current, { note: 'Not good' });
  session.annotate(session.spring, { note: 'Kept' });
  assert.equal(session.history.versions.length, 2);
  session.reject();
  assert.deepEqual([session.versions.length, session.current, session.spring.note], [2, session.spring, 'Kept']);
  session.edit(weeks(30));
  session.reject();
  assert.equal(session.isDraft, false);
});

test('a change of a view belongs to the version that is shown', () => {
  const session = newSession();
  const colorOf = (version) => session.pipelineOf(version).find('chart').parameters.color;
  const original = colorOf(session.current);
  const paint = (color) => session.edit(session.pipeline.configure('chart', { color }));
  paint('red');
  const { revision } = session;
  paint('red');
  assert.equal(session.revision, revision);
  assert.deepEqual([session.isDraft, colorOf(session.current)], [false, 'red']);
  session.edit(session.pipeline.configure('season', { column: 'week', min: 30 }));
  session.propose('Autumn');
  paint('blue');
  assert.deepEqual([session.isPreview, colorOf(session.current)], [true, 'blue']);
  session.reject();
  assert.equal(colorOf(session.current), 'red');
  // The version itself is still what was recorded
  assert.equal(
    new Session(birdModules, History.start(session.current.state)).pipeline.find('chart').parameters.color,
    original,
  );
  paint(original);
  assert.equal(session.current.annotations.arrangement, undefined);
});

/** A copy of a history in which the arrangement of the open version was changed, as another program could do. */
function rearranged(history, change) {
  const file = JSON.parse(saveDocument({ history }));
  change(file.annotations[file.current].arrangement);
  return openDocument(JSON.stringify(file)).history;
}
const parametersIn = ({ modules }, name) => modules.find((module) => module.name === name).parameters;

test('how a version is shown cannot change what it computes', async () => {
  const history = History.start(birdsPerHabitat.toJSON());
  new Session(birdModules, history).edit(birdsPerHabitat.configure('chart', { color: 'red' }));
  const colorOf = (session) => session.pipeline.find('chart').parameters.color;

  const wrong = rearranged(history, (arrangement) => (parametersIn(arrangement, 'season').min = 22));
  const session = new Session(birdModules, wrong);
  assert.ok(session.pipeline.computesLike(birdsPerHabitat));
  assert.equal(colorOf(session), '#106780');
  const engine = new Engine(birdModules);
  await engine.run(session.pipeline);
  const bars = await engine.value(session.pipeline.output('count.bars'));
  assert.deepEqual(
    bars.map(({ value }) => value),
    [11, 10],
  );

  // The same if it comes from a merge
  const merged = History.start(birdsPerHabitat.toJSON());
  merged.merge(wrong);
  for (const version of merged.versions)
    assert.ok(new Session(birdModules, merged).pipelineOf(version).computesLike(birdsPerHabitat));

  // Another color is fine, also if a module is missing here.
  const blue = rearranged(history, (arrangement) => (parametersIn(arrangement, 'chart').color = 'blue'));
  assert.equal(colorOf(new Session(birdModules, blue)), 'blue');
  for (const missing of ['table.chart', 'table.join']) {
    const others = birdModules.filter(({ name }) => name !== missing);
    assert.equal(colorOf(new Session(others, blue)), 'blue', missing);
  }
});

test('a composite can be made and taken apart without a new version', () => {
  const history = History.start(birdsPerHabitat.toJSON());
  const session = new Session(birdModules, history);
  const made = session.pipeline.group('part', ['join', 'season']).compose('part', { name: 'own.part', title: 'Part' });
  session.edit(made);
  assert.ok(session.pipeline.find('part'));
  session.edit(session.pipeline.expand('part'));
  // The modules have other names than in the version.
  assert.ok(session.pipeline.find('part/season'));
  assert.deepEqual([session.versions.length, session.isDraft], [1, false]);
  const opened = openDocument(saveDocument({ history })).history;
  const others = birdModules.filter(({ name }) => name !== 'table.chart');
  for (const types of [birdModules, others]) assert.ok(new Session(types, opened).pipeline.find('part/season'));
});

test('a preview that nobody keeps leaves nothing behind', () => {
  const session = newSession();
  for (let min = 1; min <= 20; min++) {
    session.edit(weeks(min));
    session.propose('Try');
    assert.equal(session.pipeline.find('season').parameters.min, min);
    // Half of them are not rejected, but replaced.
    if (min % 2) session.reject();
  }
  session.reject();
  assert.equal(session.versions.length, 2);
  assert.ok(session.pipelines.size <= 2, `${session.pipelines.size} pipelines`);
});

test('a session remembers where redo goes', () => {
  const session = newSession();
  const { spring, summer } = session;
  session.select(summer);
  session.undo();
  assert.deepEqual([session.current, session.redoTarget], [spring, summer]);
  session.edit(weeks(30));
  assert.equal(session.redoTarget, undefined);
  // Nothing was computed for the draft, so it can be left.
  session.select(spring);
  assert.equal(session.isDraft, false);
  session.edit(weeks(30));
  session.propose('Autumn');
  session.accept();
  const autumn = session.current;
  session.undo();
  assert.equal(session.redoTarget, autumn);
  session.annotate(autumn, { hidden: true });
  assert.equal(session.redoTarget, undefined);
  session.redo();
  assert.equal(session.current, spring);
});

test('an adjustment is shown, and then kept or dropped', () => {
  const session = newSession();
  const min = () => session.pipeline.find('season').parameters.min;
  const { revision } = session;
  let changes = 0;
  session.subscribe(() => changes++);
  session.adjust(weeks(25));
  session.adjust(weeks(26));
  assert.deepEqual([min(), changes], [26, 2]);
  assert.deepEqual([session.isAdjusting, session.isDraft, session.undoTarget], [true, false, undefined]);
  assert.equal(session.settled.find('season').parameters.min, undefined);
  assert.equal(session.revision, revision);
  session.revert();
  assert.deepEqual([session.isAdjusting, min()], [false, undefined]);

  session.adjust(weeks(27));
  // Notes and pictures can arrive meanwhile.
  session.annotate(session.spring, { note: 'Why' });
  assert.equal(min(), 27);
  session.commit();
  assert.deepEqual([session.isAdjusting, session.isDraft, min()], [false, true, 27]);
  session.commit();
  session.adjust(weeks(28));
  session.propose('Summer');
  assert.deepEqual([session.isPreview, session.isAdjusting, min()], [true, true, 28]);
  session.reject();
  assert.deepEqual([session.isPreview, session.isAdjusting, min()], [false, false, undefined]);
});

test('an adjustment that ends where it started changes nothing', () => {
  const session = newSession();
  const { revision } = session;
  session.adjust(weeks(25));
  session.adjust(birdsPerHabitat);
  session.commit();
  assert.deepEqual([session.isAdjusting, session.isDraft], [false, false]);
  assert.equal(session.revision, revision);
  session.adjust(weeks(25));
  session.select(session.summer);
  assert.equal(session.pipeline.find('season').parameters.min, 22);
});
