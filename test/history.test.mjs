/** node --test history.test.mjs */
import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '@vistrails/history';

const labels = (steps) => steps.map(({ label }) => label);

test('going back and continuing makes a branch, and loses nothing', () => {
  const history = History.start([], { who: 'Ana' });
  history.change('Add box', ['box']);
  const two = history.change('Add triangle', ['box', 'triangle']);
  history.undo();
  assert.deepEqual(history.state, ['box']);
  history.redo();
  assert.equal(history.current, two);
  history.undo();
  history.change('Add star', ['box', 'star']);
  assert.deepEqual(labels(history.versions), ['Start', 'Add box', 'Add triangle', 'Add star']);
  // Redo goes to where the user was last
  history.undo();
  history.redo();
  assert.deepEqual(history.state, ['box', 'star']);
  history.go(two);
  assert.deepEqual(labels(history.trace(two)), ['Start', 'Add box', 'Add triangle']);
  assert.equal(two.who, 'Ana');
});

test('the same state is no change, but going there again is a version', () => {
  const history = History.start({ x: 1 });
  const first = history.current;
  assert.equal(history.change('Nothing', { x: 1 }), first);
  history.change('Right', { x: 2 });
  assert.notEqual(history.change('Left', { x: 1 }), first);
  assert.equal(history.versions.length, 3);
});

test('a result that is no version leads back to one', () => {
  const history = History.start([1, 2]);
  const version = history.change('More', [1, 2, 3]);
  const sum = history.record({ from: { numbers: version }, to: { sum: 6, count: 3 }, how: 'sum', label: 'Sum' });
  const mean = history.record({ from: { sum: sum.to.sum, count: sum.to.count }, to: { mean: 2 }, label: 'Mean' });
  assert.equal(history.versions.length, 2);
  assert.deepEqual(labels(history.trace(mean)), ['Start', 'More', 'Sum', 'Mean']);
  assert.throws(() => history.record({ from: { sum } }), /Which result/);
  assert.throws(() => history.go(sum), /not a version/);
});

test('a saved history opens as it was, and shows if someone changed it', () => {
  const history = History.start([]);
  const version = history.change('Add box', ['box']);
  history.annotate(version, { label: 'A box', note: 'The first one' });
  const text = history.save();
  const opened = History.open(text, { who: 'Ben' });
  assert.equal(opened.save(), text);
  assert.deepEqual(
    [opened.state, opened.current.label, opened.current.note, opened.canUndo],
    [['box'], 'A box', 'The first one', true],
  );
  assert.throws(() => History.open(text.replace('"box"', '"bat"')), /data was changed/);
  assert.throws(() => History.open(text.replace(/"when": "20/, '"when": "19')), /missing, or was changed/);
});

test('the state is safe from changes that nobody recorded', () => {
  const shapes = [{ x: 1 }];
  const history = History.start(shapes);
  shapes[0].x = 5;
  assert.equal(history.state[0].x, 1);
  assert.throws(() => (history.state[0].x = 5), TypeError);
});

test('versions share arrays, and blocks of them', () => {
  const positions = new Float32Array(9000).map((_, i) => i);
  const history = History.start({ positions, colors: new Uint8Array(3000) }, { blockSize: 1024 });
  const start = history.arrayBytes;
  positions[0] = 99;
  assert.equal(history.state.positions[0], 0);
  assert.equal(history.change('Nothing', { ...history.state }), history.current);
  history.change('Paint', { ...history.state, colors: new Uint8Array(3000).fill(7) });
  assert.equal(history.arrayBytes, start + 3000);
  const moved = history.state.positions.slice();
  moved[5000] = -1;
  history.change('Move one', { ...history.state, positions: moved });
  assert.equal(history.arrayBytes, start + 3000 + 1024);

  const text = history.save();
  const opened = History.open(text);
  assert.deepEqual([opened.state.positions, opened.arrayBytes], [moved, history.arrayBytes]);
  opened.undo();
  assert.deepEqual([opened.state.positions[5000], opened.state.colors[0]], [5000, 7]);
  assert.equal(opened.save().length, text.length);
  // The names do not depend on the blocks
  const whole = History.start({ positions: history.state.positions }, { blockSize: Infinity });
  const cut = History.start({ positions: moved }, { blockSize: 8 });
  assert.equal(whole.current.record.to.state, cut.current.record.to.state);

  history.state.positions[1] = 5;
  assert.throws(() => history.save(), /Change a copy/);
});

test('a change can say how it was made, and by whom', () => {
  const history = History.start([1], { who: 'Ana' });
  const plain = history.change('Add 2', [1, 2]);
  const version = history.change('Double', [2, 4], { how: { multiply: 2 }, who: 'Assistant' });
  assert.deepEqual([plain.how, plain.who], [undefined, 'Ana']);
  assert.deepEqual(
    [version.how, version.who, version.parent, version.parent.state],
    [{ multiply: 2 }, 'Assistant', plain, [1, 2]],
  );
  assert.equal(history.change('More', [5]).who, 'Ana');
  assert.throws(() => history.go(History.start([1]).current), /not in this history/);
});

test('results can be found again, and what they led to', () => {
  const history = History.start([1, 2]);
  const stats = history.record({
    from: { numbers: history.current },
    to: { sum: 3, count: 2 },
    how: { module: 'Stats' },
  });
  const report = history.record({ from: { sum: stats.to.sum }, to: { text: 'It is 3' } });
  const page = history.record({ from: { report }, to: { html: '<p>It is 3' } });
  assert.deepEqual(history.usesOf(stats), [report, page]);
  assert.deepEqual(history.usesOf(stats.to.count), []);
  assert.deepEqual(history.usesOf(history.current), [stats, report, page]);

  const opened = History.open(history.save());
  const [found] = opened.steps.filter(({ how }) => how?.module === 'Stats');
  assert.equal(found.to.sum.value, 3);
  assert.equal(opened.usesOf(found).length, 2);
});

test('a result can be an array, or a list of them', () => {
  const history = History.start(0);
  const [one, two] = [Float32Array.of(1, 2), Uint8Array.of(3)];
  history.record({ to: { one, list: [one, two] } });
  const { to } = History.open(history.save()).steps[1];
  assert.deepEqual([to.one.value, to.list.value], [one, [one, two]]);
});

test('two people can work apart, and put it together', () => {
  const history = History.start({ list: [] }, { who: 'Ana' });
  const fork = history.fork({ who: 'Ben' });
  const theirs = fork.change('Theirs', { list: [Float32Array.of(1)] });
  fork.annotate(theirs, { preferred: true });
  const mine = history.change('Mine', { list: [2] });
  assert.equal(history.steps.length, 2);

  const merged = history.merge(fork);
  assert.equal(history.current, mine);
  assert.deepEqual([merged.who, merged.parent, merged.annotations.preferred], ['Ben', mine.parent, true]);
  history.go(theirs);
  assert.equal(history.state.list[0][0], 1);
  assert.equal(history.current, merged);
  history.annotate(merged, { preferred: undefined });
  assert.equal(history.merge(fork), merged);
  assert.deepEqual(merged.annotations, { label: 'Theirs' });
  assert.throws(() => (merged.label = 'Other'), TypeError);
  assert.equal(History.open(history.save()).versions.length, 3);
});

test('what JSON does not have is there after saving, or never was', () => {
  const own = Object.assign(Object.create(null), { x: 1 });
  const state = { limits: [-Infinity, Infinity, NaN], when: new Date(0), left: undefined, list: [undefined], own };
  const how = { max: Infinity, min: undefined, weights: Float32Array.of(1, 2) };
  const history = History.start(state);
  const step = history.record({ from: { state: history.current }, how });
  own.x = 2;
  for (const opened of [history, History.open(history.save())]) {
    assert.deepEqual(opened.state, {
      limits: [-Infinity, Infinity, NaN],
      when: '1970-01-01T00:00:00.000Z',
      list: [null],
      own: { x: 1 },
    });
    assert.deepEqual({ ...opened.step(step.id).how }, { max: Infinity, weights: Float32Array.of(1, 2) });
  }
  assert.throws(() => history.change('Map', new Map()), /JSON data/);
});

test('listeners hear of a change once, when it is there', () => {
  const history = History.start(0);
  const seen = [];
  history.subscribe(() => seen.push(history.state));
  history.change('One', 1);
  history.record({ from: { state: history.current } });
  assert.deepEqual(seen, [1, 1]);
});

test('a file cannot have annotations that mean something else', () => {
  const history = History.start(0);
  const { id } = history.current;
  for (const [annotations, message] of [
    [{ picture: 'https://example.org/a.png' }, /data URL/],
    [{ picture: 5 }, /data URL/],
    [{ note: 5 }, /note must be text/],
    [{ hidden: 'no' }, /true or false/],
    ['text', /need names/],
  ]) {
    const file = { ...history.toJSON(), annotations: { [id]: annotations } };
    assert.throws(() => History.open(file), message);
  }
  assert.throws(() => History.open({ ...history.toJSON(), labels: { [id]: 5 } }), /label must be text/);
});

test('hiding the open version opens its parent, and only one version is preferred', () => {
  const history = History.start(0);
  const [one, two] = [history.change('One', 1), history.change('Two', 2)];
  let changes = 0;
  history.subscribe(() => changes++);
  history.annotate(one, { hidden: true });
  assert.equal(history.current, one.parent);
  history.annotate(one, { hidden: false });
  assert.deepEqual(one.annotations, { label: 'One' });
  history.annotate(one, { preferred: true });
  history.annotate(two, { preferred: true });
  assert.deepEqual([history.preferred, one.annotations.preferred], [two, undefined]);
  assert.equal(changes, 4);
  assert.throws(() => history.annotate(one.parent, { hidden: true }), /first version/);
  assert.throws(() => history.annotate(one, { label: ' ' }), /needs a name/);
});
