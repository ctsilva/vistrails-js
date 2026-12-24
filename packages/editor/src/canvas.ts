/**
 * @module Canvas
 * The pipeline as a drawing that can be changed: modules are moved, and ports are connected by dragging.
 *
 * Dragging the background moves the drawing, and Ctrl with the wheel zooms. Dragging a connected input takes its
 * connection off. With Shift, a click adds to the selection, and dragging selects an area. Modules without a position
 * are laid out automatically.
 */
import type { App } from '@vistrails/app';
import type { Pipeline, Port, Position } from '@vistrails/dataflow';
import { canConnect, freeInput } from './connections.ts';
import { create, followPointer } from './elements.ts';
import { Scene, shownAs } from './scene.ts';
import { NOTHING, selectionOf, toggled, validSelection, type Selection } from './selection.ts';
import { Viewport, type Box } from './viewport.ts';

/** How far an arrow key moves a module, in pixels. */
const KEY_STEP = 10;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface CanvasActions {
  edit(pipeline: Pipeline): void;
  selected(): void;
  /** Tell the user why something did not work. */
  tell(message: string): void;
  /** Open or close a group. */
  toggle(group: string): void;
  group(names: readonly string[]): void;
  ungroup(names: readonly string[]): void;
  remove(names: readonly string[]): void;
}

export class Canvas {
  readonly element = create('div', { className: 'vt-canvas' });
  readonly viewport: Viewport;
  readonly scene: Scene;
  selection = NOTHING;
  private readonly app: App;
  private readonly actions: CanvasActions;
  /** The user moves a module or a connection, so nothing else should move them. */
  private isBusy = false;
  /** What a click selects depends on the keys, unlike the focus that follows it. */
  private isPressed = false;

  constructor(app: App, actions: CanvasActions) {
    this.app = app;
    this.actions = actions;
    this.scene = new Scene(app);
    this.element.append(this.scene.element);
    this.viewport = new Viewport(this.element, this.scene.element);
    this.element.addEventListener('pointerdown', (event) => this.handlePointer(event));
    this.element.addEventListener('click', ({ target }) => {
      const name = nameAt((target as Element).closest('.vt-toggle'));
      if (name) this.actions.toggle(name);
    });
    this.element.addEventListener('dblclick', ({ target }) => {
      const name = nameAt((target as Element).closest('.vt-group > .vt-box, .vt-title'));
      if (name && !(target as Element).closest('.vt-toggle')) this.actions.toggle(name);
    });
    this.element.addEventListener('keydown', (event) => this.handleKey(event));
    this.element.addEventListener('focusin', ({ target }) => {
      const name = nameAt(target as Element);
      if (name && !this.isPressed && !this.selection.names.has(name)) this.select(selectionOf(name));
    });
    for (const type of ['pointerup', 'pointercancel'])
      document.addEventListener(type, () => (this.isPressed = false), { capture: true });
  }

  select(selection: Selection): void {
    this.selection = selection;
    this.update();
    this.actions.selected();
  }

  /** Show the current pipeline. */
  update(): void {
    this.selection = validSelection(this.app.pipeline, this.selection);
    this.scene.update(this.selection, this.isBusy);
  }

  /** Lay out all modules again. */
  arrange(): void {
    this.actions.edit(this.app.pipeline.place(this.scene.automaticPlaces(this.app.pipeline)));
  }

  /** Show a module, by moving everything if it is outside. */
  show(name: string): void {
    this.viewport.reveal(this.scene.boxOf(name));
  }

  /** Show everything. */
  fit(): void {
    this.viewport.fit(this.scene.boxes);
  }

  private handlePointer(event: PointerEvent): void {
    const under = elementUnder(event);
    // Lines are easy to hit, but the port where one ends matters more, and so does the title of a group.
    const target = under?.closest('.vt-port, .vt-title') ?? (event.target as Element);
    // These buttons work with a click.
    if (target.closest('.vt-toggle')) return;
    this.isPressed = true;
    const name = nameAt(target);
    const port = target.closest<HTMLElement>('.vt-port');
    const line = this.scene.lines.endAt(target);
    if (event.button === 1 || (event.button === 0 && !name && !line)) {
      event.preventDefault();
      if (event.shiftKey) return this.selectArea(event);
      this.select(NOTHING);
      return this.viewport.pan(event);
    }
    if (event.button !== 0) return;
    if (line) {
      this.element.focus();
      return this.select({ ...NOTHING, connection: line });
    }
    if (port) {
      event.preventDefault();
      const { of, port: input, side } = port.dataset;
      return this.dragConnection(event, { module: of!, port: input! }, side!);
    }
    if (event.shiftKey) return this.select(toggled(this.app.pipeline, this.selection, name!));
    if (!this.selection.names.has(name!)) this.select(selectionOf(name!));
    // The view below the box can have scroll bars and buttons of its own.
    if (target.closest('.vt-box, .vt-title')) this.dragSelection(event, name!);
  }

  /** Move everything that is selected.
   * @param name - Where the pointer is. */
  private dragSelection(event: PointerEvent, name: string): void {
    const start = this.viewport.toSheet(event);
    const corners = this.scene.shifted(this.selection.names, 0, 0);
    let places = corners;
    this.isBusy = true;
    followPointer(this.element, event, {
      move: (now) => {
        const { x, y } = this.viewport.toSheet(now);
        places = new Map(
          [...corners].map(([module, corner]) => [
            module,
            { x: Math.round(corner.x + x - start.x), y: Math.round(corner.y + y - start.y) },
          ]),
        );
        this.scene.move(places, this.selection);
      },
      end: (_, isDone) => {
        this.isBusy = false;
        const isThere = [...places.keys()].every((module) => this.app.pipeline.find(module));
        if (isDone && places !== corners && isThere) this.move(places);
        else if (isDone && places === corners) this.select(selectionOf(name));
        else this.update();
      },
    });
  }

  private move(places: ReadonlyMap<string, Position>): void {
    this.actions.edit(this.app.pipeline.place(new Map([...this.scene.positions, ...places])));
  }

  /** Add everything in a rectangle to the selection. */
  private selectArea(event: PointerEvent): void {
    const start = this.viewport.toSheet(event);
    const element = create('div', { className: 'vt-area' });
    this.scene.element.append(element);
    let area: Box | undefined;
    followPointer(this.element, event, {
      move: (now) => {
        const { x, y } = this.viewport.toSheet(now);
        const [width, height] = [Math.abs(x - start.x), Math.abs(y - start.y)];
        area = { x: Math.min(x, start.x), y: Math.min(y, start.y), width, height };
        element.style.cssText = `left:${area.x}px;top:${area.y}px;width:${width}px;height:${height}px`;
      },
      end: (_, isDone) => {
        element.remove();
        if (!isDone || !area) return;
        this.element.focus();
        const { pipeline } = this.app;
        const added = this.scene.namesIn(area).filter((name) => !this.selection.names.has(name));
        this.select(added.reduce((selection, name) => toggled(pipeline, selection, name), this.selection));
      },
    });
  }

  /** Draw a connection from an output. From a connected input, move the end of its connection. */
  private dragConnection(event: PointerEvent, port: Port, side: string): void {
    const { pipeline } = this.app;
    const old = side === 'input' ? port : undefined;
    const from = old ? pipeline.sourceOf(old.module, old.port) : port;
    if (!from) return this.actions.tell('Start at an output, which is at the bottom right of a module');
    this.isBusy = true;
    const { nodes, lines } = this.scene;
    for (const node of nodes.values()) node.markPorts((input) => canConnect(pipeline, from, input));
    const start = this.scene.portAt(from, 'output');
    followPointer(this.element, event, {
      move: (now) => lines.drawLoose(start, this.viewport.toSheet(now), old),
      end: (last, isDone) => {
        this.isBusy = false;
        for (const node of nodes.values()) node.markPorts();
        lines.drawLoose();
        if (isDone) this.drop(from, this.targetAt(last, from), old);
        this.update();
      },
    });
  }

  /** The input under the pointer. On another part of a module or group, it is one that fits. */
  private targetAt(event: PointerEvent, from: Port): Port | { module: string } | undefined {
    const target = elementUnder(event);
    const name = nameAt(target);
    if (!name || !this.element.contains(target!)) return undefined;
    const { side, port, of } = target!.closest<HTMLElement>('.vt-port')?.dataset ?? {};
    if (side === 'input') return { module: of!, port: port! };
    const { pipeline } = this.app;
    const isGroup = !!pipeline.findGroup(name);
    // What is in an open group has boxes of its own.
    if (isGroup && !this.scene.nodes.has(name)) return undefined;
    const fitting = pipeline.modulesIn(name).flatMap((module) => {
      const input = freeInput(pipeline, from, module);
      return input ? [{ module, port: input }] : [];
    });
    const free = fitting.find((input) => !pipeline.sourceOf(input.module, input.port));
    // In a closed group, nobody would see that a connection is replaced.
    return free ?? (isGroup ? undefined : fitting[0]) ?? { module: name };
  }

  private drop(from: Port, to: Port | { module: string } | undefined, old: Port | undefined): void {
    const { pipeline } = this.app;
    if (to && [from.module, shownAs(pipeline, from.module)].includes(to.module)) return;
    if (to && !('port' in to && canConnect(pipeline, from, to)))
      return this.actions.tell('These do not fit: the data is of another type, or it would go in a circle');
    if (to && 'port' in to && old?.module === to.module && old.port === to.port) return;
    let changed = old ? pipeline.disconnect(`${old.module}.${old.port}`) : pipeline;
    if (to && 'port' in to) changed = changed.connect(`${from.module}.${from.port}`, `${to.module}.${to.port}`);
    if (changed !== pipeline) this.actions.edit(changed);
  }

  private handleKey(event: KeyboardEvent): void {
    const { connection } = this.selection;
    const names = [...this.selection.names];
    const target = event.target as Element;
    if (target !== this.element && !target.matches('.vt-node, .vt-frame')) return;
    if (event.ctrlKey || event.metaKey) {
      if (!this.handleCommand(event.key.toLowerCase(), event.shiftKey, names)) return;
      return event.preventDefault();
    }
    const arrow = ARROWS[event.key];
    const { pipeline } = this.app;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (names.length) this.actions.remove(names);
      if (connection) this.actions.edit(pipeline.disconnect(`${connection.module}.${connection.port}`));
    } else if (event.key === 'Enter' && names.length === 1 && pipeline.findGroup(names[0])) {
      this.actions.toggle(names[0]);
    } else if (event.key === 'Escape') {
      this.select(NOTHING);
    } else if (arrow && names.length) {
      this.move(this.scene.shifted(names, KEY_STEP * arrow[0], KEY_STEP * arrow[1]));
    } else return;
    event.preventDefault();
  }

  /** @returns Whether there is such a command. */
  private handleCommand(key: string, isShifted: boolean, names: string[]): boolean {
    const { pipeline } = this.app;
    if (key === 'a')
      this.select(
        selectionOf(
          ...[...pipeline.modules, ...pipeline.groups]
            .map(({ name }) => name)
            .filter((name) => pipeline.groupOf(name) === undefined),
        ),
      );
    else if (key === 'g' && isShifted) this.actions.ungroup(names);
    else if (key === 'g') this.actions.group(names);
    else return false;
    return true;
  }
}

/** The module or group that an element belongs to. */
function nameAt(element: Element | null | undefined): string | undefined {
  const { module, group } = element?.closest<HTMLElement>('.vt-node, .vt-frame')?.dataset ?? {};
  return module ?? group;
}

/** What is under the pointer, below the connections. */
function elementUnder({ clientX, clientY }: PointerEvent): Element | undefined {
  return document.elementsFromPoint(clientX, clientY).find((element) => !element.closest('.vt-lines'));
}
