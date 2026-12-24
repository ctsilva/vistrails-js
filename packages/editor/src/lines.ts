/**
 * @module Lines
 * Draws the connections of the canvas. Each has a wide invisible line on top, which is easier to click.
 */
import type { Port, Position } from '@vistrails/dataflow';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** How far curves go straight on, as a part of their height, and at least, in pixels. */
const BEND = 0.4;
const MIN_BEND = 20;

export interface Line {
  from: Position;
  to: Position;
  /** The input where it ends. It has no other. */
  end: Port;
  isSettings: boolean;
  isSelected: boolean;
}

export class Lines {
  readonly element = document.createElementNS(SVG_NAMESPACE, 'svg');
  private readonly loose = createPath('vt-loose');
  private lines: readonly Line[] = [];
  private readonly ends = new Map<Element, Port>();

  constructor() {
    this.element.setAttribute('class', 'vt-lines');
    this.element.setAttribute('aria-hidden', 'true');
  }

  draw(lines: readonly Line[]): void {
    this.lines = lines;
    this.ends.clear();
    const paths = lines.flatMap(({ from, to, end, isSettings, isSelected }) => {
      const classes = ['vt-line', isSettings && 'vt-settings', isSelected && 'vt-selected'].filter(Boolean);
      const [path, handle] = [createPath(classes.join(' ')), createPath('vt-handle')];
      for (const each of [path, handle]) each.setAttribute('d', curve(from, to));
      this.ends.set(handle, end);
      return [path, handle];
    });
    this.element.replaceChildren(...paths, this.loose);
  }

  /** Draw a connection that the user holds, or none.
   * @param without - The input that it is taken off. */
  drawLoose(from?: Position, to?: Position, without?: Port): void {
    if (from && to && without) {
      const rest = this.lines.filter(({ end }) => end.module !== without.module || end.port !== without.port);
      if (rest.length !== this.lines.length) this.draw(rest);
    }
    this.loose.setAttribute('d', from && to ? curve(from, to) : '');
  }

  /** The input of the connection that was clicked. */
  endAt(target: Element): Port | undefined {
    return this.ends.get(target);
  }
}

function createPath(className: string): SVGPathElement {
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('class', className);
  return path;
}

/** Leaves downward and arrives from above, also if the end is higher. */
function curve(from: Position, to: Position): string {
  const bend = Math.max(MIN_BEND, BEND * Math.abs(to.y - from.y));
  return `M${from.x} ${from.y}C${from.x} ${from.y + bend} ${to.x} ${to.y - bend} ${to.x} ${to.y}`;
}
