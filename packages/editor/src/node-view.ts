/**
 * @module NodeView
 * One module on the canvas: a box with its ports, and the view below it if it is one that the app draws.
 *
 * A closed group has such a box too. Its ports are those of its modules that lead outside.
 */
import type { App } from '@vistrails/app';
import type { Pipeline, Port, Position, Status } from '@vistrails/dataflow';
import { groupStatus, groupText, linesOf, statusText, titleOf } from '@vistrails/provenance-view';
import { create } from './elements.ts';

/** Settings to mention in the box. */
const MAX_LINES = 2;
/** Space for ports. The style sheet has the size of a port. */
const PORTS_WIDTH = 210;
const PORT_STEP = 13;
const PORT_MARGIN = 5;

export type Side = 'input' | 'output';

/** The ports in a box. */
function portsOf(pipeline: Pipeline, name: string): Record<Side, Port[]> {
  if (pipeline.findGroup(name)) {
    const { inputs, outputs } = pipeline.portsOf(name);
    return { input: inputs, output: outputs };
  }
  const { inputs, outputs } = pipeline.typeOf(name);
  const listOf = (ports: object) => Object.keys(ports).map((port) => ({ module: name, port }));
  return { input: listOf(inputs), output: listOf(outputs) };
}

const keyOf = (side: Side, { module, port }: Port) => JSON.stringify([side, module, port]);

/** The type and the ports of a module or group. In another version, the one with this name can have others. */
export function shapeOf(pipeline: Pipeline, name: string): string {
  if (pipeline.findGroup(name)) return JSON.stringify(portsOf(pipeline, name));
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
  private readonly toggle = create('button', { type: 'button', className: 'vt-toggle' }, '+');
  private readonly isGroup: boolean;
  /** Classes that make a group or a composite look different. */
  private readonly kind: string;
  private readonly ports = new Map<string, HTMLElement>();

  constructor(name: string, app: App) {
    this.name = name;
    this.shape = shapeOf(app.pipeline, name);
    const ports = portsOf(app.pipeline, name);
    this.box.append(this.title, this.detail);
    this.addPorts('input', ports.input);
    this.addPorts('output', ports.output);
    this.element = create('div', { className: 'vt-node', tabIndex: 0 }, this.box);
    this.element.setAttribute('role', 'group');
    this.isGroup = !!app.pipeline.findGroup(name);
    const isComposite = !this.isGroup && !!app.pipeline.typeOf(name).inside;
    this.kind = (this.isGroup && ' vt-group') || (isComposite && ' vt-composite') || '';
    this.element.dataset[this.isGroup ? 'group' : 'module'] = name;
    if (this.isGroup) {
      this.box.append(this.toggle);
      return;
    }
    const view = app.elementOf(name);
    if (view) this.element.append(create('div', { className: 'vt-view' }, view));
  }

  private addPorts(side: Side, ports: readonly Port[]): void {
    const space = PORTS_WIDTH - 2 * PORT_MARGIN;
    const step = Math.min(PORT_STEP, space / Math.max(1, ports.length));
    ports.forEach((port, i) => {
      const square = create('span', { className: `vt-port vt-${side}` });
      Object.assign(square.dataset, { side, port: port.port, of: port.module });
      const offset = PORT_MARGIN + step * (side === 'input' ? i : ports.length - 1 - i);
      square.style[side === 'input' ? 'left' : 'right'] = `${offset}px`;
      this.ports.set(keyOf(side, port), square);
      this.box.append(square);
    });
    const width = 2 * PORT_MARGIN + step * ports.length;
    this.box.style.minWidth = `${Math.max(width, parseFloat(this.box.style.minWidth) || 0)}px`;
  }

  update(
    pipeline: Pipeline,
    statuses: ReadonlyMap<string, Status>,
    failure: string | undefined,
    isSelected: boolean,
  ): void {
    const { name, element } = this;
    const title = titleOf(pipeline, name);
    const status = this.isGroup ? groupStatus(pipeline, statuses, name) : statuses.get(name)!;
    const detail = (failure ?? statusText(pipeline, name, status)) || this.textOf(pipeline, title);
    this.title.textContent = title;
    this.detail.textContent = detail;
    this.box.title = detail;
    this.toggle.title = this.toggle.ariaLabel = `Open ${title}`;
    element.className = `vt-node vt-${failure ? 'failed' : status}${this.kind}`;
    element.toggleAttribute('data-selected', isSelected);
    element.setAttribute('aria-label', `${title}, ${detail}`);
    this.describePorts(pipeline);
  }

  private textOf(pipeline: Pipeline, title: string): string {
    const { name } = this;
    if (this.isGroup) return groupText(pipeline, name);
    const { inside } = pipeline.typeOf(name);
    // The name tells modules with the same title apart.
    const isShared = pipeline.modules.some((other) => other.name !== name && titleOf(pipeline, other.name) === title);
    return [...(isShared ? [name] : []), ...linesOf(pipeline, name), ...(inside ? [groupText(pipeline, name)] : [])]
      .slice(0, MAX_LINES)
      .join(' · ');
  }

  private describePorts(pipeline: Pipeline): void {
    const used = new Set(pipeline.connections.map(({ from }) => keyOf('output', from)));
    const { input, output } = portsOf(pipeline, this.name);
    // In a group, the port alone does not say which module it belongs to.
    const nameOf = ({ module, port }: Port) => (this.isGroup ? `${module}.${port}` : port);
    for (const port of input) {
      const { type, isOptional } = pipeline.typeOf(port.module).inputs[port.port];
      const square = this.ports.get(keyOf('input', port))!;
      square.title = `${nameOf(port)}: ${type.name}${isOptional ? ', optional' : ''}`;
      square.classList.toggle('vt-connected', !!pipeline.sourceOf(port.module, port.port));
    }
    for (const port of output) {
      const square = this.ports.get(keyOf('output', port))!;
      square.title = `${nameOf(port)}: ${pipeline.typeOf(port.module).outputs[port.port].name}`;
      square.classList.toggle('vt-connected', used.has(keyOf('output', port)));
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
  portCenter(side: Side, port: Port): Position {
    const square = this.ports.get(keyOf(side, port))!;
    const { clientLeft, clientTop } = this.box;
    return {
      x: clientLeft + square.offsetLeft + square.offsetWidth / 2,
      y: clientTop + square.offsetTop + square.offsetHeight / 2,
    };
  }

  /** Show which inputs could take a connection. */
  markPorts(canTake?: (port: Port) => boolean): void {
    for (const square of this.ports.values()) {
      const { side, port, of } = square.dataset;
      square.classList.toggle('vt-target', !!canTake && side === 'input' && canTake({ module: of!, port: port! }));
    }
  }
}
