/**
 * @module Diagram
 * Draws a tree as buttons joined by lines. It looks as in VisTrails: ellipses, with small boxes on the lines.
 *
 * Nodes are as wide as their text. The elements stay from one update to the next, so nodes glide
 * to their new places and keep the keyboard focus. A line can carry a small box that opens or
 * closes the part of the tree it stands for. The name of the current node can be edited in its place.
 */
import { create, MAX_NAME } from './elements.ts';
import { treeLayout } from './layout.ts';
import { zoomOf } from './zoom.ts';

/** Sizes in pixels. The style sheet limits the width of a node. */
const NODE_HEIGHT = 44;
const ROW_STEP = 75;
const NODE_GAP = 14;
/** Space around the whole diagram. */
const MARGIN = 12;
/** How long nodes take to reach a new place, in milliseconds. */
const GLIDE_TIME = 200;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export interface DiagramNode {
  /** Identifies the node in later updates. */
  key: string;
  /** Position of the parent in the list, before that of the node. */
  parent: number | null;
  title: string;
  subtitle: string;
  tooltip: string;
  /** Classes for the looks of the node. */
  classes: string[];
  isCurrent: boolean;
  /** The node does not matter now. A line between two such nodes is faint. */
  isDimmed: boolean;
  /** How strong its color is, up to 1. */
  strength: number;
  onClick(): void;
  /** Clicking the current node edits this name, and every letter counts at once. */
  editing?: { name: string; rename(name: string): void };
  /** The box on the line to the parent. */
  box?: { isOpen: boolean; label: string; onClick(): void };
}

/** Center of the top of a node, in pixels. */
interface Point {
  x: number;
  y: number;
}

/** A node on the page, with the line and the box above it. */
class Item {
  readonly name = create('b');
  readonly detail = create('small');
  readonly button = create('button', { type: 'button', className: 'pv-node' }, this.name, this.detail);
  readonly box = create('button', { type: 'button', className: 'pv-more' });
  readonly line = document.createElementNS(SVG_NAMESPACE, 'line');
  /** Covers the button while the user changes the name. */
  private field: HTMLInputElement | undefined;
  parent: Item | undefined;
  width = 0;
  /** Where the node is, where it came from and where it goes. */
  at: Point | undefined;
  from: Point = { x: 0, y: 0 };
  to: Point = { x: 0, y: 0 };

  fill({ title, subtitle, tooltip, classes, isCurrent, strength, onClick, editing, box }: DiagramNode): void {
    this.name.textContent = title;
    this.detail.textContent = subtitle;
    this.button.title = tooltip;
    this.button.className = ['pv-node', ...classes].join(' ');
    this.button.style.setProperty('--pv-strength', String(strength));
    this.button.setAttribute('aria-current', String(isCurrent));
    const canEdit = isCurrent && !!editing;
    this.button.classList.toggle('pv-editable', canEdit);
    this.button.onclick = canEdit ? () => this.edit(editing) : onClick;
    if (!canEdit) this.field?.remove();
    if (!box) {
      this.box.remove();
      return;
    }
    this.box.textContent = box.isOpen ? '−' : '+';
    this.box.title = box.label;
    this.box.ariaLabel = box.label;
    this.box.ariaExpanded = String(box.isOpen);
    this.box.onclick = box.onClick;
  }

  /** Enter and leaving the field keep the name, and Escape brings back the old one. */
  private edit({ name, rename }: NonNullable<DiagramNode['editing']>): void {
    const field = create('input', {
      type: 'text',
      className: 'pv-rename',
      value: name,
      maxLength: MAX_NAME,
      ariaLabel: 'Name on the tree',
    });
    this.field?.remove();
    this.field = field;
    // An empty name does not count, so the last one stays.
    field.oninput = () => {
      if (field.value.trim()) rename(field.value);
    };
    field.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') rename(name);
      this.button.focus({ preventScroll: true });
    };
    field.onblur = () => {
      if (this.field === field) this.field = undefined;
      field.remove();
    };
    this.button.after(field);
    this.place();
    field.focus({ preventScroll: true });
    field.select();
  }

  /** Move the elements to `at`. The parent has to be in its place. */
  place(): void {
    const { x, y } = this.at!;
    this.button.style.left = x - this.width / 2 + 'px';
    this.button.style.top = y + 'px';
    if (this.field) {
      this.field.style.left = x + 'px';
      this.field.style.top = y + 'px';
      this.field.style.width = this.width + 'px';
    }
    if (!this.parent) return;
    // From center to center. The nodes cover the ends.
    const start = { x: this.parent.at!.x, y: this.parent.at!.y + NODE_HEIGHT / 2 };
    const end = { x, y: y + NODE_HEIGHT / 2 };
    this.line.setAttribute('x1', String(start.x));
    this.line.setAttribute('y1', String(start.y));
    this.line.setAttribute('x2', String(end.x));
    this.line.setAttribute('y2', String(end.y));
    this.box.style.left = (start.x + end.x) / 2 + 'px';
    this.box.style.top = (start.y + end.y) / 2 + 'px';
    this.box.style.rotate = Math.atan2(start.x - end.x, end.y - start.y) + 'rad';
  }

  remove(): void {
    for (const element of [this.button, this.box, this.line, this.field]) element?.remove();
  }
}

export class Diagram {
  private readonly container: HTMLElement;
  private readonly sheet = create('div', { className: 'pv-diagram' });
  private readonly svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  /** In the order of the last update. */
  private items = new Map<string, Item>();
  private frame = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.svg.setAttribute('aria-hidden', 'true');
    this.sheet.append(this.svg);
  }

  /** Show these nodes instead of the last ones. */
  update(nodes: readonly DiagramNode[]): void {
    const focused = this.sheet.contains(document.activeElement) ? (document.activeElement as HTMLElement) : undefined;
    // Another view may have used the container since the last update.
    const wasShown = this.sheet.parentNode === this.container;
    if (!wasShown) this.container.replaceChildren(this.sheet);
    const isMoving = this.replaceItems(nodes) && wasShown;
    this.arrange(nodes, isMoving);
    if (focused && document.activeElement !== focused) {
      const next = focused.isConnected ? focused : this.sheet.querySelector<HTMLElement>('[aria-current=true]');
      next?.focus({ preventScroll: true });
    }
    this.reveal(nodes);
  }

  /** Move the keyboard focus to the box above a node. */
  focusBox(key: string): void {
    this.items.get(key)?.box.focus({ preventScroll: true });
  }

  /** Create, fill and remove elements. Returns whether any node was there before. */
  private replaceItems(nodes: readonly DiagramNode[]): boolean {
    const previous = this.items;
    this.items = new Map(nodes.map(({ key }) => [key, previous.get(key) ?? new Item()]));
    for (const [key, item] of previous) if (!this.items.has(key)) item.remove();
    const items = [...this.items.values()];
    let last: Element = this.svg;
    nodes.forEach((node, i) => {
      const item = items[i];
      item.fill(node);
      item.parent = node.parent === null ? undefined : items[node.parent];
      if (item.parent) {
        this.svg.append(item.line);
        item.line.classList.toggle('pv-faint', node.isDimmed && nodes[node.parent!].isDimmed);
      }
      // The order on the page is the order of the Tab key. Moving an element takes its focus.
      for (const element of node.box ? [item.box, item.button] : [item.button]) {
        if (last.nextSibling !== element) last.after(element);
        last = element;
      }
    });
    return nodes.some(({ key }) => previous.has(key));
  }

  /** Find the new places, and send the nodes there. */
  private arrange(nodes: readonly DiagramNode[], isMoving: boolean): void {
    const items = [...this.items.values()];
    for (const item of items) item.width = item.button.offsetWidth;
    const points = treeLayout(
      nodes.map(({ parent }, i) => ({ parent, width: items[i].width })),
      NODE_GAP,
    );
    const right = Math.max(...points.map(({ x }, i) => x + items[i].width / 2));
    const rows = Math.max(...points.map(({ y }) => y));
    // The sheet is centered, so a new width moves it. Nodes set out from where they were seen.
    const before = this.sheet.offsetLeft;
    this.sheet.style.width = Math.ceil(right) + 2 * MARGIN + 'px';
    this.sheet.style.height = rows * ROW_STEP + NODE_HEIGHT + 2 * MARGIN + 'px';
    const moved = before - this.sheet.offsetLeft;

    items.forEach((item, i) => {
      item.to = { x: MARGIN + points[i].x, y: MARGIN + points[i].y * ROW_STEP };
      // New nodes come out of their parent.
      if (item.at) item.from = { x: item.at.x + moved, y: item.at.y };
      else item.from = item.parent?.from ?? item.to;
    });
    cancelAnimationFrame(this.frame);
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hasFarToGo = items.some(({ from, to }) => Math.hypot(from.x - to.x, from.y - to.y) > 1);
    if (isMoving && hasFarToGo && !isCalm) this.glide();
    else this.moveItems(1);
  }

  private glide(): void {
    const start = performance.now();
    const step = (now: number) => {
      const time = Math.min(1, Math.max(0, (now - start) / GLIDE_TIME));
      this.moveItems(1 - (1 - time) ** 3);
      if (time < 1) this.frame = requestAnimationFrame(step);
    };
    step(start);
  }

  /** @param part - How much of the way is done, from 0 to 1. */
  private moveItems(part: number): void {
    for (const item of this.items.values()) {
      const { from, to } = item;
      item.at = { x: from.x + part * (to.x - from.x), y: from.y + part * (to.y - from.y) };
      item.place();
    }
  }

  /** Scroll to the place of the current node, but only if part of it is out of view. */
  private reveal(nodes: readonly DiagramNode[]): void {
    const current = nodes.find(({ isCurrent }) => isCurrent);
    const { container } = this;
    if (!current || !container.clientHeight) return;
    const zoom = zoomOf(container);
    const item = this.items.get(current.key)!;
    const { to } = item;
    const width = zoom * item.width;
    const height = zoom * NODE_HEIGHT;
    const outer = container.getBoundingClientRect();
    const sheet = this.sheet.getBoundingClientRect();
    const left = sheet.left - outer.left + zoom * to.x - width / 2;
    const top = sheet.top - outer.top + zoom * to.y;
    if (top < 0 || top + height > container.clientHeight)
      container.scrollTop += top - (container.clientHeight - height) / 2;
    if (left < 0 || left + width > container.clientWidth)
      container.scrollLeft += left - (container.clientWidth - width) / 2;
  }
}
