/**
 * @module Scene
 * What the canvas shows of a pipeline: a box for each module and closed group, a frame for each open group, and the
 * connections. It knows where everything is, and changes nothing in the pipeline.
 */
import type { App } from '@vistrails/app';
import { statusOf, type Pipeline, type Port, type Position } from '@vistrails/dataflow';
import { FRAME, layoutPipeline, titleOf } from '@vistrails/provenance-view';
import { create } from './elements.ts';
import { FrameView } from './frame-view.ts';
import { Lines } from './lines.ts';
import { NodeView, shapeOf } from './node-view.ts';
import type { Selection } from './selection.ts';
import type { Box } from './viewport.ts';

/** Space for a new module. Views are the largest. */
const NEW_WIDTH = 270;
const NEW_HEIGHT = 250;
const GAP = 16;
/** Where to look for free space, in pixels and steps to each side. */
const SEARCH_STEP = 30;
const SEARCH_STEPS = 40;
/** For modules in closed groups, which are not on the page. */
const HIDDEN_SIZE = { width: 230, height: 62 };
const HIDDEN_VIEW = { width: 270, height: 252 };

/** Something beside a group. */
interface Other {
  name: string;
  box: Box;
}

export class Scene {
  readonly element = create('div', { className: 'vt-sheet' });
  readonly lines = new Lines();
  /** By module or closed group. */
  readonly nodes = new Map<string, NodeView>();
  /** By open group. Outer ones come first. */
  private readonly frames = new Map<string, FrameView>();
  /** Every module, also those that are not shown. */
  private places = new Map<string, Position>();
  private readonly app: App;

  constructor(app: App) {
    this.app = app;
    this.element.append(this.lines.element);
  }

  /** Where every module is, also what was laid out automatically. */
  get positions(): ReadonlyMap<string, Position> {
    return this.places;
  }

  /** @param isStill - Leave everything where it is, because the user moves something. */
  update(selection: Selection, isStill: boolean): void {
    const { pipeline, engine } = this.app;
    const shown = shownNames(pipeline);
    this.keepNodes(pipeline, new Set(shown.nodes));
    const statuses = statusOf(pipeline, engine.steps);
    for (const name of shown.nodes) {
      let node = this.nodes.get(name);
      if (!node) {
        node = new NodeView(name, this.app);
        this.nodes.set(name, node);
        this.element.append(node.element);
      }
      const failures = pipeline.modulesIn(name).flatMap((module) => this.app.failureOf(module) ?? []);
      node.update(pipeline, statuses, failures[0], selection.names.has(name));
    }
    this.updateFrames(pipeline, shown.frames, selection);
    if (!isStill) this.places = this.findPlaces(pipeline);
    this.arrange(selection);
  }

  /** Move modules, without telling the pipeline. */
  move(places: ReadonlyMap<string, Position>, selection: Selection): void {
    for (const [name, place] of places) this.places.set(name, place);
    this.arrange(selection);
  }

  /** Where the modules of some modules and groups go if all move by the same distance. */
  shifted(names: Iterable<string>, dx: number, dy: number): Map<string, Position> {
    const modules = [...names].flatMap((name) => this.app.pipeline.modulesIn(name));
    return new Map(
      modules.map((name) => {
        const { x, y } = this.places.get(name)!;
        return [name, { x: Math.round(x + dx), y: Math.round(y + dy) }];
      }),
    );
  }

  /** Places for all modules, as if none had one. */
  automaticPlaces(pipeline: Pipeline): Map<string, Position> {
    const sizes = new Map([...this.nodes].map(([name, { size }]) => [name, size]));
    const { corners } = layoutPipeline(pipeline, sizes);
    return new Map(pipeline.modules.map(({ name }) => [name, corners.get(name)!]));
  }

  /** The box of a module or group, as it is shown. */
  boxOf(name: string): Box {
    const { pipeline } = this.app;
    const node = this.nodes.get(name);
    if (!pipeline.findGroup(name)) return { ...this.places.get(name)!, ...(node?.size ?? this.hiddenSize(name)) };
    const frame = this.frameOf(pipeline, name);
    if (pipeline.findGroup(name)!.isOpen) return frame;
    // A closed box is where the modules start.
    return { x: frame.x + FRAME.side, y: frame.y + FRAME.top, ...(node?.size ?? HIDDEN_SIZE) };
  }

  /** Everything that is shown. */
  get boxes(): Box[] {
    return [...this.nodes.keys(), ...this.frames.keys()].map((name) => this.boxOf(name));
  }

  /** Names of the modules and groups that are completely in an area. What is in a chosen group is left out. */
  namesIn(area: Box): string[] {
    const isIn = (name: string) => {
      const { x, y, width, height } = this.boxOf(name);
      return x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;
    };
    const found = new Set([...this.frames.keys(), ...this.nodes.keys()].filter(isIn));
    const { pipeline } = this.app;
    return [...found].filter((name) => !found.has(pipeline.groupOf(name) ?? ''));
  }

  /** What moves when a group opens, so that its frame covers nothing. What is below the closed box goes down, and what
   * is beside it to the right. If something is right above, the group itself goes down as well. */
  makeRoom(group: string): Map<string, Position> {
    const closed = this.boxOf(group);
    const open = this.frameOf(this.app.pipeline, group);
    const others = [...this.nodes.keys()]
      .filter((name) => name !== group)
      .map((name) => ({ name, box: this.boxOf(name) }));
    const isAcross = ({ box }: Other) => box.x < open.x + open.width + GAP && box.x + box.width + GAP > open.x;
    const isBeside = ({ box }: Other) => box.y < open.y + open.height + GAP && box.y + box.height + GAP > open.y;
    const isAbove = ({ box }: Other) => box.y + box.height <= closed.y;
    const isBelow = ({ box }: Other) => box.y >= closed.y + closed.height;
    const isRight = (other: Other) => !isAbove(other) && !isBelow(other) && other.box.x >= closed.x + closed.width;
    const above = others.filter((other) => isAbove(other) && isAcross(other));
    const below = others.filter((other) => isBelow(other) && isAcross(other));
    const right = others.filter((other) => isRight(other) && isAcross(other) && isBeside(other));
    const own = Math.max(0, ...above.map(({ box }) => box.y + box.height + GAP - open.y));
    const down = Math.max(0, ...below.map(({ box }) => open.y + own + open.height + GAP - box.y));
    const aside = Math.max(0, ...right.map(({ box }) => open.x + open.width + GAP - box.x));
    const namesOf = (test: (other: Other) => boolean) => others.filter(test).map(({ name }) => name);
    return new Map([
      ...this.shifted(own ? [group] : [], 0, own),
      ...this.shifted(down ? namesOf(isBelow) : [], 0, down),
      ...this.shifted(aside ? namesOf(isRight) : [], aside, 0),
    ]);
  }

  /** A place for a new module near a point, where it covers nothing if possible. */
  freePlace({ x, y }: Position): Position {
    const taken = this.boxes;
    const isFree = (place: Position) =>
      taken.every(
        (box) =>
          place.x > box.x + box.width + GAP ||
          place.x + NEW_WIDTH + GAP < box.x ||
          place.y > box.y + box.height + GAP ||
          place.y + NEW_HEIGHT + GAP < box.y,
      );
    const steps = Array.from({ length: 2 * SEARCH_STEPS + 1 }, (_, i) => (i - SEARCH_STEPS) * SEARCH_STEP);
    const places = steps.flatMap((dx) =>
      steps.map((dy) => ({ x: x - NEW_WIDTH / 2 + dx, y: y - NEW_HEIGHT / 2 + dy, distance: distanceOf(dx, dy) })),
    );
    const [best] = places.filter(isFree).sort((a, b) => a.distance - b.distance);
    return { x: Math.round(best?.x ?? x), y: Math.round(best?.y ?? y) };
  }

  /** The middle of a port, on its module or on the closed group that it is in. */
  portAt(port: Port, side: 'input' | 'output'): Position {
    const node = this.nodes.get(shownAs(this.app.pipeline, port.module))!;
    const corner = this.boxOf(node.name);
    const center = node.portCenter(side, port);
    return { x: corner.x + center.x, y: corner.y + center.y };
  }

  private keepNodes(pipeline: Pipeline, shown: ReadonlySet<string>): void {
    for (const [name, node] of this.nodes) {
      if (shown.has(name) && shapeOf(pipeline, name) === node.shape) continue;
      node.element.remove();
      this.nodes.delete(name);
    }
  }

  /** Frames stay on the page while they are open, so that they keep the focus. */
  private updateFrames(pipeline: Pipeline, names: readonly string[], selection: Selection): void {
    for (const [name, { element }] of this.frames) {
      if (names.includes(name)) continue;
      element.remove();
      this.frames.delete(name);
    }
    const known = names.map((name) => [name, this.frames.get(name) ?? new FrameView(name)] as const);
    this.frames.clear();
    let last: Element | undefined;
    for (const [name, frame] of known) {
      this.frames.set(name, frame);
      frame.update(titleOf(pipeline, name), selection.names.has(name));
      // Moving an element would take its focus.
      const next: Element | null = last ? last.nextElementSibling : this.element.firstElementChild;
      if (next !== frame.element) this.element.insertBefore(frame.element, next);
      last = frame.element;
    }
  }

  /** Put everything on the page where it belongs. */
  private arrange({ connection }: Selection): void {
    const { pipeline } = this.app;
    for (const [name, node] of this.nodes) node.place(this.boxOf(name));
    for (const [name, { element }] of this.frames) {
      const { x, y, width, height } = this.boxOf(name);
      element.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
    }
    const outside = pipeline.connections.filter(
      ({ from, to }) => shownAs(pipeline, from.module) !== shownAs(pipeline, to.module),
    );
    this.lines.draw(
      outside.map(({ from, to }) => ({
        from: this.portAt(from, 'output'),
        to: this.portAt(to, 'input'),
        end: to,
        isSettings: !!pipeline.typeOf(from.module).isSettings,
        isSelected: to.module === connection?.module && to.port === connection.port,
      })),
    );
  }

  private findPlaces(pipeline: Pipeline): Map<string, Position> {
    const isPlaced = pipeline.modules.every(({ position }) => position);
    const automatic = isPlaced ? undefined : this.automaticPlaces(pipeline);
    return new Map(pipeline.modules.map(({ name, position }) => [name, position ?? automatic!.get(name)!]));
  }

  /** The frame of a group, if it is open or if it were. */
  private frameOf(pipeline: Pipeline, group: string): Box {
    const boxes = pipeline.findGroup(group)!.members.map((name) => this.boxOf(name));
    const x = Math.min(...boxes.map((box) => box.x)) - FRAME.side;
    const y = Math.min(...boxes.map((box) => box.y)) - FRAME.top;
    const right = Math.max(...boxes.map((box) => box.x + box.width)) + FRAME.side;
    const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + FRAME.side;
    return { x, y, width: right - x, height: bottom - y };
  }

  private hiddenSize(module: string) {
    return this.app.elementOf(module) ? HIDDEN_VIEW : HIDDEN_SIZE;
  }
}

/** The module, or the outermost closed group that it is in. */
export function shownAs(pipeline: Pipeline, module: string): string {
  let shown = module;
  for (let group = pipeline.groupOf(module); group !== undefined; group = pipeline.groupOf(group))
    if (!pipeline.findGroup(group)!.isOpen) shown = group;
  return shown;
}

/** Names of the boxes, and of the open groups that are visible. */
function shownNames(pipeline: Pipeline): { nodes: string[]; frames: string[] } {
  const frames: string[] = [];
  const visit = (name: string): string[] => {
    const group = pipeline.findGroup(name);
    if (!group?.isOpen) return [name];
    frames.push(name);
    return group.members.flatMap(visit);
  };
  const outermost = [...pipeline.modules, ...pipeline.groups].filter(
    ({ name }) => pipeline.groupOf(name) === undefined,
  );
  const nodes = outermost.flatMap(({ name }) => visit(name));
  return { nodes, frames };
}

/** Data flows down, and people read to the right, so the other directions count as farther. */
const distanceOf = (dx: number, dy: number) => Math.hypot(dx < 0 ? 2 * dx : dx, dy < 0 ? 2 * dy : dy);
