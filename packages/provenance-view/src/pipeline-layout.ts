/**
 * @module PipelineLayout
 * Places the modules of a pipeline in rows, and leads the connections around them.
 *
 * Data flows down. A module is one row below the lowest of its inputs. Where a connection passes a row, it gets a
 * place in that row like a narrow module, so it never runs behind one. All connections of an output share these
 * places. The layout does not look for the fewest crossings. It only puts each module near its inputs.
 */
import type { Pipeline } from '@vistrails/dataflow';

/** Space in pixels, between modules, between rows and around everything. */
const GAP_X = 16;
const GAP_Y = 30;
const MARGIN = 14;
/** How often to improve the places. An odd number ends with the way down. */
const ROUNDS = 7;
/** Width of the place for a connection that passes a row. */
const LANE_WIDTH = 2;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PipelineLayout extends Size {
  /** Top left corner of each module. */
  corners: Map<string, Point>;
  /** Where the connections of an output pass the rows between two modules, from top to bottom. Each is the middle of the
   * upper side of a row. */
  lanes(source: string, output: string, target: string): Point[];
}

/** A module or a lane. */
interface Item {
  key: string;
  width: number;
  /** Items in rows above that it should be near. */
  above: string[];
}

export const outputKey = (module: string, output: string) => JSON.stringify([module, output]);
const laneKey = (output: string, row: number) => `${row} ${output}`;

export function layoutPipeline(pipeline: Pipeline, sizes: ReadonlyMap<string, Size>): PipelineLayout {
  const rows = rowsOf(pipeline);
  const lines = itemsOf(pipeline, rows, sizes);
  const left = placeItems(lines);
  // Modules of a row have the same top, and the row is as high as its highest module.
  const tops = [MARGIN];
  for (const [row, line] of lines.entries()) {
    const heights = line.map(({ key }) => sizes.get(key)?.height ?? 0);
    tops.push(tops[row] + Math.max(0, ...heights) + GAP_Y);
  }
  const start = Math.min(...left.values());
  const right = Math.max(...lines.flat().map(({ key, width }) => left.get(key)! + width));
  const x = (key: string) => MARGIN + left.get(key)! - start;
  return {
    width: 2 * MARGIN + right - start,
    height: tops[lines.length] - GAP_Y + MARGIN,
    corners: new Map([...rows].map(([name, row]) => [name, { x: x(name), y: tops[row] }])),
    lanes(source, output, target) {
      const between = range(rows.get(source)! + 1, rows.get(target)!);
      const key = outputKey(source, output);
      return between.map((row) => ({ x: x(laneKey(key, row)) + LANE_WIDTH / 2, y: tops[row] }));
    },
  };
}

/** The row of each module. Settings that views share are right above the first of these views. */
function rowsOf(pipeline: Pipeline): Map<string, number> {
  const rows = new Map<string, number>();
  const isSettings = (name: string) => !!pipeline.typeOf(name).isSettings;
  const firstUse = new Map<string, number>();
  for (const { name } of pipeline.modules) {
    if (isSettings(name)) continue;
    const sources = Object.values(pipeline.sourcesOf(name)).map(({ module }) => module);
    // This leaves a row above for settings, which have none yet.
    const row = 1 + Math.max(-1, ...sources.map((source) => rows.get(source) ?? 0));
    rows.set(name, row);
    for (const source of sources.filter(isSettings))
      firstUse.set(source, Math.min(row, firstUse.get(source) ?? Infinity));
  }
  for (const { name } of pipeline.modules) if (isSettings(name)) rows.set(name, (firstUse.get(name) ?? 1) - 1);
  return rows;
}

/** Everything that needs a place, by row. */
function itemsOf(pipeline: Pipeline, rows: ReadonlyMap<string, number>, sizes: ReadonlyMap<string, Size>): Item[][] {
  const lines: Item[][] = range(0, 1 + Math.max(-1, ...rows.values())).map(() => []);
  const lanes = new Set<string>();
  for (const { name } of pipeline.modules) {
    const row = rows.get(name)!;
    const above = Object.values(pipeline.sourcesOf(name)).map(({ module, port }) => {
      const output = outputKey(module, port);
      let last = module;
      for (const passed of range(rows.get(module)! + 1, row)) {
        const key = laneKey(output, passed);
        if (!lanes.has(key)) lines[passed].push({ key, width: LANE_WIDTH, above: [last] });
        lanes.add(key);
        last = key;
      }
      return last;
    });
    lines[row].push({ key: name, width: sizes.get(name)!.width, above });
  }
  return lines;
}

/** Find the left side of each item. The first round goes down and puts each one below its inputs. The others also look
 * at what is below, which straightens long connections. */
function placeItems(lines: readonly Item[][]): Map<string, number> {
  const below = new Map<string, string[]>();
  for (const { key, above } of lines.flat())
    for (const other of above) below.set(other, [...(below.get(other) ?? []), key]);
  const left = new Map<string, number>();
  const centers = new Map<string, number>();
  for (let round = 0; round < ROUNDS; round++) {
    // Going up and down in turn lets a change reach both ends.
    for (const line of round % 2 ? [...lines].reverse() : lines) {
      const near = ({ key, above }: Item) => (round ? [...above, ...(below.get(key) ?? [])] : above);
      const wishes = new Map(line.map((item) => [item.key, mean(near(item).map((key) => centers.get(key)!))]));
      placeLine(line, wishes, left);
      for (const { key, width } of line) centers.set(key, left.get(key)! + width / 2);
    }
  }
  return left;
}

/** Place the items of a row as near as possible to where their centers should be. */
function placeLine(line: readonly Item[], wishes: ReadonlyMap<string, number | undefined>, left: Map<string, number>) {
  // Items without a wish go to the end, in the order of the pipeline.
  const sorted = [...line].sort((a, b) => compare(wishes.get(a.key), wishes.get(b.key)));
  let free = -Infinity;
  const moves: number[] = [];
  for (const { key, width } of sorted) {
    const wish = wishes.get(key);
    const wanted = wish === undefined ? Math.max(free, 0) : wish - width / 2;
    const x = Math.max(free, wanted);
    if (wish !== undefined) moves.push(x - wanted);
    left.set(key, x);
    free = x + width + GAP_X;
  }
  // Items were only pushed to the right. Share that between both sides.
  const shift = mean(moves) ?? 0;
  for (const { key } of sorted) left.set(key, left.get(key)! - shift);
}

const compare = (a: number | undefined, b: number | undefined) => {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);
  return a - b;
};

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;

const range = (start: number, end: number) => Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
