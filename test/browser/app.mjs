// What `startApp` does in cases that the examples do not have.
import assert from 'node:assert/strict';

export const path = 'test/browser/app.html';

/** Lets each case start an app in the page. The modules are in `modules.js`. */
function prepare() {
  const { read, scale, text, Pipeline, startApp } = window.packages;
  window.start = async (options = {}, isSlow = false) => {
    const type = { ...scale, isSlow };
    const pipeline = new Pipeline([read, type, text])
      .add('read', read)
      .add('scale', type, { by: 2 })
      .add('text', text)
      .connect('read.out', 'scale.in')
      .connect('scale.out', 'text.in');
    const drawn = [];
    const errors = [];
    const draw = (inputs, { unit }) => void drawn.push(inputs.in.join() + unit);
    const app = await startApp({ pipeline, views: { text: draw }, failed: (e) => errors.push(e.message), ...options });
    return { app, drawn, errors };
  };
  window.wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
}

const CASES = {
  async 'draws only what changed'() {
    const { app, drawn } = await window.start();
    await app.change('scale', { by: 3 });
    await window.wait(20);
    app.session.annotate(app.session.current, { note: 'A note' });
    await app.change('text', { unit: 'km' });
    await window.wait(20);
    return [drawn, app.session.isPreview];
  },
  async 'shows a view again that was overtaken'() {
    const { app, drawn } = await window.start();
    app.adjust('scale', { by: 5 });
    app.adjust('scale', { by: 2 });
    await window.wait(120);
    app.adjust('scale', { by: 5 });
    await window.wait(20);
    return [drawn.at(-1), new Set(drawn).size];
  },
  async 'returns to the last result after a failure'() {
    const { app, drawn, errors } = await window.start();
    await app.change('scale', { by: -1 });
    await window.wait(20);
    return [errors, app.pipeline.find('scale').parameters.by, drawn.at(-1)];
  },
  async 'waits for the user before a slow run'() {
    const { app, drawn } = await window.start({}, true);
    await app.change('scale', { by: 4 });
    const waits = app.session.isDraft;
    document.body.append(app.panel.element);
    app.panel.element.querySelector('.pv-run').click();
    await window.wait(40);
    return [waits, app.session.isPreview, drawn];
  },
  async 'saves without the preview, and computes again when opened'() {
    const { app } = await window.start();
    await app.change('scale', { by: 3 });
    app.session.accept();
    await app.change('scale', { by: 4 });
    const { app: opened, drawn } = await window.start({ saved: app.save() });
    opened.select(opened.session.versions[0]);
    await window.wait(40);
    return [opened.session.versions.map(({ label }) => label), drawn];
  },
  async 'runs in a worker'() {
    const { EngineClient } = window.packages;
    const start = () => new Worker(new URL('./worker.js', location.href), { type: 'module' });
    const engine = new EngineClient(start);
    await engine.open({});
    const { app, drawn } = await window.start({ engine });
    await app.change('scale', { by: 3 });
    app.session.accept();
    await app.change('scale', { by: -1 }); // fails
    const saved = app.save();
    engine.stop();
    const again = new EngineClient(start);
    await again.open({}, window.packages.openDocument(saved).steps);
    const { app: opened, drawn: redrawn } = await window.start({ engine: again, saved });
    await window.wait(100);
    again.stop();
    return [drawn, opened.session.current.label, redrawn];
  },
  async 'packs the data, in the page and in a worker'() {
    const { EngineClient, openFile } = window.packages;
    const { app } = await window.start();
    const packed = await app.pack({ data: 'all' });
    const { app: opened, drawn } = await window.start({ saved: packed.file });

    const engine = new EngineClient(() => new Worker(new URL('./worker.js', location.href), { type: 'module' }));
    const { steps } = await openFile(packed.file);
    await engine.open({ file: packed.file }, steps);
    const { app: remote, drawn: redrawn } = await window.start({ engine, saved: packed.file });
    const again = await remote.pack();
    const { data } = await openFile(again.file);
    engine.stop();
    const inEngine = opened.engine.data;
    return [drawn, redrawn, packed.missing, again.missing, steps.map((step) => [inEngine.has(step), data.has(step)])];
  },
  async 'opens a file whose pipeline fails here'() {
    const { app } = await window.start();
    const { read, scale, text } = window.packages;
    const broken = { ...read, run: () => Promise.reject(Error('Not here')) };
    const errors = [];
    const { startApp, Pipeline } = window.packages;
    const pipeline = new Pipeline([broken, scale, text]);
    const views = { text: () => {} };
    const failed = ({ message }) => errors.push(message);
    const opened = await startApp({ pipeline, views, saved: app.save(), failed });
    return [opened.session.versions.length, errors.includes('Not here')];
  },
  async 'keeps a failure that the user can repair'() {
    const { EngineClient } = window.packages;
    const engine = new EngineClient(() => new Worker(new URL('./worker.js', location.href), { type: 'module' }));
    await engine.open({});
    const { app, drawn } = await window.start({ engine, isEditable: true });
    await app.change('scale', { by: -1 });
    const failure = app.failureOf('scale');
    const { by } = app.pipeline.find('scale').parameters;
    await app.change('scale', { by: 4 });
    await window.wait(50);
    engine.stop();
    return [!!failure, by, app.failureOf('scale') ?? 'fine', app.session.isPreview, drawn.at(-1)];
  },
  async 'makes each action a version'() {
    const { app } = await window.start();
    const double = ({ by }) => ({ by: by * 2 });
    const made = await Promise.all([
      app.perform('First', 'scale', double),
      app.perform('Second', 'scale', double),
      app.perform('Fails', 'scale', { by: -1 }),
      app.perform('Same', 'scale', {}),
    ]);
    const { versions } = app.session;
    const { by } = app.pipeline.find('scale').parameters;
    return [made, versions.map(({ label }) => label), by, app.session.isDraft, app.session.isPreview];
  },
  async 'shows a history that was started apart and merged'() {
    const { History } = window.packages;
    const { app } = await window.start();
    const { session, panel } = app;
    document.body.append(panel.element);
    panel.setOpen(true);
    const other = History.start({ modules: [], connections: [] }, { label: 'Older', when: '2020-01-01' });
    session.history.merge(other);
    await app.perform('Newest', 'scale', { by: 3 });
    const names = (selector) => [...panel.element.querySelectorAll(selector)].map(({ textContent }) => textContent);
    const tree = names('.pv-node b');
    panel.element.querySelector('.pv-tools button:nth-of-type(2)').click();
    const gallery = names('.pv-gallery b');
    panel.element.remove();
    return [tree, gallery];
  },
  async 'draws one after another, and only the newest'() {
    const shown = [];
    const waiting = [];
    const draw = async (inputs) => {
      const text = inputs.in.join();
      if (text === '3,6') await new Promise((resolve) => waiting.push(resolve));
      shown.push(text);
    };
    const { app } = await window.start({ views: { text: draw } });
    void app.change('scale', { by: 3 });
    await window.wait(20);
    for (const by of [4, 6, 7]) void app.change('scale', { by });
    await window.wait(40);
    const before = [...shown];
    waiting.forEach((resolve) => resolve());
    await window.wait(20);
    return [before, shown];
  },
  async 'draws again after a drawing that failed'() {
    const shown = [];
    const draw = async (inputs) => {
      const text = inputs.in.join();
      if (text === '3,6') throw Error('No picture');
      shown.push(text);
    };
    const { app, errors } = await window.start({ views: { text: draw } });
    await app.change('scale', { by: 3 }).catch(() => {});
    await window.wait(20);
    await app.change('scale', { by: 4 });
    await window.wait(20);
    return [shown, errors.includes('No picture')];
  },
  async 'a form that was disconnected does nothing'() {
    const form = document.createElement('form');
    form.innerHTML = '<input name="scale.by" type="number">';
    const [by] = form.elements;
    const old = [];
    let disconnect;
    for (let i = 0; i < 4; i++) {
      const { app } = await window.start();
      disconnect?.();
      disconnect = app.bind(form);
      old.push(app);
    }
    by.value = '3';
    for (const type of ['input', 'change']) by.dispatchEvent(new Event(type, { bubbles: true }));
    await window.wait(20);
    return old.map(({ pipeline }) => pipeline.find('scale').parameters.by);
  },
  async 'lists what ran and what failed'() {
    const { app } = await window.start();
    const { session, panel } = app;
    document.body.append(panel.element);
    panel.setOpen(true);
    await app.change('scale', { by: 3 });
    session.accept();
    await app.change('scale', { by: -1 });
    await window.wait(20);
    const tab = [...panel.element.querySelectorAll('.pv-tools button')].find(
      ({ textContent }) => textContent === 'Log',
    );
    tab.click();
    const items = [...panel.element.querySelectorAll('.pv-runs > li')].map((item) => [
      item.querySelector('button').textContent,
      ...[...item.querySelectorAll('li')].map((module) => module.firstChild.textContent),
    ]);
    // A click goes to the version.
    panel.element.querySelector('.pv-runs > li:last-child button').click();
    await window.wait(20);
    const { label } = session.current;
    panel.element.remove();
    return [items, label];
  },
  async 'connects all kinds of fields'() {
    const { app } = await window.start();
    const form = document.createElement('form');
    form.innerHTML = `<input name="scale.by" type="number"><input name="scale.isRounded" type="checkbox">
      <input name="scale.mode" type="radio" value="a"><input name="scale.mode" type="radio" value="b">
      <select name="text.unit"><option>m</option><option>km</option></select><input name="other">`;
    app.bind(form);
    const [by, isRounded, a, b, unit] = form.elements;
    const before = [by.value, isRounded.checked, a.checked, b.checked];
    const send = (field, change) => {
      Object.assign(field, change);
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
      return app.commit();
    };
    await send(b, { checked: true });
    await send(isRounded, { checked: true });
    await send(by, { value: '' });
    await send(by, { value: '7' });
    await send(unit, { value: 'km' });
    const after = { ...app.pipeline.find('scale').parameters, ...app.pipeline.find('text').parameters };
    app.session.reject();
    return [before, after, [by.value, isRounded.checked, a.checked, b.checked]];
  },
};

const EXPECTED = {
  'draws only what changed': [['2,4m', '3,6m', '3,6km'], true],
  'shows a view again that was overtaken': ['5,10m', 2],
  'returns to the last result after a failure': [['Too small'], 2, '2,4m'],
  'waits for the user before a slow run': [true, true, ['2,4m', '4,8m']],
  'saves without the preview, and computes again when opened': [
    ['Start', 'Scale: by 3'],
    ['3,6m', '2,4m'],
  ],
  'opens a file whose pipeline fails here': [1, true],
  'packs the data, in the page and in a worker': [
    ['2,4m'],
    ['2,4m'],
    [],
    [],
    [
      [true, true],
      [true, true],
    ],
  ],
  'runs in a worker': [['2,4m', '3,6m'], 'Scale: by 3', ['3,6m']],
  'keeps a failure that the user can repair': [true, -1, 'fine', true, '4,8m'],
  'makes each action a version': [[true, true, false, false], ['Start', 'First', 'Second'], 8, false, false],
  'shows a history that was started apart and merged': [
    ['Start', 'Older', 'Newest'],
    ['Newest', 'Start', 'Older'],
  ],
  'draws one after another, and only the newest': [['2,4'], ['2,4', '3,6', '7,14']],
  'draws again after a drawing that failed': [['2,4', '4,8'], true],
  'a form that was disconnected does nothing': [2, 2, 2, 3],
  'lists what ran and what failed': [
    [
      ['Scale: by -1 failed, from Scale: by 3', 'Scale: Too small'],
      ['Scale: by 3', 'Scale'],
      ['Start', 'read', 'Scale'],
    ],
    'Start',
  ],
  'connects all kinds of fields': [
    ['2', false, true, false],
    { by: 7, isRounded: true, mode: 'b', unit: 'km' },
    ['2', false, true, false],
  ],
};

export async function run(page) {
  await page.waitForFunction(() => window.packages);
  await page.evaluate(prepare);
  for (const [name, test] of Object.entries(CASES))
    assert.deepEqual(await page.evaluate(`({ ${test.toString()} })[${JSON.stringify(name)}]()`), EXPECTED[name], name);
}
