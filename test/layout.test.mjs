import test from 'node:test';
import assert from 'node:assert/strict';
import { findVersions, outlineVersions, treeLayout } from '@faceta/provenance-view';

test('ordered tree layout keeps siblings apart and centers parents on each level', () => {
  for (const parents of [
    [null],
    [null, 0, 1, 1, 1, 2, 2, 4, 6, 6, 5, 4, 8, 9],
    Array.from({ length: 1000 }, (_, i) => (i ? ((i * 37) % 197) % i : null)),
  ]) {
    const points = treeLayout(parents.map((parent) => ({ parent })));
    const levels = new Map();
    for (const [i, { x, y }] of points.entries()) {
      const siblings = levels.get(y) ?? [];
      siblings.push(x);
      levels.set(y, siblings);
      if (i) assert.equal(y, points[parents[i]].y + 1);
      const children = points.filter((_, j) => parents[j] === i);
      if (children.length) {
        assert.equal(x, (children[0].x + children.at(-1).x) / 2);
        for (let j = 1; j < children.length; j++) assert.ok(children[j].x >= children[j - 1].x + 1);
      }
    }
    for (const level of levels.values()) {
      level.sort((a, b) => a - b);
      for (let i = 1; i < level.length; i++) assert.ok(level[i] - level[i - 1] >= 1);
    }
  }
});

/** A history with the given parents. Only what the outline reads is filled in. */
const historyOf = (parents, current, changes = {}) => ({
  current,
  versions: parents.map((parent, id) => ({
    id,
    parent,
    label: 'V' + id,
    created: '2026-01-01T12:00:00Z',
    ...changes[id],
  })),
});
const shown = (nodes) => nodes.map(({ version, parent, skipped }) => [version.id, parent, skipped]);

test('an outline collapses long runs of routine versions', () => {
  const chain = [null, 0, 1, 2, 3, 4];
  assert.deepEqual(shown(outlineVersions(historyOf(chain, 5))), [
    [0, null, []],
    [5, 0, [1, 2, 3, 4]],
  ]);
  assert.equal(outlineVersions(historyOf(chain, 5), { expanded: new Set([1, 2, 3, 4]) }).length, 6);
  // A note splits the run, and what remains is too short to collapse.
  assert.equal(outlineVersions(historyOf(chain, 5, { 2: { note: 'x' } })).length, 6);
  assert.equal(outlineVersions(historyOf(chain, 5), { found: new Set([3]) }).length, 6);
  // Forks and leaves are always shown.
  assert.deepEqual(
    outlineVersions(historyOf([null, 0, 1, 2, 3, 4, 4], 6)).map(({ version }) => version.id),
    [0, 4, 5, 6],
  );
});

test('hidden branches are left out, along with what follows them', () => {
  const history = historyOf([null, 0, 1, 0], 3, { 1: { isHidden: true } });
  assert.deepEqual(shown(outlineVersions(history)), [
    [0, null, []],
    [3, 0, []],
  ]);
  assert.equal(outlineVersions(history, { showsHidden: true }).length, 4);
});

test('search needs every word, in the name, the note or the description', () => {
  const { versions } = historyOf([null, 0, 0], 0, { 1: { note: 'Fewer gaps' }, 2: { label: 'Fewer holes' } });
  const find = (query) => [...findVersions(versions, query, ({ id }) => (id === 2 ? 'radius 2 mm' : ''))];
  assert.deepEqual(find('fewer'), [1, 2]);
  assert.deepEqual(find('GAPS fewer'), [1]);
  assert.deepEqual(find('fewer mm'), [2]);
  assert.deepEqual(find('  '), []);
});
