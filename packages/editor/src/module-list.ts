/**
 * @module ModuleList
 * All kinds of modules that can be added, in groups, as in VisFlow. The user drags one onto the canvas or clicks it.
 */
import type { ModuleType } from '@vistrails/dataflow';
import { create, followPointer } from './elements.ts';

/** How far the pointer moves before a click becomes a drag, in pixels. */
const DRAG_DISTANCE = 5;
const OTHER = 'Modules';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** For types without a picture: a module with two ports. */
const PLAIN_ICON = 'M3 7h18v10H3zM6 7v3M18 17v-3';

export interface ModuleListActions {
  /** @param point - Where it was dropped on the screen. Undefined after a click. */
  add(type: ModuleType, point?: { x: number; y: number }): void;
}

export class ModuleList {
  readonly element: HTMLElement;
  private readonly types: readonly ModuleType[];
  private readonly actions: ModuleListActions;
  private readonly groups = create('div', { className: 'vt-groups' });
  private readonly query = create('input', {
    type: 'search',
    placeholder: 'Find',
    ariaLabel: 'Find a module',
  });

  constructor(types: readonly ModuleType[], actions: ModuleListActions) {
    this.types = types;
    this.actions = actions;
    this.query.oninput = () => this.draw();
    this.query.onkeydown = ({ key }) => {
      if (key === 'Enter') this.groups.querySelector('button')?.click();
    };
    this.element = create('div', { className: 'vt-list' }, this.query, this.groups);
    this.draw();
  }

  private draw(): void {
    const words = this.query.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = this.types.filter(({ name, title, description, category, tags }) => {
      const text = [name, title, description, category, tags].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const groups = new Map<string, HTMLElement[]>();
    for (const type of found) {
      const { category = OTHER } = type;
      groups.set(category, [...(groups.get(category) ?? []), this.createItem(type)]);
    }
    const sections = [...groups].map(([name, items]) =>
      create('section', {}, create('h3', {}, name), create('div', { className: 'vt-items' }, ...items)),
    );
    this.groups.replaceChildren(...(sections.length ? sections : [create('p', {}, 'No module found')]));
  }

  private createItem(type: ModuleType): HTMLButtonElement {
    const title = type.title ?? type.name;
    const item = create('button', { type: 'button', title: type.description ?? title }, createIcon(type), title);
    let wasDragged = false;
    item.onpointerdown = (event) => {
      wasDragged = false;
      // Let touch scroll the list. A tap still adds the module.
      if (event.button !== 0 || event.pointerType === 'touch') return;
      let ghost: HTMLElement | undefined;
      followPointer(item, event, {
        move: ({ clientX, clientY }) => {
          if (!ghost && Math.hypot(clientX - event.clientX, clientY - event.clientY) < DRAG_DISTANCE) return;
          if (!ghost) this.element.append((ghost = create('div', { className: 'vt-ghost' }, title)));
          ghost.style.translate = `${clientX}px ${clientY}px`;
        },
        end: ({ clientX, clientY }, isDone) => {
          wasDragged = !!ghost;
          ghost?.remove();
          if (wasDragged && isDone) this.actions.add(type, { x: clientX, y: clientY });
        },
      });
    };
    item.onclick = () => {
      if (!wasDragged) this.actions.add(type);
      wasDragged = false;
    };
    return item;
  }
}

function createIcon({ icon = PLAIN_ICON }: ModuleType): SVGSVGElement {
  const picture = document.createElementNS(SVG_NAMESPACE, 'svg');
  picture.setAttribute('viewBox', '0 0 24 24');
  picture.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('d', icon);
  picture.append(path);
  return picture;
}
