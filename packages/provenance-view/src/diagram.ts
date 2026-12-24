/**
 * @module Diagram
 * Draws a graph as buttons joined by SVG lines.
 *
 * Callers give each node a position on a grid. The layout sets the size of the grid.
 */

/** Position in grid units. */
export interface Point {
  x: number;
  y: number;
}

/** Node sizes and the distance between node origins, in pixels. */
export interface Layout {
  width: number;
  height: number;
  stepX: number;
  stepY: number;
}

/** For version trees. */
export const TREE_LAYOUT: Layout = { width: 122, height: 44, stepX: 136, stepY: 66 };

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** Space around the whole diagram, in pixels. */
const MARGIN = 12;
/** How far an edge runs vertically before it bends, in pixels. */
const BEND = 16;

export interface NodeOptions {
  title: string;
  subtitle: string;
  isCurrent: boolean;
  onClick: () => void;
}

export class Diagram {
  private readonly layout: Layout;
  private readonly sheet = document.createElement('div');
  private readonly svg = document.createElementNS(SVG_NAMESPACE, 'svg');

  /** Replace the contents of a container with an empty diagram that fits the points. */
  constructor(container: HTMLElement, points: readonly Point[], layout: Layout) {
    this.layout = layout;
    const columns = Math.max(...points.map((point) => point.x));
    const rows = Math.max(...points.map((point) => point.y));
    this.sheet.className = 'pv-diagram';
    this.sheet.style.width = Math.ceil(columns * layout.stepX + layout.width + 2 * MARGIN) + 'px';
    this.sheet.style.height = rows * layout.stepY + layout.height + 2 * MARGIN + 'px';
    this.svg.setAttribute('aria-hidden', 'true');
    this.sheet.append(this.svg);
    container.replaceChildren(this.sheet);
  }

  /** Join the bottom of one node to the top of another with an S curve and an arrowhead. */
  addEdge(from: Point, to: Point): void {
    const { width, height } = this.layout;
    const start = this.corner(from);
    const end = this.corner(to);
    const x = start.x + width / 2;
    const y = start.y + height;
    const u = end.x + width / 2;
    const v = end.y;
    const path = document.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', `M${x} ${y} C${x} ${y + BEND} ${u} ${v - BEND} ${u} ${v} m-4 -6 l4 6 4 -6`);
    this.svg.append(path);
  }

  /** Put a small button in the middle of an edge. */
  addEdgeButton(from: Point, to: Point, text: string, onClick: () => void): void {
    const [start, end] = [this.corner(from), this.corner(to)];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pv-more';
    button.textContent = text;
    button.style.left = (start.x + end.x + this.layout.width) / 2 + 'px';
    button.style.top = (start.y + end.y + this.layout.height) / 2 + 'px';
    button.onclick = onClick;
    this.sheet.append(button);
  }

  addNode(point: Point, { title, subtitle, isCurrent, onClick }: NodeOptions): HTMLButtonElement {
    const { x, y } = this.corner(point);
    const node = document.createElement('button');
    node.type = 'button';
    const name = document.createElement('b');
    const detail = document.createElement('small');
    node.style.width = this.layout.width + 'px';
    node.style.height = this.layout.height + 'px';
    node.style.left = x + 'px';
    node.style.top = y + 'px';
    name.textContent = title;
    detail.textContent = subtitle;
    node.title = `${title} · ${subtitle}`;
    node.append(name, detail);
    node.setAttribute('aria-current', String(isCurrent));
    node.onclick = onClick;
    this.sheet.append(node);
    return node;
  }

  /** Top left corner of a node, in pixels. */
  private corner({ x, y }: Point): Point {
    return { x: MARGIN + x * this.layout.stepX, y: MARGIN + y * this.layout.stepY };
  }
}
