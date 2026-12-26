/** Files of the original VisTrails. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { listRuns, openDocument, openFile, Pipeline, pruneFile, saveDocument, Session } from '@vistrails/dataflow';
import { ZipWriter } from '../packages/dataflow/src/zip.ts';

const BASIC = 'org.vistrails.vistrails.basic';
/** The IDs of what an action adds have to be different, so everything gets the next one. */
let next = 0;
const add = (what, id, owner, element) =>
  `<add id="${next++}" objectId="${id}" parentObjId="${owner}" parentObjType="" what="${what}">${element}</add>`;
const remove = (what, id) =>
  `<delete id="${next++}" objectId="${id}" parentObjId="" parentObjType="" what="${what}" />`;
const module = (id, name, from = BASIC) =>
  add('module', id, '', `<module cache="1" id="${id}" name="${name}" namespace="" package="${from}" version="2.1" />`) +
  add('location', id, id, `<location id="${id}" x="10.0" y="${id * 100}.0" />`);
const set = (id, owner, name, ...values) =>
  add('function', id, owner, `<function id="${id}" name="${name}" pos="0" />`) +
  values
    .map(([type, value], i) =>
      add(
        'parameter',
        id * 10 + i,
        id,
        `<parameter id="${id * 10 + i}" pos="${i}" type="${BASIC}:${type}" val="${value}" />`,
      ),
    )
    .join('');
const port = (id, type, moduleId, name) => `<port id="${id}" moduleId="${moduleId}" name="${name}" type="${type}" />`;
const connect = (id, [from, output], [to, input]) =>
  add('connection', id, '', `<connection id="${id}" />`) +
  add('port', id * 10, id, port(id * 10, 'source', from, output)) +
  add('port', id * 10 + 1, id, port(id * 10 + 1, 'destination', to, input));
const action = (id, before, content, user = 'ana') =>
  `<action date="2013-10-14 15:05:0${id % 10}" id="${id}" prevId="${before}" session="0" user="${user}">${content}</action>`;
const about = (id, key, value) =>
  `<actionAnnotation actionId="${id}" id="${next++}" key="__${key}__" value="${value}" />`;

async function openOriginal(vistrail, others = {}) {
  const zip = new ZipWriter();
  const files = { vistrail: `<?xml version="1.0"?>\n<vistrail version="1.0.3">${vistrail}</vistrail>`, ...others };
  for (const [name, content] of Object.entries(files))
    await zip.add(name, typeof content === 'string' ? new TextEncoder().encode(content) : content);
  return openFile(zip.finish(), { who: 'Ben' });
}

const at = (history, number) => history.versions.find(({ how }) => how?.vistrail === number);

test('versions, tags, notes, pictures and hidden branches are there', async () => {
  const note =
    '&lt;html&gt;&lt;head&gt;&lt;style&gt;p {}&lt;/style&gt;&lt;/head&gt;&lt;p&gt;One &amp;amp; two&lt;/p&gt;&lt;p&gt;three&lt;/p&gt;';
  const { history, steps, problems } = await openOriginal(
    [
      action(1, 0, module(0, 'String') + set(0, 0, 'value', ['String', 'a &lt; b'])),
      action(2, 1, module(1, 'Integer') + set(1, 1, 'value', ['Integer', '7']), 'carl'),
      action(3, 1, remove('module', 0)),
      about(2, 'tag', 'Good'),
      about(2, 'notes', note),
      about(2, 'thumb', 'x.png'),
      about(3, 'prune', 'True'),
    ].join(''),
    { 'thumbs/x.png': Uint8Array.of(137, 80, 78, 71) },
  );
  assert.deepEqual([steps, problems, history.who], [[], [], 'Ben']);
  const [one, two, three] = [1, 2, 3].map((number) => at(history, number));
  assert.deepEqual([one.parent, two.parent, three.parent], [history.versions[0], one, one]);
  assert.deepEqual(
    [one.label, two.label, three.label, two.note],
    ['Add String', 'Good', 'Remove a module', 'One & two\nthree'],
  );
  assert.deepEqual([one.who, two.who, two.annotations.isNamed], ['ana', 'carl', true]);
  // Nobody knows the time zone, so it is the time that people saw, wherever the file is opened.
  assert.deepEqual([two.record.when, two.when.getHours()], ['2013-10-14T15:05:02', 15]);
  assert.equal(two.annotations.picture, 'data:image/png;base64,iVBORw==');
  // The last version is hidden, so the one before it is open.
  assert.deepEqual([three.annotations.hidden, history.current], [true, one]);
  assert.deepEqual(two.state.modules, [
    { name: 'String 0', type: 'basic.String/1', parameters: { value: 'a < b' }, position: { x: 14, y: 0 } },
    { name: 'Integer 1', type: 'basic.Integer/1', parameters: { value: 7 }, position: { x: 14, y: -140 } },
  ]);
  assert.deepEqual(three.state.modules, []);
});

test('an opened file is saved as one of this library, and modules with the same names run', async () => {
  const connected =
    module(0, 'String') + module(1, 'Out') + connect(0, [0, 'value'], [1, 'in']) + connect(1, [0, 'value'], [1, 'in']);
  const { history } = await openOriginal(action(1, 0, connected));
  const again = openDocument(saveDocument({ history }));
  assert.deepEqual(again.history.toJSON(), history.toJSON());
  // An input can have only one connection here.
  const { connections } = history.state;
  assert.deepEqual(
    connections.map(({ to }) => `${to.module}.${to.port}`),
    ['Out 1.in', 'Out 1.in 2'],
  );
  assert.deepEqual(new Session([], history).pipeline.missingTypes, ['basic.String/1', 'basic.Out/1']);
  const text = { name: 'text', parts: (value) => ({ value }), elements: () => ({}) };
  const string = {
    name: 'basic.String',
    version: 1,
    inputs: {},
    outputs: { value: text },
    resolve: (all) => all,
    run: () => {},
  };
  assert.deepEqual(new Session([string], history).pipeline.missingTypes, ['basic.Out/1']);
});

const inside = (content) => `<workflow id="" name="" version="">${content}</workflow>`;
const inner = (id, name, ...given) =>
  `<module id="${id}" name="${name}" package="${BASIC}"><location id="${id}" x="0" y="0" />${given
    .map(
      (value, i) =>
        `<function id="${i}" name="name" pos="0"><parameter id="0" pos="0" type="${BASIC}:String" val="${value}" /></function>`,
    )
    .join('')}</module>`;
const line = (id, from, to) =>
  `<connection id="${id}">${port(1, 'source', ...from)}${port(2, 'destination', ...to)}</connection>`;

test('groups and subworkflows become composites', async () => {
  const content =
    inner(1, 'InputPort', 'a') +
    inner(2, 'InputPort', 'free') +
    inner(3, 'Sum') +
    inner(4, 'OutputPort', 'result') +
    line(1, [1, 'InternalPipe'], [3, 'x']) +
    line(2, [3, 'y'], [4, 'InternalPipe']);
  const group = `<group id="1" name="Group" package="${BASIC}">${inside(content)}</group>`;
  const used = (id, version) =>
    add(
      'abstraction',
      id,
      '',
      `<abstraction id="${id}" name="Area" namespace="ns" internalVersion="${version}" package="local.abstractions" />`,
    );
  const own = (id, before, name) =>
    action(id, before, module(id, 'OutputPort') + set(id, id, 'name', ['String', name]));
  const { history, problems } = await openOriginal(
    action(
      1,
      0,
      module(0, 'String') +
        add('group', 1, '', group) +
        set(5, 1, 'free', ['Integer', '3']) +
        connect(0, [0, 'value'], [1, 'a']) +
        module(2, 'While') +
        connect(1, [1, 'self'], [2, 'loop']) +
        connect(2, [1, 'result'], [2, 'value']),
    ) +
      action(
        2,
        1,
        used(3, 1) + used(4, 2) + add('abstraction', 5, '', '<abstraction id="5" name="Gone" namespace="" />'),
      ),
    { 'abstraction_Area(ns).xml': `<vistrail>${own(1, 0, 'one')}${own(2, 1, 'two')}</vistrail>` },
  );
  assert.deepEqual(problems, ['The subworkflow Gone is not in the file']);
  const pipeline = Pipeline.open([], history.state);
  const type = pipeline.typeOf('Group 1');
  assert.deepEqual(
    [type.title, Object.keys(type.inputs), Object.keys(type.outputs)],
    ['Group', ['a', 'free'], ['result', 'self']],
  );
  assert.deepEqual(pipeline.connections.length, 3);
  assert.deepEqual(pipeline.find('Group 1').parameters, { free: 3 });
  assert.equal(pipeline.expanded.find('Group 1/InputPort 2').parameters.value, 3);
  // Each use has the version of the subworkflow that it was made with.
  const outputs = ['Area 3', 'Area 4'].map((name) => Object.keys(pipeline.typeOf(name).outputs));
  assert.deepEqual(outputs, [['one'], ['one', 'two']]);
  openDocument(saveDocument({ history }));
});

test('the log says what ran, but is no record that an engine can use', async () => {
  const exec = (id, name, more) =>
    `<moduleExec moduleId="${id}" moduleName="${name}" tsStart="2014-01-01 10:00:00" tsEnd="2014-01-01 10:00:04" ${more} />`;
  const run = (version, content) =>
    `<workflowExec parentVersion="${version}" tsStart="2014-01-01 10:00:00" tsEnd="2014-01-01 10:00:05" user="carl">${content}</workflowExec>`;
  const modules =
    exec(0, 'String', 'cached="1" completed="1" error=""') +
    exec(1, 'Slow', 'cached="0" completed="1" error=""') +
    exec(2, 'Bad', 'cached="0" completed="-1" error="No &lt;file&gt;"');
  const all = module(0, 'String') + module(1, 'Slow') + module(2, 'Bad');
  const { history, problems } = await openOriginal(action(1, 0, all), { log: run(1, modules) + run(9, '') });
  assert.deepEqual(problems, ['A run is of version 9, which is missing']);
  const [listed, ...others] = listRuns(history.steps);
  assert.equal(others.length, 0);
  assert.deepEqual([listed.version, listed.step.who, listed.reused], [history.current, 'carl', 1]);
  assert.deepEqual(listed.modules, [
    { title: 'Slow', duration: 4000 },
    { title: 'Bad', duration: 4000, error: 'No <file>' },
  ]);
  assert.deepEqual(openDocument(saveDocument({ history })).steps, []);
  const damaged = await openOriginal(action(1, 0, all), { log: '<workflowExec>' });
  assert.match(damaged.problems[0], /The log is damaged/);
});

test('a damaged file does not open, and the rest of a strange one does', async () => {
  await assert.rejects(openOriginal('<action>'), /The file is damaged/);
  const loop = module(0, 'A') + module(1, 'B') + connect(0, [0, 'o'], [1, 'i']) + connect(1, [1, 'o'], [0, 'i']);
  const { history, problems } = await openOriginal(
    action(1, 0, loop) + action(2, 7, '') + action(3, 1, remove('module', 0)),
  );
  assert.equal(at(history, 1).state.modules.length, 2);
  assert.deepEqual(problems, [
    'Version 1 is shown without its connections: The connections form a cycle',
    'Version 2 comes from version 7, which is missing',
    'A connection leads to a module that is not there',
  ]);
  const zip = new ZipWriter();
  await zip.add('vistrail', new TextEncoder().encode('<vistrail/>'));
  await assert.rejects(pruneFile(zip.finish()), /original VisTrails/);
});
