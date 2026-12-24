import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import { Engine, History, Pipeline, Session } from '@vistrails/dataflow';
import { Cancelled, EngineClient, Runner, serve } from '@vistrails/runner';

const number = { name: 'number', parts: (value) => ({ value }), elements: () => ({}) };
/** Without a limit, a promise that never settles would stop everything. */
const test = (name, run) => nodeTest(name, { timeout: 10_000 }, run);
const tick = () => new Promise((resolve) => setTimeout(resolve));

/** A number, and something that waits until the test lets it go on. */
function createTypes() {
  const waiting = [];
  const ran = [];
  const start = {
    name: 'start',
    version: 1,
    inputs: {},
    outputs: { value: number },
    resolve: ({ value = 0 }) => ({ value }),
    run: (_, { value }) => ({ outputs: { value } }),
  };
  const compute = (name, isSlow) => ({
    name,
    version: 1,
    isSlow,
    inputs: { value: { type: number } },
    outputs: { value: number },
    resolve: ({ factor = 1 }) => ({ factor }),
    async run({ value }, { factor }, progress) {
      progress?.('started');
      await new Promise((resolve) => waiting.push(resolve));
      if (value < 0) throw Error('Negative');
      ran.push(value * factor);
      return { outputs: { value: value * factor } };
    },
  });
  const types = [start, compute('quick', false), compute('slow', true), { ...start, name: 'view', outputs: {} }];
  /** Let modules finish until some work ends, or until a condition holds. */
  const release = async (goal) => {
    let isDone = false;
    const end = () => (isDone = true);
    if (typeof goal !== 'function') goal.then(end, end);
    while (!isDone && !(typeof goal === 'function' && goal())) {
      waiting.splice(0).forEach((resolve) => resolve());
      await tick();
    }
  };
  return { types, ran, release };
}

/** A worker in the same thread. Messages are copied and arrive later, as between threads. */
function createWorker(handlers) {
  let isStopped = false;
  const deliver = (target, message) => {
    const data = structuredClone(message);
    setImmediate(() => !isStopped && target.onmessage({ data }));
  };
  const scope = { postMessage: (message) => deliver(worker, message) };
  const worker = { postMessage: (message) => deliver(scope, message), terminate: () => (isStopped = true) };
  serve(handlers, scope);
  return worker;
}

async function connect(options) {
  const setup = createTypes();
  let starts = 0;
  const client = new EngineClient(() => {
    starts++;
    return createWorker({
      open: ({ name }, steps) => ({ engine: new Engine(setup.types, { steps }), reply: `Hello ${name}` }),
      count: ({ factor }, engine) => engine.steps.size * factor,
      fail: () => assert.fail('No'),
    });
  }, options);
  const pipelineOf = (value, type = 'quick') =>
    new Pipeline(setup.types)
      .add('start', setup.types[0], { value })
      .add('view', setup.types[3])
      .add(
        'result',
        setup.types.find(({ name }) => name === type),
      )
      .connect('start.value', 'result.value');
  return { ...setup, client, pipelineOf, starts: () => starts };
}

/** A client and a runner with a session. */
async function work(type) {
  const connection = await connect({ finished: () => runner.announce() });
  const { client, types, pipelineOf } = connection;
  const news = [];
  const runner = new Runner(client, {
    nameVersion: (after) => `Value ${after.find('start').parameters.value}`,
    failed: (error) => news.push(error.message),
    running: (module) => news.push(module),
    adjusted: () => news.push('adjusted'),
  });
  await client.open({ name: 'A' });
  const session = new Session(types, { history: History.start(pipelineOf(1, type).toJSON(), 'Start').toJSON() });
  runner.open(session);
  return { ...connection, runner, session, news, pipelineOf: (value) => pipelineOf(value, type) };
}

test('a worker answers its own requests and those of every app', async () => {
  const progress = [];
  const { client, pipelineOf, release } = await connect({ progress: (...news) => progress.push(news) });
  await assert.rejects(client.ask('count', { factor: 1 }), /Nothing is open/);
  const opening = client.open({ name: 'B' });
  // This one waits for the engine.
  assert.equal(await client.ask('count', { factor: 10 }), 0);
  assert.equal(await opening, 'Hello B');
  await assert.rejects(client.ask('fail', {}), /No/);
  const pipeline = pipelineOf(5);
  const run = client.run(pipeline);
  await release(run);
  assert.equal(await run, true);
  assert.deepEqual(progress, [['result', 'started']]);
  const ref = { step: pipeline.signatures.get('result'), output: 'value' };
  assert.equal(await client.value(ref), 5);
  assert.equal(client.value(ref), client.value(ref));
  assert.equal(client.steps.size, 2);
  const verdicts = client.verify(pipeline);
  await release(verdicts);
  assert.deepEqual([...(await verdicts).values()], ['verified', 'verified']);
  await assert.rejects(client.value({ ...ref, output: 'other' }), /no output/);
});

test('a worker gets only what can run', async () => {
  const { client, pipelineOf, types, release } = await connect();
  await client.open({ name: 'A' });
  const complete = pipelineOf(5);
  const opened = Pipeline.open(
    types.filter(({ name }) => name !== 'quick'),
    complete.toJSON(),
  );
  const run = client.run(opened);
  await release(run);
  assert.deepEqual([...client.steps.keys()], [complete.signatures.get('start')]);
  const verdicts = client.verify(opened);
  await release(verdicts);
  assert.deepEqual(Object.fromEntries(await verdicts), { start: 'verified', result: 'unverified' });
});

test('of many runs only the last one matters', async () => {
  const { client, pipelineOf, ran, release } = await connect();
  await client.open({});
  const runs = [1, 2, 3, 4].map((value) => client.run(pipelineOf(value)));
  await release(Promise.all(runs));
  assert.deepEqual(await Promise.all(runs), [true, false, false, true]);
  assert.deepEqual(ran, [1, 4]);
  // A failure belongs to whoever asked for that run.
  const [failing, next] = [client.run(pipelineOf(-1)), client.run(pipelineOf(5))];
  failing.catch(() => {});
  await release(next);
  await assert.rejects(failing, /Negative/);
  assert.equal(await next, true);
});

test('stopping cancels everything, and the record stays', async () => {
  const { client, pipelineOf, starts, release } = await connect();
  await client.open({});
  const done = client.run(pipelineOf(1));
  await release(done);
  await done;
  const runs = [client.run(pipelineOf(2)), client.run(pipelineOf(3))].map((run) => run.catch((error) => error));
  await tick();
  client.stop();
  for (const error of await Promise.all(runs)) assert.ok(error instanceof Cancelled);
  await client.open({}, client.steps.values());
  assert.equal(starts(), 2);
  assert.equal(await client.ask('count', { factor: 1 }), client.steps.size);
  // Nothing has to run.
  assert.equal(await client.run(pipelineOf(1)), true);
});

test('opening another project leaves nothing of the one before', async () => {
  const workers = [];
  const sent = [];
  const news = [];
  const client = new EngineClient(
    () => {
      const worker = { postMessage: (message) => sent.push(message), terminate() {} };
      workers.push(worker);
      return worker;
    },
    { finished: () => news.push('step'), progress: () => news.push('progress') },
  );
  const answer = ({ id }, message) => workers[0].onmessage({ data: { id, ...message } });
  const open = (steps) => {
    const opening = client.open({}, steps);
    answer(sent.at(-1), { reply: undefined });
    return opening;
  };
  const ref = { step: 'sha256:a', output: 'value' };
  await open();
  const first = client.value(ref);
  answer(sent.at(-1), { reply: 1 });
  assert.equal(await first, 1);

  const pending = client.value({ ...ref, output: 'other' });
  const runs = [client.run(new Pipeline([])), client.run(new Pipeline([]))];
  const cancelled = [pending, ...runs].map((request) => assert.rejects(request, Cancelled));
  const run = sent.at(-1);
  await open();
  await Promise.all(cancelled);
  // The worker does not know yet that nobody waits for these.
  answer(run, { step: { signature: 'sha256:old' } });
  answer(run, { progress: { module: 'a', value: 1 } });
  answer(run, { reply: undefined });
  assert.deepEqual([client.steps.size, news], [0, []]);

  const again = client.value(ref);
  assert.equal(sent.at(-1).type, 'value');
  answer(sent.at(-1), { reply: 2 });
  assert.equal(await again, 2);
  const next = client.run(new Pipeline([]));
  answer(sent.at(-1), { step: { signature: 'sha256:new' } });
  answer(sent.at(-1), { reply: undefined });
  assert.equal(await next, true);
  assert.deepEqual([[...client.steps.keys()], news], [['sha256:new'], ['step']]);

  client.stop();
  const count = sent.length;
  client.value(ref).catch(() => {});
  assert.equal(sent.length, count + 1, 'a new worker is asked again');
});

test('quick changes run at once and become a preview', async () => {
  const { runner, session, pipelineOf, ran, release } = await work('quick');
  const edits = [2, 3, 4].map((value) => runner.edit(pipelineOf(value)));
  assert.deepEqual([session.isDraft, runner.isRunning, runner.isLocked], [true, true, false]);
  await release(Promise.all(edits));
  assert.deepEqual([session.isPreview, session.current.label, runner.isRunning], [true, 'Value 4', false]);
  assert.deepEqual(ran, [2, 4]);
  const decided = runner.edit(pipelineOf(5), { isDecided: true });
  await release(decided);
  assert.deepEqual([session.isPreview, session.current.label, session.current.parent], [false, 'Value 5', 0]);
  const next = runner.edit(pipelineOf(6));
  await release(next);
  assert.equal(session.isPreview, true);
});

test('a slow change waits until the user asks', async () => {
  const { runner, session, pipelineOf, ran, news, release } = await work('slow');
  await runner.edit(pipelineOf(2), { isDecided: true });
  assert.deepEqual([session.isDraft, runner.isRunning, ran.length], [true, false, 0]);
  const asked = runner.edit(session.settled, { isAsked: true });
  assert.equal(runner.isLocked, true);
  await release(asked);
  assert.deepEqual(news, ['start', 'result']);
  assert.deepEqual([session.isPreview, ran], [true, [2]]);
  // An adjustment never starts something slow.
  session.accept();
  runner.adjust(pipelineOf(3));
  await release(tick());
  assert.deepEqual([session.pipeline.find('start').parameters.value, ran], [3, [2]]);
  await runner.commit();
  assert.deepEqual([session.isDraft, session.isAdjusting], [true, false]);
});

test('a quick change that fails is taken back, and an asked one waits', async () => {
  const quick = await work('quick');
  const edit = quick.runner.edit(quick.pipelineOf(-1), { isDecided: true });
  await quick.release(edit);
  assert.deepEqual([quick.session.isDraft, quick.session.isPreview, quick.news], [false, false, ['Negative']]);
  const slow = await work('slow');
  const asked = slow.runner.edit(slow.pipelineOf(-1), { isAsked: true });
  await slow.release(asked);
  assert.deepEqual([slow.session.isDraft, slow.runner.isRunning, slow.news.at(-1)], [true, false, 'Negative']);
});

test('adjustments follow the pointer, and the last one becomes an edit', async () => {
  const { runner, session, pipelineOf, ran, news, release } = await work('quick');
  for (const value of [2, 3, 4]) runner.adjust(pipelineOf(value));
  await release(() => news.length);
  // The first was computed in vain, and nobody has to hear of it.
  assert.deepEqual([ran, news], [[2, 4], ['adjusted']]);
  assert.deepEqual([session.isAdjusting, session.isDraft, session.document.history.versions.length], [true, false, 1]);
  await runner.commit();
  assert.deepEqual([ran.length, session.isPreview, session.current.label], [2, true, 'Value 4']);

  runner.adjust(pipelineOf(-1));
  await release(() => news.length > 1);
  assert.deepEqual([session.isAdjusting, session.isPreview, news.at(-1)], [false, true, 'Negative']);
});

test('an edit whose run was replaced by an adjustment still becomes a preview', async () => {
  const { runner, session, pipelineOf, client, release } = await work('quick');
  const background = client.run(pipelineOf(9));
  const edit = runner.edit(pipelineOf(2));
  runner.adjust(pipelineOf(3));
  await release(Promise.all([background, edit]));
  assert.deepEqual([session.current.label, session.isAdjusting], ['Value 2', true]);
  assert.ok(client.steps.has(session.settled.signatures.get('result')));
});

test('a session that was closed gets no more results', async () => {
  const { runner, session, pipelineOf, release } = await work('quick');
  const edit = runner.edit(pipelineOf(2));
  runner.open();
  await release(edit);
  assert.deepEqual([session.isDraft, session.isPreview, runner.isRunning], [true, false, false]);
});
