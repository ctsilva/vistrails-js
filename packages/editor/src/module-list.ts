/**
 * @module ModuleList
 * All kinds of modules that can be added, by package and category, with a search as in VisFlow. The user drags one onto the canvas or clicks it.
 */
import { isPackage, type Available, type ModulePackage, type ModuleType } from '@vistrails/dataflow';
import { create, followPointer } from './elements.ts';

/** How far the pointer moves before a click becomes a drag, in pixels. */
const DRAG_DISTANCE = 5;
const OTHER = 'Modules';
/** Composites that the user made or that came with a file. */
const OWN = 'In this pipeline';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** For types without a picture: a module with two ports. */
const PLAIN_ICON = 'M3 7h18v10H3zM6 7v3M18 17v-3';

export interface ModuleListActions {
  /** @param point - Where it was dropped on the screen. Undefined after a click. */
  add(type: ModuleType, point?: { x: number; y: number }): void;
}

export class ModuleList {
  readonly element: HTMLElement;
  private readonly available: readonly Available[];
  private readonly actions: ModuleListActions;
  private own: readonly ModuleType[] = [];
  /** Names of the packages that the user closed. */
  private readonly folded = new Set<string>();
  private readonly groups = create('div', { className: 'vt-groups' });
  private readonly query = create('input', {
    type: 'search',
    placeholder: 'Find',
    ariaLabel: 'Find a module',
  });

  constructor(available: readonly Available[], actions: ModuleListActions) {
    this.available = available;
    this.actions = actions;
    this.query.oninput = () => this.draw();
    this.query.onkeydown = ({ key }) => {
      if (key === 'Enter') this.groups.querySelector('button')?.click();
    };
    this.element = create('div', { className: 'vt-list' }, this.query, this.groups);
    this.draw();
  }

  /** Show composites that are only in the pipeline.
   * @param types - All types that the pipeline can use. */
  update(types: readonly ModuleType[]): void {
    const known = new Set(this.available.flatMap((entry) => (isPackage(entry) ? entry.modules : [entry])));
    const own = types.filter((type) => type.inside && !known.has(type));
    if (own.length === this.own.length && own.every((type, i) => type === this.own[i])) return;
    this.own = own;
    this.draw();
  }

  /** Packages with a heading, which can be folded, and then the types without a package. A single package needs none. */
  private draw(): void {
    const isSearch = !!this.query.value.trim();
    const packages = this.available.filter(isPackage);
    const packaged = new Set(packages.flatMap(({ modules }) => modules));
    const loose = this.available.filter((entry) => !isPackage(entry) && !packaged.has(entry)) as ModuleType[];
    const parts = [
      { name: '<own>', title: OWN, modules: this.own, description: undefined },
      ...packages,
      { name: '', title: OTHER, modules: loose, description: undefined },
    ]
      .filter(({ modules }) => modules.length)
      .map((part) => ({ ...part, sections: this.createSections(part) }));
    const found = parts.filter(({ sections }) => sections.length);
    const elements = found.flatMap(({ name, title, description, sections }) => {
      if (parts.length === 1) return sections;
      const summary = create('summary', { title: description ?? '' }, title);
      const details = create('details', { open: isSearch || !this.folded.has(name) }, summary, ...sections);
      summary.onclick = () => this.folded[details.open ? 'add' : 'delete'](name);
      return [details];
    });
    this.groups.replaceChildren(...(elements.length ? elements : [create('p', {}, 'No module found')]));
  }

  /** The modules of a package that fit the search, by category. */
  private createSections({ title: packageTitle, modules }: Pick<ModulePackage, 'title' | 'modules'>): HTMLElement[] {
    const words = this.query.value.toLowerCase().split(/\s+/).filter(Boolean);
    const groups = new Map<string, HTMLElement[]>();
    for (const type of modules) {
      const { name, title, description, category = OTHER, tags } = type;
      const text = [packageTitle, name, title, description, category, tags].join(' ').toLowerCase();
      if (!words.every((word) => text.includes(word))) continue;
      groups.set(category, [...(groups.get(category) ?? []), this.createItem(type)]);
    }
    return [...groups].map(([name, items]) =>
      create('section', {}, create('h3', {}, name), create('div', { className: 'vt-items' }, ...items)),
    );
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
