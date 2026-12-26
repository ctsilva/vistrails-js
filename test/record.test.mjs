/** What ran is in the history of a pipeline, and an engine can go on from there. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defineModule,
  Engine,
  History,
  listOf,
  listRuns,
  openDocument,
  Pipeline,
  recordRun,
  saveDocument,
  Session,
} from '@vistrails/dataflow';

const days = listOf('days');
const reopen = (history) => openDocument(saveDocument({ history }));

test('a module can choose parameters and summaries that JSON does not have', async () => {
  const mean = { ...days, name: 'mean', summary: () => ({ mean: NaN }) };
  const limited = {
    ...defineModule({
      name: 'limited',
      outputs: { days: mean },
      run: (_, { max }) => ({ outputs: { days: [1, 2].filter((day) => day < max) } }),
    }),
    resolve: () => ({ max: Infinity, min: undefined }),
  };
  const pipeline = new Pipeline([limited]).add('limited', limited);
  const engine = new Engine([limited]);
  await engine.run(pipeline);
  const history = History.start(pipeline.toJSON());
  recordRun(history, history.current, pipeline, engine.steps);
  const { steps } = reopen(history);
  assert.equal(steps[0].parameters.max, Infinity);
  assert.ok(Number.isNaN(steps[0].outputs.days.summary.mean));
  // The data is made again with these parameters, and has to be the same.
  assert.deepEqual(await new Engine([limited], { steps }).value(pipeline.output('limited.days')), [1, 2]);
});

test('a module that failed is recorded once, with what it used', async () => {
  const one = defineModule({ name: 'one', outputs: { days }, run: () => ({ outputs: { days: [1] } }) });
  const broken = defineModule({
    name: 'broken',
    inputs: { days },
    outputs: { days },
    run: () => {
      throw Error('No');
    },
  });
  const pipeline = new Pipeline([one, broken]).add('one', one).add('broken', broken).connect('one.days', 'broken.days');
  const engine = new Engine([one, broken]);
  const { failures } = await engine.run(pipeline).catch((error) => error);
  const history = History.start(pipeline.toJSON());
  for (let i = 0; i < 2; i++) recordRun(history, history.current, pipeline, engine.steps, { failures });
  const [failed, ...others] = history.steps.filter(({ how }) => how?.error);
  assert.deepEqual([failed.label, failed.how.error, others.length], ['broken failed', 'No', 0]);
  assert.equal(failed.from.days.step.how.module, 'one');
  assert.deepEqual(history.steps.at(-1).how, { ran: ['one'], failed: ['broken'] });
  assert.deepEqual(
    reopen(history).steps.map(({ type }) => type),
    ['one/1'],
  );
});

/** Two people run a random module. Each gets other numbers, and Ana also counts hers. */
async function drawTwice() {
  let draws = 0;
  const draw = defineModule({
    name: 'draw',
    outputs: { days },
    isDeterministic: false,
    run: () => ({ outputs: { days: [++draws] } }),
  });
  const count = defineModule({
    name: 'count',
    inputs: { days },
    outputs: { days },
    run: ({ days }) => ({ outputs: { days: [days.length] } }),
  });
  const types = [draw, count];
  const alone = new Pipeline(types).add('draw', draw);
  const counted = alone.add('count', count).connect('draw.days', 'count.days');
  const history = History.start(counted.toJSON(), { who: 'Ana' });
  const fork = history.fork({ who: 'Ben' });
  const bens = fork.change('Only draw', alone.toJSON());
  const [ana, ben] = [new Engine(types), new Engine(types)];
  await ana.run(counted);
  await ben.run(alone);
  recordRun(history, history.current, counted, ana.steps);
  recordRun(fork, bens, alone, ben.steps);
  history.merge(fork);
  return { history, bens, ana, ben, counted, types };
}

test('after a merge, a result still belongs to what it was made from', async () => {
  const { history, bens, ana, ben, counted } = await drawTwice();
  const signature = counted.signatures.get('draw');
  const drawnIn = ({ steps }) => steps.find((step) => step.signature === signature).outputs.days.id;
  const idOf = (engine) => engine.steps.get(signature).outputs.days.id;
  assert.notEqual(idOf(ana), idOf(ben));

  const own = reopen(history);
  assert.equal(drawnIn(own), idOf(ana));
  assert.equal(own.steps.length, 2);
  // With the version of Ben open, his numbers count. Ana's count came from others, so it is not there.
  history.go(bens);
  const other = reopen(history);
  assert.equal(drawnIn(other), idOf(ben));
  assert.equal(other.steps.length, 1);
});

test('equal results of different draws are different runs', async () => {
  const { history, ben, counted, types } = await drawTwice();
  await ben.run(counted);
  const { length } = history.steps;
  recordRun(history, history.versions[0], counted, ben.steps);
  // The draw is known, but this count was made from it, and not from the one of Ana.
  const [count, run, ...others] = history.steps.slice(length);
  assert.deepEqual([count.how.module, run.how.ran, others.length], ['count', ['count'], 0]);
  const { steps } = reopen(history);
  assert.equal(new Engine(types, { steps }).steps.get(counted.signatures.get('draw')).outputs.days.id, idAt(count));
});

/** The data that a count was made from. */
const idAt = ({ from }) => from.days.value.id;

test('a file lists the types of views that were only added', () => {
  const views = ['chart', 'map'].map((name) => defineModule({ name, inputs: {} }));
  const pipeline = new Pipeline(views).add('chart', views[0]);
  const session = new Session(views, History.start(pipeline.toJSON()));
  session.edit(pipeline.add('map', views[1]));
  assert.equal(session.history.versions.length, 1);
  assert.deepEqual(JSON.parse(saveDocument({ history: session.history })).app.types, ['chart/1', 'map/1']);
});

test('the list of runs says what ran, what was there, and what failed', async () => {
  const add = defineModule({
    name: 'add',
    title: 'Add',
    outputs: { days },
    run: (_, { by }) => ({ outputs: { days: [by] } }),
    defaults: { by: 1 },
  });
  const half = defineModule({
    name: 'half',
    title: 'Half',
    inputs: { days },
    outputs: { days },
    defaults: { limit: 9 },
    run({ days }, { limit }) {
      if (days[0] > limit) throw Error('Too much');
      return { outputs: { days } };
    },
  });
  const types = [add, half];
  const pipeline = new Pipeline(types).add('add', add).add('half', half).connect('add.days', 'half.days');
  const engine = new Engine(types);
  const session = new Session(types, History.start(pipeline.toJSON(), { who: 'Ana' }));
  await engine.run(pipeline);
  session.recordRun(engine.steps);

  // A change of the second module uses the result of the first.
  const limited = pipeline.configure('half', { limit: 5 });
  await engine.run(limited);
  session.edit(limited);
  session.propose('Limit 5');
  session.recordRun(engine.steps);
  assert.equal(listRuns(session.steps)[0].version.label, 'Limit 5', 'a preview is there too');
  session.accept();

  const wrong = limited.configure('add', { by: 10 });
  const { failures } = await engine.run(wrong).catch((error) => error);
  session.edit(wrong);
  // The same mistake again is nothing new.
  for (let i = 0; i < 2; i++) session.recordFailure('Add 10', failures);
  session.reject();
  session.history.record({ from: { shown: session.current }, to: { picture: 'x' }, label: 'Picture' });

  const listed = (steps) =>
    listRuns(steps).map(({ step, version, isAttempt, modules, reused }) => [
      step.label,
      version.label,
      isAttempt,
      modules.map(({ title, error }) => error ?? title).join(),
      reused,
    ]);
  const expected = [
    ['Picture', 'Limit 5', false, '', 0],
    ['Add 10 failed', 'Limit 5', true, 'Too much', 0],
    ['Run', 'Limit 5', false, 'Half', 1],
    ['Run', 'Start', false, 'Add,Half', 0],
  ];
  assert.deepEqual(listed(session.steps).toSorted(), expected.toSorted());
  assert.ok(
    listRuns(session.steps).every(
      ({ step, modules }) => step.who === 'Ana' && modules.every(({ duration, error }) => error || duration >= 0),
    ),
  );

  // It is all in the file, and is neither a version nor a result.
  const opened = reopen(session.history);
  assert.deepEqual(listed(opened.history.steps).toSorted(), expected.toSorted());
  assert.equal(opened.history.versions.length, 2);
  const attempt = opened.history.steps.find(({ how }) => how?.failures);
  assert.deepEqual([attempt.how.changed, attempt.who], [['add'], 'Ana']);
  assert.equal(new Pipeline(types, attempt.to.attempt.value).find('add').parameters.by, 10);
  assert.equal(opened.steps.length, 3);
});
