import test from 'node:test';
import assert from 'node:assert/strict';
import { findVersions, outlineVersions, treeLayout } from '@vistrails/provenance-view';

test('ordered tree layout keeps siblings apart and centers parents on each level', () => {
  for (const parents of [
    [null],
    [null, 0, 1, 1, 1, 2, 2, 4, 6, 6, 5, 4, 8, 9],
    Array.from({ length: 1000 }, (_, i) => (i ? ((i * 37) % 197) % i : null)),
  ]) {
    const widths = parents.map((_, i) => 1 + ((i * 7) % 5));
    const points = treeLayout(
      parents.map((parent, i) => ({ parent, width: widths[i] })),
      0.5,
    );
    const isClear = (a, b) => points[b].x - points[a].x >= (widths[a] + widths[b]) / 2 + 0.5 - 1e-6;
    assert.ok(Math.abs(Math.min(...points.map(({ x }, i) => x - widths[i] / 2))) < 1e-6);
    const levels = new Map();
    for (const [i, { x, y }] of points.entries()) {
      const siblings = levels.get(y) ?? [];
      siblings.push(i);
      levels.set(y, siblings);
      if (i) assert.equal(y, points[parents[i]].y + 1);
      const children = parents.flatMap((parent, j) => (parent === i ? [j] : []));
      if (children.length) {
        assert.ok(Math.abs(x - (points[children[0]].x + points[children.at(-1)].x) / 2) < 1e-6);
        for (let j = 1; j < children.length; j++) assert.ok(isClear(children[j - 1], children[j]));
      }
    }
    for (const level of levels.values()) {
      level.sort((a, b) => points[a].x - points[b].x);
      for (let i = 1; i < level.length; i++) assert.ok(isClear(level[i - 1], level[i]));
    }
  }
});

test('tree layout spreads small subtrees between large ones', () => {
  // The first and the last child have five children each. The two leaves between them share the space.
  const parents = [null, 0, 0, 0, 0, 1, 1, 1, 1, 1, 4, 4, 4, 4, 4];
  const [, ...points] = treeLayout(parents.map((parent) => ({ parent })));
  const [a, b, c, d] = points.map(({ x }) => x);
  assert.deepEqual(
    [b - a, c - b, d - c].map((space) => space.toFixed(6)),
    Array(3).fill((5 / 3).toFixed(6)),
  );
});

test('tree layout handles a long history and rejects a broken one', () => {
  const chain = treeLayout(Array.from({ length: 50000 }, (_, i) => ({ parent: i ? i - 1 : null })));
  assert.deepEqual(chain.at(-1), { x: 0.5, y: 49999 });
  assert.throws(() => treeLayout([{ parent: null }, { parent: 1 }]), /Invalid parent/);
});

/** A history with the given parents. Only what the outline reads is filled in. */
function historyOf(parents, current, changes = {}) {
  const versions = [];
  const when = new Date('2026-01-01T12:00:00Z');
  parents.forEach((parent, id) => {
    const { label = 'V' + id, note = '', ...annotations } = changes[id] ?? {};
    versions.push({ id, parent: versions[parent], label, note, when, annotations });
  });
  return { versions, current: versions[current] };
}
const idsOf = (versions) => versions.map(({ id }) => id);
const shown = (nodes) => nodes.map(({ version, parent, skipped }) => [version.id, parent, idsOf(skipped)]);

test('histories that were put together have several trees, next to each other', () => {
  const nodes = [null, 0, 0, null, 3].map((parent) => ({ parent }));
  assert.deepEqual(treeLayout(nodes), [
    { x: 1, y: 0 },
    { x: 0.5, y: 1 },
    { x: 1.5, y: 1 },
    { x: 2.5, y: 0 },
    { x: 2.5, y: 1 },
  ]);
});

test('an outline collapses long runs of routine versions', () => {
  const chain = [null, 0, 1, 2, 3, 4];
  assert.deepEqual(shown(outlineVersions(historyOf(chain, 5))), [
    [0, null, []],
    [5, 0, [1, 2, 3, 4]],
  ]);
  assert.equal(outlineVersions(historyOf(chain, 5), { expanded: new Set([1, 2, 3, 4]) }).length, 6);
  // An open run can be closed again, from the line above its first version.
  const opened = outlineVersions(historyOf(chain, 5), { expanded: new Set([1, 2, 3, 4]) });
  assert.deepEqual(
    opened.map(({ collapsible }) => idsOf(collapsible)),
    [[], [1, 2, 3, 4], [], [], [], []],
  );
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
  const history = historyOf([null, 0, 1, 0], 3, { 1: { hidden: true } });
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
