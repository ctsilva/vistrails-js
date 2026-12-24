import assert from 'node:assert/strict';
import test from 'node:test';
import { History, Session } from '@vistrails/dataflow';
import { birdModules, birdsPerHabitat } from '../examples/birds/birds.mjs';

const save = (value) => JSON.parse(JSON.stringify(value));
const weeks = (min) => birdsPerHabitat.configure('season', { column: 'week', min });
const spring = () => History.start(birdsPerHabitat.toJSON(), 'Spring');
const newSession = () =>
  new Session(birdModules, { history: spring().add(weeks(22).toJSON(), 'Summer').select(0).toJSON(), names: [] });

test('changing what was saved does not change the history', () => {
  const history = spring();
  const before = JSON.stringify(history);
  const saved = history.toJSON();
  saved.versions[0].label = 'Other';
  saved.versions[0].pipeline.modules[0].parameters.other = 1;
  assert.equal(JSON.stringify(history), before);
});

test('a history branches and never changes', () => {
  const first = spring();
  const summer = first.add(weeks(22).toJSON(), 'Summer');
  const branch = summer.select(0).add(weeks(30).toJSON(), 'Autumn');
  assert.equal(first.versions.length, 1);
  assert.deepEqual(
    branch.versions.map(({ parent }) => parent),
    [null, 0, 0],
  );
  assert.equal(new Set(branch.versions.map(({ uuid }) => uuid)).size, 3);
  assert.equal(branch.rename(2, 'Fall').annotate(2, ' why ').versions[2].note, 'why');
  assert.equal(branch.annotate(2, 'why').annotate(2, ' ').current.note, undefined);
  assert.deepEqual(new History(save(branch.prefer(1))).toJSON(), save(branch.prefer(1)));
  assert.deepEqual(branch.versions[1].pipeline.modules.find(({ name }) => name === 'season').parameters, {
    column: 'week',
    min: 22,
  });
});

test('hiding a version hides what was made from it, and deletes nothing', () => {
  const history = spring().add(weeks(22).toJSON(), 'Summer').add(weeks(30).toJSON(), 'Autumn');
  const hidden = history.hide(1);
  assert.equal(hidden.current.id, 0);
  assert.deepEqual(
    [0, 1, 2].map((id) => hidden.isHidden(id)),
    [false, true, true],
  );
  assert.deepEqual(save(hidden.reveal(1).select(2)), save(history));
  assert.throws(() => history.hide(0), /first version/);
});

test('a damaged history is refused', () => {
  const saved = spring().add(weeks(22).toJSON(), 'Summer').toJSON();
  for (const change of [
    ({ versions }) => (versions[1].parent = 1),
    ({ versions }) => (versions[1].id = 5),
    ({ versions }) => (versions[1].uuid = versions[0].uuid),
    ({ versions }) => (versions[1].label = ' '),
    ({ versions }) => (versions[1].created = 'then'),
    ({ versions }) => (versions[1].picture = 'https://example.com/a.png'),
    (history) => (history.current = 9),
    (history) => (history.preferred = -1),
  ]) {
    const damaged = save(saved);
    change(damaged);
    assert.throws(() => new History(damaged));
  }
});

test('an edit is a draft, then a preview, then a version', () => {
  const session = newSession();
  let changes = 0;
  session.subscribe(() => changes++);
  session.edit(weeks(30));
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [true, false, 'Spring']);
  assert.equal(session.pipeline.find('season').parameters.min, 30);
  assert.equal(session.undoTarget, null);
  session.propose('Autumn');
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [false, true, 'Autumn']);
  assert.throws(() => session.select(0), /preview/);
  // Changing a preview makes it a draft again.
  session.edit(weeks(31));
  assert.deepEqual([session.isDraft, session.isPreview, session.current.label], [true, false, 'Spring']);
  session.propose('Late autumn');
  session.accept();
  assert.deepEqual([session.current.id, session.current.parent, session.isPreview], [2, 0, false]);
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
  assert.deepEqual([session.isDraft, session.isPreview, session.current.id], [false, false, 0]);
});

test('rejecting a preview keeps what did not belong to it', () => {
  const session = newSession();
  const before = session.document.history;
  session.edit(weeks(30));
  session.propose('Autumn');
  session.annotate(2, 'Not good');
  session.annotate(0, 'Kept');
  session.update((document) => ({ ...document, names: ['A'] }));
  session.reject();
  assert.deepEqual(session.document, { history: save(new History(before).annotate(0, 'Kept')), names: ['A'] });
  session.edit(weeks(30));
  session.reject();
  assert.equal(session.isDraft, false);
});

test('a change of a view belongs to the version that is shown', () => {
  const session = newSession();
  const colorOf = ({ pipeline }) => pipeline.modules.find(({ name }) => name === 'chart').parameters.color;
  const paint = (color) => session.edit(session.pipeline.configure('chart', { color }));
  paint('red');
  const { document } = session;
  paint('red');
  assert.equal(session.document, document);
  assert.deepEqual([session.isDraft, colorOf(session.current)], [false, 'red']);
  session.edit(session.pipeline.configure('season', { column: 'week', min: 30 }));
  session.propose('Autumn');
  paint('blue');
  assert.deepEqual([session.isPreview, colorOf(session.current)], [true, 'blue']);
  session.reject();
  assert.equal(colorOf(session.current), 'red');
});

test('a session remembers where redo goes', () => {
  const session = newSession();
  session.select(1);
  session.undo();
  assert.deepEqual([session.current.id, session.redoTarget], [0, 1]);
  session.edit(weeks(30));
  assert.equal(session.redoTarget, null);
  // Nothing was computed for the draft, so it can be left.
  session.select(0);
  assert.equal(session.isDraft, false);
  session.edit(weeks(30));
  session.propose('Autumn');
  session.accept();
  session.undo();
  assert.equal(session.redoTarget, 2);
  session.hide(2);
  assert.equal(session.redoTarget, null);
  session.redo();
  assert.equal(session.current.id, 0);
});

test('an adjustment is shown, and then kept or dropped', () => {
  const session = newSession();
  const min = () => session.pipeline.find('season').parameters.min;
  const { document } = session;
  let changes = 0;
  session.subscribe(() => changes++);
  session.adjust(weeks(25));
  session.adjust(weeks(26));
  assert.deepEqual([min(), changes], [26, 2]);
  assert.deepEqual([session.isAdjusting, session.isDraft, session.undoTarget], [true, false, null]);
  assert.equal(session.settled.find('season').parameters.min, undefined);
  assert.equal(session.document, document);
  session.revert();
  assert.deepEqual([session.isAdjusting, min()], [false, undefined]);

  session.adjust(weeks(27));
  // Notes and pictures can arrive meanwhile.
  session.annotate(0, 'Why');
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
  const { document } = session;
  session.adjust(weeks(25));
  session.adjust(birdsPerHabitat);
  session.commit();
  assert.deepEqual([session.isAdjusting, session.isDraft], [false, false]);
  assert.equal(session.document, document);
  session.adjust(weeks(25));
  session.select(1);
  assert.equal(session.pipeline.find('season').parameters.min, 22);
});
