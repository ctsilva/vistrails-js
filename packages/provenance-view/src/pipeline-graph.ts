/**
 * @module PipelineGraph
 * Draws a pipeline from top to bottom, as VisTrails does.
 *
 * Each box is a module. The small squares are its ports: inputs at the top left, outputs at the bottom right. Lines go
 * from port to port. An optional input is only there if it is connected. A box shows the main settings of its module, or
 * that the module still has to run. Lines from settings that views share are dashed.
 */
import type { Pipeline, Status } from '@vistrails/dataflow';
import { create } from './elements.ts';
import { layoutPipeline, type PipelineLayout, type Point } from './pipeline-layout.ts';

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

const STATUS_TEXT: Record<Status, string> = {
  done: '',
  outdated: 'Needs to run',
  incomplete: 'Needs an input',
};

export interface PipelineGraphActions {
  /** Name of a module. */
  title(module: string): string;
  /** A few words, such as the main settings. */
  detail(module: string): string;
  /** The user clicked a module. */
  select(module: string): void;
}

/** The box of a module. */
interface Box {
  button: HTMLButtonElement;
  width: number;
  inputs: string[];
  outputs: string[];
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

  /** @param selected - The module that is highlighted. */
  draw(pipeline: Pipeline, statuses: ReadonlyMap<string, Status>, selected?: string): void {
    const { scrollTop, scrollLeft } = this.container;
    const wasShown = this.container.firstElementChild === this.sheet;
    const boxes = new Map<string, Box>();
    for (const { name } of pipeline.modules)
      boxes.set(name, this.createBox(pipeline, name, statuses.get(name) ?? 'incomplete', name === selected));
    const sheet = create('div', { className: 'pv-modules' }, ...[...boxes.values()].map(({ button }) => button));
    this.container.replaceChildren(sheet);
    this.sheet = sheet;
    // Boxes are as wide as their text, so they have to be on the page first.
    for (const box of boxes.values()) box.width = box.button.offsetWidth || FALLBACK_WIDTH;

    const sizes = new Map([...boxes].map(([name, { width }]) => [name, { width, height: MODULE_HEIGHT }]));
    const layout = layoutPipeline(pipeline, sizes);
    sheet.style.width = layout.width + 'px';
    sheet.style.height = layout.height + 'px';
    for (const [name, { x, y }] of layout.corners) {
      const { style } = boxes.get(name)!.button;
      style.left = x + 'px';
      style.top = y + 'px';
    }
    sheet.append(drawConnections(pipeline, layout, boxes));

    this.container.scrollTop = scrollTop;
    // Start in the middle, because the ends of a wide diagram can be empty.
    this.container.scrollLeft = wasShown ? scrollLeft : (layout.width - this.container.clientWidth) / 2;
    const next = pipeline.modules.find(({ name }) => statuses.get(name) !== 'done')?.name;
    const shown = selected ?? next;
    const corner = layout.corners.get(shown ?? '');
    if (corner) this.reveal(corner, boxes.get(shown!)!.width);
  }

  /** Scroll as little as possible to show a module. Only this container scrolls, not the page. */
  private reveal({ x, y }: Point, width: number): void {
    const { container } = this;
    const scroll = (position: number, start: number, end: number, visible: number) =>
      Math.min(start - SCROLL_MARGIN, Math.max(end + SCROLL_MARGIN - visible, position));
    container.scrollTop = scroll(container.scrollTop, y, y + MODULE_HEIGHT, container.clientHeight);
    container.scrollLeft = scroll(container.scrollLeft, x, x + width, container.clientWidth);
  }

  private createBox(pipeline: Pipeline, name: string, status: Status, isSelected: boolean): Box {
    const type = pipeline.typeOf(name);
    const sources = pipeline.sourcesOf(name);
    const inputs = Object.keys(type.inputs).filter((port) => sources[port] || !type.inputs[port].isOptional);
    const outputs = Object.keys(type.outputs);
    const detail = STATUS_TEXT[status] || this.actions.detail(name);
    const button = create(
      'button',
      { type: 'button', className: 'pv-box pv-' + status, title: detail, onclick: () => this.actions.select(name) },
      create('b', {}, this.actions.title(name)),
      create('small', {}, detail),
      ...inputs.map((port, i) => {
        const state = sources[port] ? 'pv-port pv-connected' : 'pv-port';
        const square = create('span', { className: state, title: `Input: ${port}` });
        square.style.cssText = `top:${PORT_MARGIN}px;left:${portOffset(i, inputs.length)}px`;
        return square;
      }),
      ...outputs.map((port, i) => {
        const square = create('span', { className: 'pv-port pv-connected', title: `Output: ${port}` });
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

/** Draw all connections. Those of one output share the part that they have in common. */
function drawConnections(pipeline: Pipeline, layout: PipelineLayout, boxes: ReadonlyMap<string, Box>): SVGSVGElement {
  const parts = { data: new Set<string>(), settings: new Set<string>() };
  for (const { name } of pipeline.modules) {
    const { inputs } = boxes.get(name)!;
    for (const [input, { module, port }] of Object.entries(pipeline.sourcesOf(name))) {
      const { width, outputs } = boxes.get(module)!;
      const from = layout.corners.get(module)!;
      const to = layout.corners.get(name)!;
      const place = portOffset(outputs.length - 1 - outputs.indexOf(port), outputs.length) + PORT_CENTER;
      let start = { x: from.x + width - place, y: from.y + MODULE_HEIGHT - PORT_MARGIN - PORT_CENTER };
      const found = pipeline.typeOf(module).isSettings ? parts.settings : parts.data;
      for (const lane of layout.lanes(module, port, name)) {
        found.add(curve(start, lane) + `V${lane.y + MODULE_HEIGHT}`);
        start = { x: lane.x, y: lane.y + MODULE_HEIGHT };
      }
      const end = {
        x: to.x + portOffset(inputs.indexOf(input), inputs.length) + PORT_CENTER,
        y: to.y + PORT_MARGIN + PORT_CENTER,
      };
      found.add(curve(start, end));
    }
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
