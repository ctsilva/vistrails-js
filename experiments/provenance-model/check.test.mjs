/** node --test check.test.mjs */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readGit } from './from-git.mjs';
import { readVt } from './from-vt.mjs';
import { readWorkflow } from './formats.mjs';
import { countLines, place, shorten, walkBack } from './graph.mjs';
import { hashOf, canonical, Provenance, splitReference } from './model.mjs';
import { compareWorkflows, workflowOf } from './notebook.mjs';

test('a repository with a merge, a new name and a deletion', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'repository-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const git = (...args) =>
    execFileSync('git', ['-C', folder, '-c', 'user.name=Ana', '-c', 'user.email=ana@example.org', ...args], {
      stdio: 'pipe',
    });
  const lines = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const commit = (changes, message) => {
    for (const [line, text] of Object.entries(changes)) lines[line] = text;
    writeFileSync(join(folder, 'one.txt'), lines.join('\n') + '\n');
    git('add', '.');
    git('commit', '-qm', message);
  };
  git('init', '-qb', 'main');
  commit({}, 'start');
  git('checkout', '-qb', 'side');
  commit({ 0: 'A' }, 'side');
  git('checkout', '-q', 'main');
  lines[0] = 'a';
  commit({ 7: 'H' }, 'main');
  git('merge', '-qm', 'merge', 'side');
  git('mv', 'one.txt', 'two.txt');
  git('commit', '-qm', 'rename');
  const provenance = new Provenance();
  readGit(provenance, folder, '.txt');
  const { steps, labels, bookmarks } = provenance.toJSON();
  const find = (label) => Object.keys(steps).find((hash) => labels[hash] === label);
  assert.equal(Object.keys(steps).length, 5);
  assert.deepEqual(
    new Set(
      Object.values(steps[find('merge')].from)
        .flat()
        .map((reference) => splitReference(reference)[0]),
    ),
    new Set([find('main'), find('side')]),
  );
  assert.equal(steps[find('rename')].how.git, 'renamed');
  assert.deepEqual(Object.values(bookmarks), ['two.txt']);
  assert.equal(walkBack(steps, find('rename')).size, 5);
  const { rows, columns } = place(shorten(steps, walkBack(steps, find('rename')), () => true));
  assert.deepEqual([rows, columns], [4, 2]);
  for (const [hash, step] of Object.entries(steps)) assert.equal(hashOf(canonical(step)), hash);

  git('rm', '-q', 'two.txt');
  git('commit', '-qm', 'delete');
  const after = new Provenance();
  readGit(after, folder, '.txt');
  const last = [...after.steps.values()].at(-1);
  assert.deepEqual([last.how.git, last.to, Object.keys(last.from)], ['deleted', undefined, ['two.txt']]);
  // The first history is a part of the longer one, so merging them is putting them together
  assert.ok([...provenance.steps.keys()].every((hash) => after.steps.has(hash)));
});

test('two histories, and references that lead nowhere', () => {
  const provenance = new Provenance();
  const step = { to: { map: null }, how: 'open' };
  assert.equal(provenance.record(step), provenance.record({ how: 'open', to: { map: null } }));
  assert.throws(() => provenance.record({}), /needs/);
  assert.throws(() => provenance.record({ from: { map: 'sha256:0#map' } }), /There is no/);
});

test('workflows in notebooks', () => {
  const notebook = (type, limit) =>
    JSON.stringify({
      cells: [
        { cell_type: 'code', source: '#| workflow: days' },
        {
          cell_type: 'code',
          source: [
            '#| module-id: warm\n',
            `#| module-type: ${type}\n`,
            '#| params:\n',
            `#|   - limit: ${limit}\n`,
            '#| inputs:\n',
            '#|   - days: read.days\n',
            '\n',
            'x = 1',
          ],
        },
      ],
    });
  const [a, b] = [workflowOf(notebook('t:Above', 20)), workflowOf(notebook('t:Over', 15))];
  assert.deepEqual(a.modules.warm, {
    type: 't:Above',
    parameters: { limit: '20' },
    inputs: { days: 'read.days' },
    code: 'x = 1',
  });
  assert.deepEqual(compareWorkflows(a, b), ['warm: type t:Above → t:Over', 'warm: parameter limit 20 → 15']);
  assert.equal(workflowOf('{"cells":[]}'), undefined);
  assert.deepEqual(countLines('a\nb\nc', 'a\nx\ny\nc'), { removed: 1, added: 2 });
});

test('a file of VisTrails with a branch, a changed parameter and a run', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'vistrail-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const add = (what, id, parent, attributes) =>
    `<add what="${what}" objectId="${id}" parentObjId="${parent}"><${what} id="${id}" ${attributes}/></add>`;
  const module = (id, name) => add('module', id, '', `name="${name}" package="p" version="1"`);
  const port = (id, type, moduleId, name) => add('port', id, 1, `type="${type}" moduleId="${moduleId}" name="${name}"`);
  const action = (id, prevId, ...changes) =>
    `<action id="${id}" prevId="${prevId}" user="Ana" date="2010-01-0${id} 10:00:00">${changes.join('')}</action>`;
  const value = (id, val) => `<parameter id="${id}" pos="0" val="${val}"/>`;
  writeFileSync(
    join(folder, 'vistrail'),
    `<vistrail version="1.0.4">${[
      action(1, 0, module(1, 'Read'), module(2, 'Count')),
      action(2, 1, add('connection', 1, '', ''), port(1, 'source', 1, 'days'), port(2, 'destination', 2, 'days')),
      action(3, 2, add('function', 1, 2, 'name="limit" pos="0"'), add('parameter', 1, 1, 'pos="0" val="&lt;20"')),
      action(4, 3, `<change what="parameter" oldObjId="1" newObjId="2" parentObjId="1">${value(2, '15')}</change>`),
      action(5, 2, '<delete what="module" objectId="2" parentObjId=""/>'),
    ].join('')}<actionAnnotation actionId="4" key="__tag__" value="warm"/></vistrail>`,
  );
  const exec = (id, name) =>
    `<moduleExec moduleId="${id}" moduleName="${name}" completed="1" cached="0" error="" tsStart="2010-01-04 11:00:00"/>`;
  const run = `<workflowExec parentVersion="4" name="warm" user="Ben" vtVersion="2">${exec(1, 'Read')}${exec(2, 'Count')}</workflowExec>`;
  // Two runs in the same second
  writeFileSync(join(folder, 'log'), run + '\n' + run);
  const file = join(folder, 'days.vt');
  execFileSync('zip', ['-q', '-j', file, join(folder, 'vistrail'), join(folder, 'log')]);

  const provenance = new Provenance();
  const { versions, problems } = readVt(provenance, file);
  assert.deepEqual(problems, []);
  const limitOf = (id) => versions.get(id).workflow.modules[2].functions[0].values;
  assert.deepEqual([limitOf('3'), limitOf('4')], [['<20'], ['15']]);
  assert.deepEqual(Object.keys(versions.get('5').workflow.modules), ['1']);
  const { steps, data } = provenance.toJSON();
  const read = (id) => readWorkflow(data[steps[versions.get(id).step].to.workflow]);
  assert.deepEqual(compareWorkflows(read('3'), read('4')), ['Count 2: parameter limit <20 → 15']);
  assert.deepEqual(read('4').modules['Count 2'].inputs, { days: 'Read 1.days' });

  const runs = Object.keys(steps).filter((hash) => steps[hash].how?.run);
  assert.equal(runs.length, 4);
  const count = runs.find((hash) => steps[hash].how.name === 'Count');
  // The result leads to the module before it, and to versions 4, 3, 2, 1 and the empty one, but not to 5
  assert.equal(walkBack(steps, count).size, 7);
  assert.ok(!walkBack(steps, count).has(versions.get('5').step));
});
