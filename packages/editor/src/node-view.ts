/**
 * @module NodeView
 * One module on the canvas: a box with its ports, and the view below it if it is one that the app draws.
 */
import type { App } from '@vistrails/app';
import type { Pipeline, Position, Status } from '@vistrails/dataflow';
import { linesOf, statusText, titleOf } from '@vistrails/provenance-view';
import { create } from './elements.ts';

/** Settings to mention in the box. */
const MAX_LINES = 2;
/** Space for ports. The style sheet has the size of a port. */
const PORTS_WIDTH = 210;
const PORT_STEP = 13;
const PORT_MARGIN = 5;

export type Side = 'input' | 'output';

/** The type and the ports of a module. In another version, the module with this name can have others. */
export function shapeOf(pipeline: Pipeline, name: string): string {
  const { inputs, outputs, isUnknown } = pipeline.typeOf(name);
  return JSON.stringify([pipeline.find(name)!.type, isUnknown, Object.keys(inputs), Object.keys(outputs)]);
}

export class NodeView {
  readonly name: string;
  /** Another one needs another box. */
  readonly shape: string;
  readonly element: HTMLElement;
  private readonly box = create('div', { className: 'vt-box' });
  private readonly title = create('b');
  private readonly detail = create('small');
  private readonly ports = new Map<string, HTMLElement>();

  constructor(name: string, app: App) {
    this.name = name;
    this.shape = shapeOf(app.pipeline, name);
    const { inputs, outputs } = app.pipeline.typeOf(name);
    this.box.append(this.title, this.detail);
    this.addPorts('input', Object.keys(inputs));
    this.addPorts('output', Object.keys(outputs));
    this.element = create('div', { className: 'vt-node', tabIndex: 0 }, this.box);
    this.element.dataset.module = name;
    this.element.setAttribute('role', 'group');
    const view = app.elementOf(name);
    if (view) this.element.append(create('div', { className: 'vt-view' }, view));
  }

  private addPorts(side: Side, names: string[]): void {
    const space = PORTS_WIDTH - 2 * PORT_MARGIN;
    const step = Math.min(PORT_STEP, space / Math.max(1, names.length));
    names.forEach((port, i) => {
      const square = create('span', { className: `vt-port vt-${side}` });
      Object.assign(square.dataset, { side, port });
      const offset = PORT_MARGIN + step * (side === 'input' ? i : names.length - 1 - i);
      square.style[side === 'input' ? 'left' : 'right'] = `${offset}px`;
      this.ports.set(`${side} ${port}`, square);
      this.box.append(square);
    });
    const width = 2 * PORT_MARGIN + step * names.length;
    this.box.style.minWidth = `${Math.max(width, parseFloat(this.box.style.minWidth) || 0)}px`;
  }

  update(pipeline: Pipeline, status: Status, failure: string | undefined, isSelected: boolean): void {
    const { name, element, ports } = this;
    const type = pipeline.typeOf(name);
    const title = titleOf(pipeline, name);
    // The name tells modules with the same title apart.
    const isShared = pipeline.modules.some((other) => other.name !== name && titleOf(pipeline, other.name) === title);
    const lines = [...(isShared ? [name] : []), ...linesOf(pipeline, name)];
    const detail = (failure ?? statusText(pipeline, name, status)) || lines.slice(0, MAX_LINES).join(' · ');
    this.title.textContent = title;
    this.detail.textContent = detail;
    this.box.title = detail;
    element.className = `vt-node vt-${failure ? 'failed' : status}`;
    element.toggleAttribute('data-selected', isSelected);
    element.setAttribute('aria-label', `${title}, ${detail}`);
    for (const [port, { type: data, isOptional }] of Object.entries(type.inputs)) {
      const square = ports.get(`input ${port}`)!;
      square.title = `${port}: ${data.name}${isOptional ? ', optional' : ''}`;
      square.classList.toggle('vt-connected', !!pipeline.sourceOf(name, port));
    }
    for (const [port, data] of Object.entries(type.outputs)) {
      const square = ports.get(`output ${port}`)!;
      square.title = `${port}: ${data.name}`;
      square.classList.toggle(
        'vt-connected',
        pipeline.connections.some(({ from }) => from.module === name && from.port === port),
      );
    }
  }

  get size(): { width: number; height: number } {
    return { width: this.element.offsetWidth, height: this.element.offsetHeight };
  }

  place({ x, y }: Position): void {
    this.element.style.left = `${x}px`;
    this.element.style.top = `${y}px`;
  }

  /** The middle of a port, from the corner of the node. */
  portCenter(side: Side, port: string): Position {
    const square = this.ports.get(`${side} ${port}`)!;
    const { clientLeft, clientTop } = this.box;
    return {
      x: clientLeft + square.offsetLeft + square.offsetWidth / 2,
      y: clientTop + square.offsetTop + square.offsetHeight / 2,
    };
  }

  /** Show which inputs could take a connection. */
  markPorts(canTake?: (port: string) => boolean): void {
    for (const square of this.ports.values()) {
      const { side, port } = square.dataset;
      square.classList.toggle('vt-target', !!canTake && side === 'input' && canTake(port!));
    }
  }
}
