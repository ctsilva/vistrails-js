import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, History, openDocument, Pipeline, saveDocument, Session } from '@vistrails/dataflow';

const data = { name: 'data', parts: (value) => ({ value }), elements: () => ({}) };
const node = {
  name: 'node',
  version: 1,
  inputs: { a: { type: data, isOptional: true }, b: { type: data, isOptional: true } },
  outputs: { out: data },
  resolve: (parameters) => parameters,
  run: () => ({ outputs: { out: 0 } }),
};
const strict = { ...node, name: 'strict', inputs: { a: { type: data } } };
/** Make modules and connections from text such as `a>b b>c`. */
const pipelineOf = (text) => {
  const pairs = text.split(' ').map((pair) => pair.split('>'));
  const names = [...new Set(pairs.flat())];
  const pipeline = names.reduce((made, name) => made.add(name, node), new Pipeline([node, strict]));
  return pairs.reduce((made, [from, to]) => {
    return made.connect(`${from}.out`, made.sourceOf(to, 'a') ? `${to}.b` : `${to}.a`);
  }, pipeline);
};
const chain = pipelineOf('a>b b>c c>d');
const groupsOf = (pipeline) => Object.fromEntries(pipeline.groups.map(({ name, members }) => [name, members]));

test('a group changes no result and no module', async () => {
  const grouped = chain.group('middle', ['b', 'c'], { title: 'The middle' });
  assert.deepEqual(grouped.signatures, chain.signatures);
  assert.deepEqual(grouped.modules, chain.modules);
  assert.ok(grouped.computesLike(chain));
  assert.deepEqual(grouped.changesFrom(chain).regrouped, ['middle']);
  assert.deepEqual(chain.changesFrom(grouped).regrouped, ['middle']);
  assert.deepEqual(chain.groups, [], 'the pipeline before is as it was');
  assert.ok(!('groups' in chain.toJSON()));
  const engine = new Engine([node]);
  await engine.run(chain);
  const { size } = engine.steps;
  await engine.run(grouped);
  assert.equal(engine.steps.size, size);
  assert.equal(grouped.findGroup('middle').title, 'The middle');
  assert.deepEqual(grouped.ungroup('middle').toJSON(), chain.toJSON());
});

test('groups can be in groups', () => {
  const inner = chain.group('inner', ['b', 'c']);
  const outer = inner.group('outer', ['a', 'inner']);
  assert.deepEqual(groupsOf(outer), { inner: ['b', 'c'], outer: ['a', 'inner'] });
  assert.deepEqual(outer.modulesIn('outer'), ['a', 'b', 'c']);
  assert.equal(outer.groupOf('inner'), 'outer');
  assert.equal(outer.groupOf('d'), undefined);
  // A new group is made where its members are.
  const deeper = chain.group('outer', ['a', 'b', 'c']).group('inner', ['b', 'c']);
  assert.deepEqual(groupsOf(deeper), { outer: ['a', 'inner'], inner: ['b', 'c'] });
  assert.deepEqual(groupsOf(deeper.ungroup('outer')), { inner: ['b', 'c'] });
  assert.deepEqual(groupsOf(deeper.ungroup('inner')), { outer: ['a', 'b', 'c'] });
  assert.throws(() => inner.group('mixed', ['a', 'b']), /not in the same group/);
});

test('removing modules changes the groups, and empty ones go', () => {
  const grouped = chain.group('inner', ['b', 'c']).group('outer', ['a', 'inner']);
  assert.deepEqual(groupsOf(grouped.remove('b')), { inner: ['c'], outer: ['a', 'inner'] });
  assert.deepEqual(groupsOf(grouped.remove('b', 'c')), { outer: ['a'] });
  assert.deepEqual(groupsOf(grouped.remove('inner')), { outer: ['a'] });
  const left = grouped.remove('outer');
  assert.deepEqual(groupsOf(left), {});
  assert.deepEqual(
    left.modules.map(({ name }) => name),
    ['d'],
  );
  assert.throws(() => grouped.remove('nothing'), /no module "nothing"/);
});

test('data must not leave a group and come back', () => {
  assert.throws(() => chain.group('ends', ['a', 'c']), /leave the group "ends" and come back/);
  const open = pipelineOf('a>b c>d').group('ends', ['a', 'd']);
  assert.ok(open.isCircular('b', 'c'), 'only through the group');
  assert.ok(!open.isCircular('a', 'd'), 'inside it');
  assert.throws(() => open.connect('b.out', 'c.a'), /come back/);
  assert.ok(chain.isCircular('c', 'a') && chain.isCircular('a', 'a') && !chain.isCircular('a', 'c'));
  // Each of these groups is fine without the other.
  const crossed = pipelineOf('a>b c>d');
  crossed.group('one', ['a', 'd']);
  crossed.group('two', ['b', 'c']);
  assert.throws(() => crossed.group('one', ['a', 'd']).group('two', ['b', 'c']), /come back/);
  // Inside a group, the same holds.
  const inside = pipelineOf('a>b b>c').group('all', ['a', 'b', 'c']);
  assert.throws(() => inside.group('ends', ['a', 'c']), /come back/);
});

test('mistakes in groups are refused', () => {
  const withGroups = (...groups) => new Pipeline([node], { ...chain.toJSON(), groups });
  assert.throws(() => withGroups({ name: 'a', members: ['b'] }), /called "a"/);
  assert.throws(() => withGroups({ name: 'g', members: ['b'] }, { name: 'g', members: ['c'] }), /same name/);
  assert.throws(() => withGroups({ name: 'g', members: [] }), /empty/);
  assert.throws(() => withGroups({ name: 'g', members: ['x'] }), /no module "x"/);
  assert.throws(() => withGroups({ name: 'g', members: ['b'] }, { name: 'h', members: ['b'] }), /twice/);
  assert.throws(() => withGroups({ name: 'g', members: ['h'] }, { name: 'h', members: ['g'] }), /contains itself/);
  assert.throws(() => chain.group('g', ['a']).add('g', node), /called "g"/);
  assert.throws(() => chain.ungroup('a'), /no group "a"/);
});

test('a group has the ports that lead outside, and those that are free', () => {
  const grouped = pipelineOf('a>b a>c b>d c>d d>e').add('s', strict).group('g', ['b', 'c', 'd', 's']);
  const { inputs, outputs } = grouped.portsOf('g');
  const texts = (ports) => ports.map(({ module, port }) => `${module}.${port}`).sort();
  assert.deepEqual(texts(inputs), ['b.a', 'c.a', 's.a']);
  assert.deepEqual(texts(outputs), ['d.out', 's.out']);
});

test('groups are saved, and need no new version', () => {
  const session = new Session([node], { history: History.start(chain.toJSON(), 'Start').toJSON() });
  session.edit(session.settled.group('middle', ['b', 'c']).changeGroup('middle', { isOpen: true, title: 'Mid' }));
  assert.ok(!session.isDraft);
  assert.equal(session.document.history.versions.length, 1);
  const text = saveDocument({ history: session.document.history, steps: new Map() });
  const opened = new Session([node], { history: openDocument(text).history });
  assert.deepEqual(opened.pipeline.groups, [{ name: 'middle', members: ['b', 'c'], isOpen: true, title: 'Mid' }]);
  // Without the module types, the groups are still there.
  assert.equal(Pipeline.open([], opened.pipeline.toJSON()).groups.length, 1);
});
