/**
 * @module RelationId
 * Identifies the relations of a step, so that a record can say later whether they are still the same.
 *
 * Only what they say counts, not how: each is turned into its pairs of elements, in order. So `same` and a table that
 * says the same have the same ID, and a module can list its relations and pairs in any order.
 */
import { contentId, digest, type ContentId } from '@vistrails/history';
import type { ModuleRun } from './provenance.ts';
import { assertFits, pairsOf, type Relation } from './relation.ts';

type Ends = Omit<Relation, 'map'>;

const ENDS = ['input', 'from', 'output', 'to'] as const;

/** Check the relations of a step, and identify them. None at all have an ID too.
 * @throws If they do not fit the data. */
export async function identifyRelations(
  relations: readonly Relation[],
  { inputs, outputs }: Pick<ModuleRun, 'inputs' | 'outputs'>,
  steps: ReadonlyMap<string, ModuleRun>,
): Promise<ContentId> {
  // Several relations can be between the same elements. A trace follows them all, so they count as one.
  const found = new Map<string, { ends: Ends; lists: Uint32Array[] }>();
  for (const { input, from, output, to, map } of relations) {
    const ref = inputs[input];
    const inputCount = ref && steps.get(ref.step)?.outputs[ref.output]?.elements[from];
    const outputCount = outputs[output]?.elements[to];
    if (inputCount === undefined || outputCount === undefined)
      throw Error(`Unknown elements in the relation ${from} → ${to}`);
    assertFits(map, inputCount, outputCount);
    const key = JSON.stringify([input, from, output, to]);
    const entry = found.get(key) ?? { ends: { input, from, output, to }, lists: [] };
    entry.lists.push(pairsOf(map, inputCount));
    found.set(key, entry);
  }
  const described = [...found.values()]
    .sort((a, b) => compare(a.ends, b.ends))
    .map(async ({ ends, lists }) => ({ ...ends, pairs: await digest(inOrder(lists)) }));
  return contentId(await Promise.all(described));
}

function compare(a: Ends, b: Ends): number {
  const end = ENDS.find((name) => a[name] !== b[name]);
  if (!end) return 0;
  return a[end] < b[end] ? -1 : 1;
}

/** All pairs once, by input element and then by output element. */
function inOrder(lists: readonly Uint32Array[]): Uint32Array {
  if (lists.length === 1 && isInOrder(lists[0])) return lists[0];
  const keys = new BigUint64Array(lists.reduce((sum, { length }) => sum + length / 2, 0));
  let count = 0;
  for (const pairs of lists)
    for (let i = 0; i < pairs.length; i += 2) keys[count++] = (BigInt(pairs[i]) << 32n) | BigInt(pairs[i + 1]);
  keys.sort();
  const unique = keys.filter((key, i) => !i || key !== keys[i - 1]);
  const sorted = new Uint32Array(2 * unique.length);
  unique.forEach((key, i) => {
    sorted[2 * i] = Number(key >> 32n);
    sorted[2 * i + 1] = Number(key & 0xffffffffn);
  });
  return sorted;
}

function isInOrder(pairs: Uint32Array): boolean {
  for (let i = 2; i < pairs.length; i += 2)
    if (pairs[i] < pairs[i - 2] || (pairs[i] === pairs[i - 2] && pairs[i + 1] <= pairs[i - 1])) return false;
  return true;
}
