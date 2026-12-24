/**
 * @module PipelineGraph
 * Draws a pipeline from top to bottom, as VisTrails does.
 *
 * Each box is a module. The small squares are its ports: inputs at the top left, outputs at the bottom right. Lines go
 * from port to port. An optional input is only there if it is connected. A box shows the main settings of its module, or
 * that the module still has to run. Lines from settings that views share are dashed.
 *
 * A group is a box with a shadow. The small button at its corner opens it in place, and then it is a frame around its
 * modules, with its ports on the edge.
 */
import type { Pipeline, Port, Status } from '@vistrails/dataflow';
import { create } from './elements.ts';
import { layoutPipeline, type PipelineLayout, type Point, type Size } from './pipeline-layout.ts';
import { edgeKey, levelOf, portKey } from './pipeline-level.ts';
import { zoomOf } from './zoom.ts';
import { groupStatus, groupText, statusText, titleOf } from './words.ts';

/** Sizes in pixels. The style sheet has the same port size, and limits the width of a box. */
const MODULE_HEIGHT = 60;
/** Ports are placed inside the outline. */
const OUTLINE = 2;
const PORT_SIZE = 8;
const PORT_STEP = 11;
/** From the outline of a box to its ports. */
const PORT_MARGIN = 5;
/** From the side of a box to the middle of a port at offset 0. */
const PORT_CENTER = OUTLINE + PORT_SIZE / 2;
/** For views that are not on the page, where text has no size. */
const FALLBACK_WIDTH = 120;
/** A module with more ports gets them closer together. */
const MAX_PORTS_WIDTH = 210;
/** How far curves go straight on, as a part of their height. */
const BEND = 0.4;
/** With more lines than this, they are faint, because they would merge into a black area. */
const CROWDED = 100;
/** Space to keep around a module that is scrolled into view. */
const SCROLL_MARGIN = 14;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export interface PipelineGraphActions {
  /** Name of a module. */
  title(module: string): string;
  /** A few words, such as the main settings. */
  detail(module: string): string;
  /** The user clicked a module or a group. */
  select(name: string): void;
  isOpen(group: string): boolean;
  /** Open or close a group. */
  toggle(group: string): void;
}

/** The box of a module or a closed group. The ports of a group are named by `portKey`. */
interface Box {
  button: HTMLButtonElement;
  width: number;
  inputs: string[];
  outputs: string[];
}

/** What a box shows. */
interface Content {
  status: Status;
  isSelected: boolean;
  title: string;
  detail: string;
  inputs: string[];
  /** Inputs that still need a connection. */
  free: ReadonlySet<string>;
  outputs: string[];
  nameOf(port: string): string;
}

export class PipelineGraph {
  private readonly container: HTMLElement;
  private readonly actions: PipelineGraphActions;
  /** What was drawn last. */
  private sheet: HTMLElement | undefined;

  constructor(container: HTMLElement, actions: PipelineGraphActions) {
    this.container = container;
    this.actions = actions;
  }

  /** @param selected - The module or group that is highlighted. */
  draw(pipeline: Pipeline, statuses: ReadonlyMap<string, Status>, selected?: string): void {
    const { scrollTop, scrollLeft } = this.container;
    const wasShown = this.container.firstElementChild === this.sheet;
    const boxes = new Map<string, Box>();
    const groups: string[] = [];
    const visit = (group?: string) => {
      for (const { name, kind } of levelOf(pipeline, group)) {
        if (kind === 'group') groups.push(name);
        if (kind === 'group' && this.actions.isOpen(name)) visit(name);
        else if (kind === 'group') boxes.set(name, this.createGroup(pipeline, name, statuses, name === selected));
        else if (kind === 'module') {
          boxes.set(name, this.createModule(pipeline, name, statuses.get(name) ?? 'incomplete', name === selected));
          // A composite opens like a group.
          if (pipeline.typeOf(name).inside) groups.push(name);
        }
      }
    };
    visit();
    const sheet = create('div', { className: 'pv-modules' }, ...[...boxes.values()].map(({ button }) => button));
    this.container.replaceChildren(sheet);
    this.sheet = sheet;
    // Boxes are as wide as their text, so they have to be on the page first.
    for (const box of boxes.values()) box.width = box.button.offsetWidth || FALLBACK_WIDTH;

    const sizes = new Map([...boxes].map(([name, { width }]) => [name, { width, height: MODULE_HEIGHT }]));
    const layout = layoutPipeline(pipeline, sizes, this.actions.isOpen);
    sheet.style.width = layout.width + 'px';
    sheet.style.height = layout.height + 'px';
    for (const [name, { button }] of boxes) moveTo(button, layout.corners.get(name)!);
    const frames = [...layout.frames].map(([name, size]) =>
      this.createFrame(pipeline, name, layout.corners.get(name)!, size, name === selected),
    );
    // Outer frames come first, so that inner ones are on top.
    sheet.prepend(...frames);
    sheet.append(drawConnections(layout, boxes), ...createEdges(pipeline, layout));
    for (const name of groups) sheet.append(this.createToggle(pipeline, name, layout, boxes.get(name)?.width));

    this.container.scrollTop = scrollTop;
    // Start in the middle, because the ends of a wide diagram can be empty.
    this.container.scrollLeft = wasShown
      ? scrollLeft
      : (zoomOf(this.container) * layout.width - this.container.clientWidth) / 2;
    const next = pipeline.modules.find(({ name }) => boxes.has(name) && statuses.get(name) !== 'done')?.name;
    const shown = selected ?? next;
    const corner = layout.corners.get(shown ?? '');
    const width = boxes.get(shown ?? '')?.width;
    if (corner && width) this.reveal(corner, width);
  }

  /** Scroll as little as possible to show a module. Only this container scrolls, not the page. */
  private reveal({ x, y }: Point, width: number): void {
    const { container } = this;
    const zoom = zoomOf(container);
    const scroll = (position: number, start: number, end: number, visible: number) =>
      Math.min(zoom * start - SCROLL_MARGIN, Math.max(zoom * end + SCROLL_MARGIN - visible, position));
    container.scrollTop = scroll(container.scrollTop, y, y + MODULE_HEIGHT, container.clientHeight);
    container.scrollLeft = scroll(container.scrollLeft, x, x + width, container.clientWidth);
  }

  private createGroup(
    pipeline: Pipeline,
    name: string,
    statuses: ReadonlyMap<string, Status>,
    isSelected: boolean,
  ): Box {
    const status = groupStatus(pipeline, statuses, name);
    const { inputs, outputs } = pipeline.portsOf(name);
    const isFree = (port: Port) => !pipeline.sourceOf(port.module, port.port);
    const box = this.createBox(name, {
      status,
      isSelected,
      title: titleOf(pipeline, name),
      detail: statusText(pipeline, name, status) || groupText(pipeline, name),
      inputs: inputs.map(portKey),
      free: new Set(inputs.filter(isFree).map(portKey)),
      outputs: outputs.map(portKey),
      nameOf: portText,
    });
    box.button.classList.add('pv-group');
    return box;
  }

  private createModule(pipeline: Pipeline, name: string, status: Status, isSelected: boolean): Box {
    const type = pipeline.typeOf(name);
    const sources = pipeline.sourcesOf(name);
    const inputs = Object.keys(type.inputs).filter((port) => sources[port] || !type.inputs[port].isOptional);
    const box = this.createBox(name, {
      status,
      isSelected,
      title: this.actions.title(name),
      detail:
        statusText(pipeline, name, status) ||
        this.actions.detail(name) ||
        (type.inside ? groupText(pipeline, name) : ''),
      inputs,
      free: new Set(inputs.filter((port) => !sources[port])),
      outputs: Object.keys(type.outputs),
      nameOf: (port) => port,
    });
    if (type.inside) box.button.classList.add('pv-composite');
    return box;
  }

  private createFrame(pipeline: Pipeline, name: string, corner: Point, { width, height }: Size, isSelected: boolean) {
    const title = create(
      'button',
      { type: 'button', onclick: () => this.actions.select(name) },
      titleOf(pipeline, name),
    );
    const frame = create('div', { className: 'pv-frame' }, title);
    frame.setAttribute('aria-current', String(isSelected));
    frame.style.cssText = `width:${width}px;height:${height}px`;
    moveTo(frame, corner);
    return frame;
  }

  /** The button that opens or closes a group. */
  private createToggle(pipeline: Pipeline, name: string, { corners, frames }: PipelineLayout, width = 0): HTMLElement {
    const frame = frames.get(name);
    const label = `${frame ? 'Close' : 'Open'} ${titleOf(pipeline, name)}`;
    const onclick = () => this.actions.toggle(name);
    const button = create('button', { type: 'button', className: 'pv-more', title: label, onclick }, frame ? '−' : '+');
    button.ariaLabel = label;
    button.ariaExpanded = String(!!frame);
    const { x, y } = corners.get(name)!;
    moveTo(button, { x: x + (frame?.width ?? width), y });
    return button;
  }

  private createBox(name: string, { status, isSelected, title, detail, inputs, free, outputs, nameOf }: Content): Box {
    const button = create(
      'button',
      { type: 'button', className: 'pv-box pv-' + status, title: detail, onclick: () => this.actions.select(name) },
      create('b', {}, title),
      create('small', {}, detail),
      ...inputs.map((port, i) => {
        const state = free.has(port) ? 'pv-port' : 'pv-port pv-connected';
        const square = create('span', { className: state, title: `Input: ${nameOf(port)}` });
        square.style.cssText = `top:${PORT_MARGIN}px;left:${portOffset(i, inputs.length)}px`;
        return square;
      }),
      ...outputs.map((port, i) => {
        const square = create('span', { className: 'pv-port pv-connected', title: `Output: ${nameOf(port)}` });
        square.style.cssText = `bottom:${PORT_MARGIN}px;right:${portOffset(outputs.length - 1 - i, outputs.length)}px`;
        return square;
      }),
    );
    button.style.height = MODULE_HEIGHT + 'px';
    button.style.minWidth = portsWidth(Math.max(inputs.length, outputs.length)) + 'px';
    button.setAttribute('aria-current', String(isSelected));
    return { button, width: 0, inputs, outputs };
  }
}

const portsWidth = (count: number) => Math.min(MAX_PORTS_WIDTH, 2 * (PORT_MARGIN + OUTLINE) + count * PORT_STEP);

/** From the side of a box to a port. */
function portOffset(i: number, count: number): number {
  const space = MAX_PORTS_WIDTH - 2 * (PORT_MARGIN + OUTLINE) - PORT_SIZE;
  return PORT_MARGIN + i * Math.min(PORT_STEP, space / Math.max(1, count - 1));
}

function moveTo({ style }: HTMLElement, { x, y }: Point): void {
  style.left = x + 'px';
  style.top = y + 'px';
}

/** Reads what `portKey` wrote. */
const portText = (key: string) => (JSON.parse(key) as string[]).join('.');

/** The ports of the open groups. */
function createEdges(pipeline: Pipeline, { corners, frames }: PipelineLayout): HTMLElement[] {
  return [...frames.keys()].flatMap((group) => {
    const { inputs, outputs } = pipeline.portsOf(group);
    const createEdge = (side: 'input' | 'output', port: Port, isConnected: boolean) => {
      const state = isConnected ? 'pv-port pv-connected' : 'pv-port';
      const square = create('span', { className: state, title: portText(portKey(port)) });
      const { x, y } = corners.get(edgeKey(group, side, portKey(port)))!;
      moveTo(square, { x: x - PORT_SIZE / 2, y: y - PORT_SIZE / 2 });
      return square;
    };
    return [
      ...inputs.map((port) => createEdge('input', port, !!pipeline.sourceOf(port.module, port.port))),
      ...outputs.map((port) => createEdge('output', port, true)),
    ];
  });
}

/** The middle of a port. */
function portAt(layout: PipelineLayout, boxes: ReadonlyMap<string, Box>, side: 'input' | 'output', at: Port): Point {
  const box = boxes.get(at.module);
  // Ports at the edge of an open group are placed by the layout.
  if (!box) return layout.corners.get(layout.frames.has(at.module) ? edgeKey(at.module, side, at.port) : at.module)!;
  const { x, y } = layout.corners.get(at.module)!;
  const { width, inputs, outputs } = box;
  if (side === 'input')
    return {
      x: x + portOffset(inputs.indexOf(at.port), inputs.length) + PORT_CENTER,
      y: y + PORT_MARGIN + PORT_CENTER,
    };
  const place = portOffset(outputs.length - 1 - outputs.indexOf(at.port), outputs.length) + PORT_CENTER;
  return { x: x + width - place, y: y + MODULE_HEIGHT - PORT_MARGIN - PORT_CENTER };
}

/** Draw all connections. Those of one output share the part that they have in common. */
function drawConnections(layout: PipelineLayout, boxes: ReadonlyMap<string, Box>): SVGSVGElement {
  const parts = { data: new Set<string>(), settings: new Set<string>() };
  for (const { from, to, isSettings, rowEnd, lanes } of layout.lines) {
    const found = isSettings ? parts.settings : parts.data;
    let start = portAt(layout, boxes, 'output', from);
    // Go straight past a higher neighbor.
    if (rowEnd > layout.corners.get(from.module)!.y + MODULE_HEIGHT && rowEnd > start.y) {
      found.add(`M${start.x} ${start.y}V${rowEnd}`);
      start = { x: start.x, y: rowEnd };
    }
    for (const { x, top, bottom } of lanes) {
      found.add(curve(start, { x, y: top }) + `V${bottom}`);
      start = { x, y: bottom };
    }
    found.add(curve(start, portAt(layout, boxes, 'input', to)));
  }
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  if (parts.data.size + parts.settings.size > CROWDED) svg.setAttribute('class', 'pv-crowded');
  for (const [kind, found] of Object.entries(parts)) {
    const path = document.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', [...found].join(''));
    path.setAttribute('class', 'pv-' + kind);
    svg.append(path);
  }
  return svg;
}

/** A curve that leaves and arrives vertically, with the bend of VisTrailsJL. */
function curve(from: Point, to: Point): string {
  const bend = BEND * (to.y - from.y);
  return `M${from.x} ${from.y}C${from.x} ${from.y + bend} ${to.x} ${to.y - bend} ${to.x} ${to.y}`;
}
