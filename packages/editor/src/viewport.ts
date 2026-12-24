/**
 * @module Viewport
 * Which part of the drawing is visible, and how large.
 */
import type { Position } from '@vistrails/dataflow';
import { followPointer } from './elements.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
/** Zoom for each pixel that the wheel moves. */
const WHEEL_SPEED = 0.005;
/** Space around everything, in pixels. */
const MARGIN = 40;

export interface Box extends Position {
  width: number;
  height: number;
}

export class Viewport {
  private readonly element: HTMLElement;
  private readonly sheet: HTMLElement;
  private origin: Position = { x: 0, y: 0 };
  private zoom = 1;

  constructor(element: HTMLElement, sheet: HTMLElement) {
    this.element = element;
    this.sheet = sheet;
    element.addEventListener('wheel', (event) => this.handleWheel(event), { passive: false });
  }

  /** From the screen to the drawing. */
  toSheet({ clientX, clientY }: { clientX: number; clientY: number }): Position {
    const { left, top } = this.element.getBoundingClientRect();
    return { x: (clientX - left - this.origin.x) / this.zoom, y: (clientY - top - this.origin.y) / this.zoom };
  }

  /** The middle of what is visible, in the drawing. */
  get center(): Position {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    return this.toSheet({ clientX: left + width / 2, clientY: top + height / 2 });
  }

  /** Move the drawing with the pointer. */
  pan(event: PointerEvent): void {
    const { x, y } = this.origin;
    followPointer(this.element, event, {
      move: ({ clientX, clientY }) => {
        this.origin = { x: x + clientX - event.clientX, y: y + clientY - event.clientY };
        this.apply();
      },
      end: () => {},
    });
  }

  /** Zoom around a point of the screen, or the middle. */
  zoomBy(factor: number, point?: { clientX: number; clientY: number }): void {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    const { clientX, clientY } = point ?? { clientX: left + width / 2, clientY: top + height / 2 };
    const fixed = this.toSheet({ clientX, clientY });
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    this.origin = { x: clientX - left - fixed.x * this.zoom, y: clientY - top - fixed.y * this.zoom };
    this.apply();
  }

  /** Show all these boxes, but not larger than they are. */
  fit(boxes: readonly Box[]): void {
    const { clientWidth, clientHeight } = this.element;
    if (!boxes.length || !clientWidth) return;
    const left = Math.min(...boxes.map(({ x }) => x));
    const top = Math.min(...boxes.map(({ y }) => y));
    const width = Math.max(...boxes.map((box) => box.x + box.width)) - left;
    const height = Math.max(...boxes.map((box) => box.y + box.height)) - top;
    const zoom = Math.min(1, (clientWidth - 2 * MARGIN) / width, (clientHeight - 2 * MARGIN) / height);
    this.zoom = Math.max(MIN_ZOOM, zoom);
    this.origin = {
      x: (clientWidth - width * this.zoom) / 2 - left * this.zoom,
      y: (clientHeight - height * this.zoom) / 2 - top * this.zoom,
    };
    this.apply();
  }

  /** Move as little as possible to show a box. */
  reveal(box: Box): void {
    const { clientWidth, clientHeight } = this.element;
    const shift = (start: number, size: number, space: number) => Math.max(Math.min(0, space - start - size), -start);
    const [left, top] = [this.origin.x + box.x * this.zoom, this.origin.y + box.y * this.zoom];
    const isInside =
      left >= 0 &&
      top >= 0 &&
      left + box.width * this.zoom <= clientWidth &&
      top + box.height * this.zoom <= clientHeight;
    if (isInside) return;
    this.origin = {
      x: this.origin.x + shift(left - MARGIN, box.width * this.zoom + 2 * MARGIN, clientWidth),
      y: this.origin.y + shift(top - MARGIN, box.height * this.zoom + 2 * MARGIN, clientHeight),
    };
    this.apply();
  }

  private handleWheel(event: WheelEvent): void {
    const isZoom = event.ctrlKey || event.metaKey;
    if (!isZoom && isScrollable(event.target as Element, this.element)) return;
    event.preventDefault();
    if (isZoom) return this.zoomBy(Math.exp(-event.deltaY * WHEEL_SPEED), event);
    this.origin = { x: this.origin.x - event.deltaX, y: this.origin.y - event.deltaY };
    this.apply();
  }

  private apply(): void {
    this.sheet.style.transform = `translate(${this.origin.x}px, ${this.origin.y}px) scale(${this.zoom})`;
  }
}

/** Whether something between the pointer and the canvas scrolls, such as a table. */
function isScrollable(target: Element, end: Element): boolean {
  for (let element: Element | null = target; element && element !== end; element = element.parentElement)
    if (element.scrollHeight > element.clientHeight + 1 && getComputedStyle(element).overflowY !== 'visible')
      return true;
  return false;
}
