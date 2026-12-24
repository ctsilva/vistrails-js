/**
 * @module Canvas
 * The pipeline as a drawing that can be changed: modules are moved, and ports are connected by dragging.
 *
 * Dragging the background moves the drawing, and Ctrl with the wheel zooms. Dragging a connected input takes its
 * connection off. Modules without a position are laid out automatically.
 */
import type { App } from '@vistrails/app';
import { statusOf, type Pipeline, type Port, type Position } from '@vistrails/dataflow';
import { layoutPipeline } from '@vistrails/provenance-view';
import { canConnect, freeInput } from './connections.ts';
import { create, followPointer } from './elements.ts';
import { Lines } from './lines.ts';
import { NodeView, shapeOf } from './node-view.ts';
import { Viewport } from './viewport.ts';

/** How far an arrow key moves a module, in pixels. */
const KEY_STEP = 10;
/** Space for a new module. Views are the largest. */
const NEW_WIDTH = 270;
const NEW_HEIGHT = 250;
const GAP = 16;
/** Where to look for free space, in pixels and steps to each side. */
const SEARCH_STEP = 30;
const SEARCH_STEPS = 40;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** A module, or the input where a connection ends. */
export interface Selection {
  module?: string;
  connection?: Port;
}

export interface CanvasActions {
  edit(pipeline: Pipeline): void;
  selected(): void;
  /** Tell the user why something did not work. */
  tell(message: string): void;
}

export class Canvas {
  readonly element = create('div', { className: 'vt-canvas' });
  readonly viewport: Viewport;
  selection: Selection = {};
  private readonly app: App;
  private readonly actions: CanvasActions;
  private readonly nodes = new Map<string, NodeView>();
  private readonly sheet = create('div', { className: 'vt-sheet' });
  private readonly lines = new Lines();
  private places = new Map<string, Position>();
  /** The user moves a module or a connection, so nothing else should move them. */
  private isBusy = false;

  constructor(app: App, actions: CanvasActions) {
    this.app = app;
    this.actions = actions;
    this.sheet.append(this.lines.element);
    this.element.append(this.sheet);
    this.viewport = new Viewport(this.element, this.sheet);
    this.element.addEventListener('pointerdown', (event) => this.handlePointer(event));
    this.element.addEventListener('keydown', (event) => this.handleKey(event));
    this.element.addEventListener('focusin', ({ target }) => {
      const node = (target as Element).closest<HTMLElement>('.vt-node');
      if (node && node.dataset.module !== this.selection.module) this.select({ module: node.dataset.module });
    });
  }

  /** Where everything is, also what was laid out automatically. */
  get positions(): ReadonlyMap<string, Position> {
    return this.places;
  }

  select(selection: Selection): void {
    this.selection = selection;
    this.update();
    this.actions.selected();
  }

  /** Show the current pipeline. */
  update(): void {
    const { pipeline, engine } = this.app;
    const { module, connection } = this.selection;
    if (module && !pipeline.find(module)) this.selection = {};
    if (connection && (!pipeline.find(connection.module) || !pipeline.sourceOf(connection.module, connection.port)))
      this.selection = {};
    for (const [name, node] of this.nodes) {
      if (pipeline.find(name) && shapeOf(pipeline, name) === node.shape) continue;
      node.element.remove();
      this.nodes.delete(name);
    }
    const statuses = statusOf(pipeline, engine.steps);
    for (const { name } of pipeline.modules) {
      let node = this.nodes.get(name);
      if (!node) {
        node = new NodeView(name, this.app);
        this.nodes.set(name, node);
        this.sheet.append(node.element);
      }
      node.update(pipeline, statuses.get(name)!, this.app.failureOf(name), name === this.selection.module);
    }
    if (this.isBusy) return;
    this.places = this.findPlaces(pipeline);
    for (const [name, place] of this.places) this.nodes.get(name)!.place(place);
    this.drawLines();
  }

  /** Lay out all modules again. */
  arrange(): void {
    this.actions.edit(this.app.pipeline.place(this.automaticPlaces(this.app.pipeline)));
  }

  /** Show a module, by moving everything if it is outside. */
  show(name: string): void {
    this.viewport.reveal({ ...this.places.get(name)!, ...this.nodes.get(name)!.size });
  }

  /** Show everything. */
  fit(): void {
    const boxes = [...this.places].map(([name, place]) => ({ ...place, ...this.nodes.get(name)!.size }));
    this.viewport.fit(boxes);
  }

  /** A place for a new module near the middle, where it covers nothing if possible. */
  freePlace(): Position {
    const { x, y } = this.viewport.center;
    const taken = [...this.places].map(([name, place]) => ({ ...place, ...this.nodes.get(name)!.size }));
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

  private automaticPlaces(pipeline: Pipeline): Map<string, Position> {
    return layoutPipeline(pipeline, new Map([...this.nodes].map(([name, { size }]) => [name, size]))).corners;
  }

  private findPlaces(pipeline: Pipeline): Map<string, Position> {
    const isPlaced = pipeline.modules.every(({ position }) => position);
    const automatic = isPlaced ? undefined : this.automaticPlaces(pipeline);
    return new Map(pipeline.modules.map(({ name, position }) => [name, position ?? automatic!.get(name)!]));
  }

  private portAt({ module, port }: Port, side: 'input' | 'output'): Position {
    const corner = this.places.get(module)!;
    const center = this.nodes.get(module)!.portCenter(side, port);
    return { x: corner.x + center.x, y: corner.y + center.y };
  }

  private drawLines(): void {
    const { pipeline } = this.app;
    this.lines.draw(
      pipeline.connections.map(({ from, to }) => ({
        from: this.portAt(from, 'output'),
        to: this.portAt(to, 'input'),
        end: to,
        isSettings: !!pipeline.typeOf(from.module).isSettings,
        isSelected: to.module === this.selection.connection?.module && to.port === this.selection.connection.port,
      })),
    );
  }

  private handlePointer(event: PointerEvent): void {
    const under = elementUnder(event);
    // Lines are easy to hit, but the port where one ends matters more.
    const target = under?.closest('.vt-port') ?? (event.target as Element);
    const module = target.closest<HTMLElement>('.vt-node')?.dataset.module;
    const port = target.closest<HTMLElement>('.vt-port');
    const line = this.lines.endAt(target);
    if (event.button === 1 || (event.button === 0 && !module && !line)) {
      event.preventDefault();
      this.select({});
      return this.viewport.pan(event);
    }
    if (event.button !== 0) return;
    if (line) {
      this.element.focus();
      return this.select({ connection: line });
    }
    if (port) {
      event.preventDefault();
      return this.dragConnection(event, { module: module!, port: port.dataset.port! }, port.dataset.side!);
    }
    if (this.selection.module !== module) this.select({ module });
    // The view below the box can have scroll bars and buttons of its own.
    if (target.closest('.vt-box')) this.dragModule(event, module!);
  }

  private dragModule(event: PointerEvent, module: string): void {
    const start = this.viewport.toSheet(event);
    const corner = this.places.get(module)!;
    let place = corner;
    this.isBusy = true;
    followPointer(this.element, event, {
      move: (now) => {
        const { x, y } = this.viewport.toSheet(now);
        place = { x: Math.round(corner.x + x - start.x), y: Math.round(corner.y + y - start.y) };
        this.places.set(module, place);
        this.nodes.get(module)!.place(place);
        this.drawLines();
      },
      end: (_, isDone) => {
        this.isBusy = false;
        if (isDone && place !== corner && this.app.pipeline.find(module)) this.move(module, place);
        else this.update();
      },
    });
  }

  private move(module: string, place: Position): void {
    this.actions.edit(this.app.pipeline.place(new Map(this.places).set(module, place)));
  }

  /** Draw a connection from an output. From a connected input, move the end of its connection. */
  private dragConnection(event: PointerEvent, port: Port, side: string): void {
    const { pipeline } = this.app;
    const old = side === 'input' ? port : undefined;
    const from = old ? pipeline.sourceOf(old.module, old.port) : port;
    if (!from) return this.actions.tell('Start at an output, which is at the bottom right of a module');
    this.isBusy = true;
    for (const [module, node] of this.nodes)
      node.markPorts((input) => canConnect(pipeline, from, { module, port: input }));
    const start = this.portAt(from, 'output');
    followPointer(this.element, event, {
      move: (now) => this.lines.drawLoose(start, this.viewport.toSheet(now), old),
      end: (last, isDone) => {
        this.isBusy = false;
        for (const node of this.nodes.values()) node.markPorts();
        this.lines.drawLoose();
        if (isDone) this.drop(from, this.targetAt(last, from), old);
        this.update();
      },
    });
  }

  /** The input under the pointer. On another part of a module, it is one that fits. */
  private targetAt(event: PointerEvent, from: Port): Port | { module: string } | undefined {
    const target = elementUnder(event);
    const module = target?.closest<HTMLElement>('.vt-node')?.dataset.module;
    if (!module || !this.element.contains(target)) return undefined;
    const { side, port } = target!.closest<HTMLElement>('.vt-port')?.dataset ?? {};
    const input = side === 'input' ? port : freeInput(this.app.pipeline, from, module);
    return input ? { module, port: input } : { module };
  }

  private drop(from: Port, to: Port | { module: string } | undefined, old: Port | undefined): void {
    const { pipeline } = this.app;
    if (to?.module === from.module) return;
    if (to && !('port' in to && canConnect(pipeline, from, to)))
      return this.actions.tell('These do not fit: the data is of another type, or it would go in a circle');
    if (to && 'port' in to && old?.module === to.module && old.port === to.port) return;
    let changed = old ? pipeline.disconnect(`${old.module}.${old.port}`) : pipeline;
    if (to && 'port' in to) changed = changed.connect(`${from.module}.${from.port}`, `${to.module}.${to.port}`);
    if (changed !== pipeline) this.actions.edit(changed);
  }

  private handleKey(event: KeyboardEvent): void {
    const { module, connection } = this.selection;
    const { pipeline } = this.app;
    const target = event.target as Element;
    if (event.ctrlKey || event.metaKey || (target !== this.element && !target.matches('.vt-node'))) return;
    const arrow = ARROWS[event.key];
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (module) this.actions.edit(pipeline.remove(module));
      if (connection) this.actions.edit(pipeline.disconnect(`${connection.module}.${connection.port}`));
    } else if (arrow && module) {
      const { x, y } = this.places.get(module)!;
      this.move(module, { x: x + KEY_STEP * arrow[0], y: y + KEY_STEP * arrow[1] });
    } else return;
    event.preventDefault();
  }
}

/** Data flows down, and people read to the right, so the other directions count as farther. */
const distanceOf = (dx: number, dy: number) => Math.hypot(dx < 0 ? 2 * dx : dx, dy < 0 ? 2 * dy : dy);

/** What is under the pointer, below the connections. */
function elementUnder({ clientX, clientY }: PointerEvent): Element | undefined {
  return document.elementsFromPoint(clientX, clientY).find((element) => !element.closest('.vt-lines'));
}
