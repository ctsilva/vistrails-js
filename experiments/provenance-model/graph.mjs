/** Walks through steps, and places them for a drawing. Knows nothing about what they mean. */

/** The hash of the step in a reference. */
export const stepOf = (reference) => reference.split('#')[0];
const before = (step) => [
  ...new Set(
    Object.values(step.from ?? {})
      .flat()
      .map(stepOf),
  ),
];

/** A step and everything that led to it. */
export function walkBack(steps, start) {
  const found = new Set();
  const waiting = [start];
  for (let hash; (hash = waiting.pop());)
    if (!found.has(hash)) {
      found.add(hash);
      waiting.push(...before(steps[hash]));
    }
  return found;
}

/** The steps with what came directly from any of them. */
export function withNext(steps, chosen) {
  const next = Object.keys(steps).filter((hash) => before(steps[hash]).some((other) => chosen.has(other)));
  return new Set([...chosen, ...next]);
}

/**
 * Leave out steps in the middle of a line, where nothing happens but the next step.
 *
 * @returns For each step that stays, the ones before it with the number of steps in between.
 */
export function shorten(steps, chosen, kept) {
  const next = new Map();
  for (const hash of chosen) for (const other of before(steps[hash])) next.set(other, (next.get(other) ?? 0) + 1);
  const comesFrom = (hash) => before(steps[hash]).filter((other) => chosen.has(other));
  const isInLine = (hash) => !kept(hash) && comesFrom(hash).length === 1 && next.get(hash) === 1;
  const short = new Map();
  for (const hash of chosen) {
    if (isInLine(hash)) continue;
    const links = comesFrom(hash).map((other) => {
      let skipped = 0;
      for (; isInLine(other); skipped++) [other] = comesFrom(other);
      return { other, skipped };
    });
    short.set(hash, links);
  }
  return short;
}

/** Rows from the oldest at the top. A step is below everything that it comes from, and near it. */
export function place(short) {
  const rowOf = new Map();
  const visit = (hash) => {
    if (!rowOf.has(hash)) rowOf.set(hash, 1 + Math.max(-1, ...short.get(hash).map(({ other }) => visit(other))));
    return rowOf.get(hash);
  };
  const rows = [];
  for (const hash of short.keys()) (rows[visit(hash)] ??= []).push(hash);
  const columnOf = new Map();
  for (const row of rows) {
    const wish = (hash) => {
      const columns = short.get(hash).map(({ other }) => columnOf.get(other));
      return columns.length ? columns.reduce((a, b) => a + b) / columns.length : 0;
    };
    let free = 0;
    for (const hash of row.toSorted((a, b) => wish(a) - wish(b))) {
      columnOf.set(hash, Math.max(free, Math.round(wish(hash))));
      free = columnOf.get(hash) + 1;
    }
  }
  const nodes = [...short.keys()].map((hash) => ({ hash, row: rowOf.get(hash), column: columnOf.get(hash) }));
  const links = [...short].flatMap(([to, froms]) => froms.map(({ other, skipped }) => ({ from: other, to, skipped })));
  return { nodes, links, rows: rows.length, columns: 1 + Math.max(-1, ...columnOf.values()) };
}

/** How many lines were removed and added between two texts. */
export function countLines(before, after) {
  let [a, b] = [before.split('\n'), after.split('\n')];
  while (a.length && b.length && a[0] === b[0]) [a, b] = [a.slice(1), b.slice(1)];
  while (a.length && b.length && a.at(-1) === b.at(-1)) [a, b] = [a.slice(0, -1), b.slice(0, -1)];
  let row = new Uint32Array(b.length + 1);
  for (const line of a) {
    const next = new Uint32Array(b.length + 1);
    for (let j = 0; j < b.length; j++) next[j + 1] = line === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]);
    row = next;
  }
  return { removed: a.length - row[b.length], added: b.length - row[b.length] };
}
