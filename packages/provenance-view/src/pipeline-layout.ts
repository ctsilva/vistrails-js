/**
 * @module PipelineLayout
 * Places the modules and groups of a pipeline in rows, and leads the connections around them.
 *
 * Data flows down. A module is one row below the lowest of its inputs. Where a connection passes a row, it gets a
 * place in that row like a narrow module, so it never runs behind one. All connections of an output share these
 * places. The layout does not look for the fewest crossings. It only puts each module near its inputs.
 *
 * What is in a group gets a layout of its own. If the group is open, that is a part of the drawing. If it is closed, it
 * only says where the modules would be.
 */
import type { Pipeline, Port } from '@vistrails/dataflow';
import { levelOf, type LevelNode, type Link } from './pipeline-level.ts';

/** Space in pixels, between modules, between rows and around everything. */
const GAP_X = 16;
const GAP_Y = 30;
const MARGIN = 14;
/** How often to improve the places. An odd number ends with the way down. */
const ROUNDS = 7;
/** Width of the place for a connection that passes a row. */
const LANE_WIDTH = 2;
/** From the frame of an open group to what is in it. There is more at the top, for the title. */
export const FRAME = { side: MARGIN, top: MARGIN + 24 };
const EDGE_SIZE = { width: 8, height: 0 };
/** For modules in closed groups, which nobody has drawn. */
const UNKNOWN_SIZE = { width: 200, height: 62 };

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Where a connection passes a row. */
export interface Lane {
  x: number;
  top: number;
  bottom: number;
}

/** A connection between two neighbors, which are modules, groups, or ports at the edge of an open group. */
export interface Line extends Link {
  /** Bottom of the row where it starts. Modules in that row can be higher than the one that it comes from. */
  rowEnd: number;
  /** From top to bottom. */
  lanes: Lane[];
}

export interface PipelineLayout extends Size {
  /** Top left corner of each module and group, and the middle of the ports of open groups, by `edgeKey`. */
  corners: Map<string, Point>;
  /** Sizes of the open groups. */
  frames: Map<string, Size>;
  lines: Line[];
}

/** A node or a lane. */
interface Item {
  key: string;
  width: number;
  /** Items in rows above that it should be near. */
  above: string[];
}

const outputKey = ({ module, port }: Port) => JSON.stringify([module, port]);
const laneKey = (output: string, row: number) => `${row} ${output}`;

/**
 * @param sizes - Of all modules and closed groups that are drawn.
 * @param isOpen - Whether to show what is in a group. By default, the group says so.
 */
export function layoutPipeline(
  pipeline: Pipeline,
  sizes: ReadonlyMap<string, Size>,
  isOpen = (group: string) => !!pipeline.findGroup(group)!.isOpen,
): PipelineLayout {
  return layoutLevel(pipeline, undefined, sizes, isOpen);
}

function layoutLevel(
  pipeline: Pipeline,
  group: string | undefined,
  sizes: ReadonlyMap<string, Size>,
  isOpen: (group: string) => boolean,
): PipelineLayout {
  const nodes = levelOf(pipeline, group);
  const insides = new Map<string, PipelineLayout>();
  for (const { name, kind } of nodes)
    if (kind === 'group') insides.set(name, layoutLevel(pipeline, name, sizes, isOpen));
  const sizeOf = ({ name, kind }: LevelNode): Size => {
    if (kind === 'input' || kind === 'output') return EDGE_SIZE;
    return (kind === 'group' && isOpen(name) ? insides.get(name) : sizes.get(name)) ?? UNKNOWN_SIZE;
  };
  const level = placeNodes(nodes, new Map(nodes.map((node) => [node.name, sizeOf(node)])), group === undefined);
  for (const [name, inside] of insides) {
    if (isOpen(name)) insert(level, name, inside);
    else hide(level, pipeline, name, inside);
  }
  return level;
}

/** Put the layout of an open group where the group is. */
function insert(level: PipelineLayout, name: string, inside: PipelineLayout): void {
  const { x, y } = level.corners.get(name)!;
  level.frames.set(name, { width: inside.width, height: inside.height });
  for (const [key, size] of inside.frames) level.frames.set(key, size);
  for (const [key, corner] of inside.corners) level.corners.set(key, { x: x + corner.x, y: y + corner.y });
  for (const line of inside.lines) {
    const lanes = line.lanes.map((lane) => ({ x: x + lane.x, top: y + lane.top, bottom: y + lane.bottom }));
    level.lines.push({ ...line, rowEnd: y + line.rowEnd, lanes });
  }
}

/** Say where the modules of a closed group would be, starting at its corner. */
function hide(level: PipelineLayout, pipeline: Pipeline, name: string, inside: PipelineLayout): void {
  const { x, y } = level.corners.get(name)!;
  const members = pipeline.findGroup(name)!.members.map((member) => inside.corners.get(member)!);
  const left = Math.min(...members.map((corner) => corner.x));
  const top = Math.min(...members.map((corner) => corner.y));
  for (const [key, corner] of inside.corners) level.corners.set(key, { x: x + corner.x - left, y: y + corner.y - top });
}

function placeNodes(nodes: readonly LevelNode[], sizes: ReadonlyMap<string, Size>, isOutermost: boolean) {
  const rows = rowsOf(nodes);
  const lines = itemsOf(nodes, rows, sizes);
  const left = placeItems(lines);
  // Nodes of a row have the same top, and the row is as high as its highest node.
  const hasInputs = nodes.some(({ kind }) => kind === 'input');
  const tops = [isOutermost ? MARGIN : FRAME.top];
  // Ports are on the frame itself.
  if (hasInputs) tops[0] = 0;
  const bottoms: number[] = [];
  for (const [row, line] of lines.entries()) {
    bottoms.push(tops[row] + Math.max(0, ...line.map(({ key }) => sizes.get(key)?.height ?? 0)));
    tops.push(bottoms[row] + (hasInputs && !row ? FRAME.top : GAP_Y));
  }
  const start = Math.min(...left.values());
  const right = Math.max(...lines.flat().map(({ key, width }) => left.get(key)! + width));
  const x = (key: string) => MARGIN + left.get(key)! - start;
  const hasOutputs = nodes.some(({ kind }) => kind === 'output');
  const isEdge = new Set(nodes.filter(({ kind }) => kind === 'input' || kind === 'output').map(({ name }) => name));
  const layout: PipelineLayout = {
    width: 2 * MARGIN + right - start,
    height: bottoms[lines.length - 1] + (hasOutputs ? 0 : MARGIN),
    corners: new Map(
      [...rows].map(([name, row]) => [
        name,
        { x: x(name) + (isEdge.has(name) ? EDGE_SIZE.width / 2 : 0), y: tops[row] },
      ]),
    ),
    frames: new Map(),
    lines: [],
  };
  for (const link of nodes.flatMap(({ links }) => links)) {
    const from = rows.get(link.from.module)!;
    const key = outputKey(link.from);
    const passed = range(from + 1, rows.get(link.to.module)!);
    const lanes = passed.map((row) => ({
      x: x(laneKey(key, row)) + LANE_WIDTH / 2,
      top: tops[row],
      bottom: bottoms[row],
    }));
    layout.lines.push({ ...link, rowEnd: bottoms[from], lanes });
  }
  return layout;
}

/** The row of each node. Settings that views share are right above the first of these views. The inputs of a group have
 * the first row for themselves, and its outputs the last. */
function rowsOf(nodes: readonly LevelNode[]): Map<string, number> {
  const rows = new Map<string, number>();
  const settings = new Set(nodes.filter(({ isSettings }) => isSettings).map(({ name }) => name));
  const firstUse = new Map<string, number>();
  const first = nodes.some(({ kind }) => kind === 'input') ? 1 : 0;
  for (const { name, kind, links } of nodes) {
    if (settings.has(name) || kind === 'output') continue;
    const sources = links.map(({ from }) => from.module);
    // This leaves a row above for settings, which have none yet.
    const row = 1 + Math.max(first - 1, ...sources.map((source) => rows.get(source) ?? first));
    rows.set(name, kind === 'input' ? 0 : row);
    for (const source of sources)
      if (settings.has(source)) firstUse.set(source, Math.min(row, firstUse.get(source) ?? row));
  }
  for (const name of settings) rows.set(name, (firstUse.get(name) ?? first + 1) - 1);
  const last = 1 + Math.max(-1, ...rows.values());
  for (const { name, kind } of nodes) if (kind === 'output') rows.set(name, last);
  return rows;
}

/** Everything that needs a place, by row. */
function itemsOf(nodes: readonly LevelNode[], rows: ReadonlyMap<string, number>, sizes: ReadonlyMap<string, Size>) {
  const lines: Item[][] = range(0, 1 + Math.max(-1, ...rows.values())).map(() => []);
  const lanes = new Set<string>();
  for (const { name, links } of nodes) {
    const row = rows.get(name)!;
    const above = links.map(({ from }) => {
      const output = outputKey(from);
      let last = from.module;
      for (const passed of range(rows.get(from.module)! + 1, row)) {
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
