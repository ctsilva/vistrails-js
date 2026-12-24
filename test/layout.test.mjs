import test from 'node:test';
import assert from 'node:assert/strict';
import { treeLayout } from '@faceta/project';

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
