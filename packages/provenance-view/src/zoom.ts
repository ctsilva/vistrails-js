/**
 * @module Zoom
 * Makes the tree and the dataflow larger or smaller.
 *
 * A pinch, or the wheel with Ctrl or Cmd, zooms around the pointer. Without a key, the wheel still scrolls. The style
 * sheet applies the zoom to the sheet that a view puts into the container.
 */
import { create } from './elements.ts';

const PROPERTY = '--pv-zoom';
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
/** What a click on a button does. */
const STEP = 1.25;
/** How fast the wheel zooms, per pixel. A notch of a mouse is many pixels at once, so they are limited. */
const WHEEL_SPEED = 0.01;
const MAX_WHEEL = 20;

/** How large the sheet in a container is. Sizes inside the sheet do not include it, and scroll positions do. */
export const zoomOf = (container: HTMLElement) => Number(container.style.getPropertyValue(PROPERTY) || 1);

export class Zoom {
  /** The container with the buttons over its corner. */
  readonly element: HTMLElement;
  private readonly container: HTMLElement;
  private readonly buttons: HTMLElement;
  /** Each view has its own. */
  private readonly levels = new Map<string, number>();
  private view = '';

  constructor(container: HTMLElement) {
    this.container = container;
    const button = (text: string, label: string, onclick: () => void) =>
      create('button', { type: 'button', title: label, ariaLabel: label, onclick }, text);
    this.buttons = create(
      'div',
      { className: 'pv-zoom' },
      button('−', 'Zoom out', () => this.zoomBy(1 / STEP)),
      button('+', 'Zoom in', () => this.zoomBy(STEP)),
      button('Fit', 'Show everything', () => this.fit()),
    );
    this.element = create('div', { className: 'pv-stage' }, container, this.buttons);
    container.addEventListener(
      'wheel',
      (event) => {
        if (this.buttons.hidden || !(event.ctrlKey || event.metaKey)) return;
        // Otherwise, the browser zooms the whole page.
        event.preventDefault();
        const distance = Math.max(-MAX_WHEEL, Math.min(MAX_WHEEL, event.deltaY));
        this.zoomBy(Math.exp(-WHEEL_SPEED * distance), event);
      },
      { passive: false },
    );
  }

  /** Call this before a view draws. Without a name, it cannot zoom. */
  enter(view: string | undefined): void {
    this.buttons.hidden = view === undefined;
    if (view !== this.view) this.container.style.height = '';
    this.view = view ?? '';
    this.container.style.setProperty(PROPERTY, String(this.levels.get(this.view) ?? 1));
  }

  /** Call this after a view has drawn. The container stays as high as without a zoom, so that
   * nothing moves away from the pointer. */
  keepHeight(): void {
    const { container } = this;
    const zoom = zoomOf(container);
    const { scrollLeft, scrollTop } = container;
    container.style.height = '';
    if (zoom === 1 || this.buttons.hidden) return;
    container.style.setProperty(PROPERTY, '1');
    container.style.height = container.offsetHeight + 'px';
    container.style.setProperty(PROPERTY, String(zoom));
    container.scrollTo(scrollLeft, scrollTop);
  }

  private zoomBy(factor: number, pointer?: { clientX: number; clientY: number }): void {
    const { container } = this;
    const sheet = container.firstElementChild;
    if (!sheet) return;
    const outer = container.getBoundingClientRect();
    const { clientX: x, clientY: y } = pointer ?? {
      clientX: outer.left + outer.width / 2,
      clientY: outer.top + outer.height / 2,
    };
    const before = sheet.getBoundingClientRect();
    this.set(zoomOf(container) * factor);
    // Bring the point that was there back below the pointer.
    const after = sheet.getBoundingClientRect();
    const scale = after.width / before.width;
    container.scrollLeft += after.left + scale * (x - before.left) - x;
    container.scrollTop += after.top + scale * (y - before.top) - y;
  }

  private fit(): void {
    const { container } = this;
    this.set(1);
    const { clientWidth, clientHeight, scrollWidth, scrollHeight } = container;
    this.set(Math.min(1, clientWidth / scrollWidth, clientHeight / scrollHeight));
    container.scrollTo(0, 0);
  }

  private set(zoom: number): void {
    const level = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    this.levels.set(this.view, level);
    this.container.style.setProperty(PROPERTY, String(level));
    this.keepHeight();
  }
}
