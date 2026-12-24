/**
 * @module PipelineGraph
 * Draws a pipeline from top to bottom.
 *
 * Each card is a module. Data flows down along the lines. A card shows the main settings of its
 * module, or that the module still has to run. Settings that views share are right above the first of these views,
 * with dashed lines.
 */
import type { Pipeline, Status } from '@vistrails/dataflow';
import { create } from './elements.ts';

/** Sizes in pixels. The cards are as high as those of the version tree. */
const CARD_WIDTH = 190;
const CARD_HEIGHT = 44;
const GAP_X = 14;
const GAP_Y = 20;
const MARGIN = 12;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const STATUS_TEXT: Record<Status, string> = {
  done: '',
  outdated: 'Needs to run',
  incomplete: 'Needs an input',
};

export interface PipelineGraphActions {
  /** Name of a card. */
  title(module: string): string;
  /** A few words, such as the main settings. */
  detail(module: string): string;
  /** The user clicked a card. */
  select(module: string): void;
}

/** Place in the grid. Columns can be fractions, to center a row. */
interface Cell {
  column: number;
  row: number;
}

export class PipelineGraph {
  private readonly container: HTMLElement;
  private readonly actions: PipelineGraphActions;

  constructor(container: HTMLElement, actions: PipelineGraphActions) {
    this.container = container;
    this.actions = actions;
  }

  /** @param selected - The module whose card is highlighted. */
  draw(pipeline: Pipeline, statuses: ReadonlyMap<string, Status>, selected?: string): void {
    const cells = arrange(pipeline);
    const extent = (key: keyof Cell) => 1 + Math.max(0, ...[...cells.values()].map((cell) => cell[key]));
    const sheet = create('div', { className: 'pv-modules' });
    sheet.style.width = 2 * MARGIN + extent('column') * (CARD_WIDTH + GAP_X) - GAP_X + 'px';
    sheet.style.height = 2 * MARGIN + extent('row') * (CARD_HEIGHT + GAP_Y) - GAP_Y + 'px';
    const lines = document.createElementNS(SVG_NAMESPACE, 'svg');
    lines.setAttribute('aria-hidden', 'true');
    sheet.append(lines);
    for (const { name } of pipeline.modules) {
      for (const source of directSources(pipeline, name)) {
        const line = connect(cells.get(source)!, cells.get(name)!);
        if (pipeline.typeOf(source).isSettings) line.setAttribute('class', 'pv-settings');
        lines.append(line);
      }
      sheet.append(this.createCard(name, cells.get(name)!, statuses.get(name) ?? 'incomplete', name === selected));
    }
    const { scrollTop } = this.container;
    this.container.replaceChildren(sheet);
    this.container.scrollTop = scrollTop;
    const next = pipeline.modules.find(({ name }) => statuses.get(name) !== 'done')?.name;
    const cell = cells.get(selected ?? next ?? '');
    if (cell) this.reveal(corner(cell).y);
  }

  /** Scroll as little as possible to show the card at this height. Only this container scrolls, not
   * the page. */
  private reveal(top: number): void {
    const { container } = this;
    const lowest = top + CARD_HEIGHT + MARGIN - container.clientHeight;
    container.scrollTop = Math.min(top - MARGIN, Math.max(lowest, container.scrollTop));
  }

  private createCard(name: string, cell: Cell, status: Status, isSelected: boolean): HTMLButtonElement {
    const { x, y } = corner(cell);
    const detail = STATUS_TEXT[status] || this.actions.detail(name);
    const button = create(
      'button',
      { type: 'button', className: 'pv-' + status, title: detail, onclick: () => this.actions.select(name) },
      create('b', {}, this.actions.title(name)),
      create('small', {}, detail),
    );
    button.style.cssText = `left:${x}px;top:${y}px;width:${CARD_WIDTH}px;height:${CARD_HEIGHT}px`;
    button.setAttribute('aria-current', String(isSelected));
    return button;
  }
}

/** Put each module below its inputs, and center the cards of each row. */
function arrange(pipeline: Pipeline): Map<string, Cell> {
  const cells = new Map<string, Cell>();
  const widths: number[] = [];
  const place = (name: string, row: number) => {
    const column = widths[row] ?? 0;
    widths[row] = column + 1;
    cells.set(name, { column, row });
  };
  const isSettings = (name: string) => !!pipeline.typeOf(name).isSettings;
  const users = new Map<string, string[]>();
  for (const { name } of pipeline.modules) {
    if (isSettings(name)) continue;
    const sources = sourcesOf(pipeline, name);
    for (const source of sources.filter(isSettings)) users.set(source, [...(users.get(source) ?? []), name]);
    // Below every source. There is always a row for settings above their views.
    place(name, 1 + Math.max(-1, ...sources.map((source) => cells.get(source)?.row ?? 0)));
  }
  for (const { name } of pipeline.modules.filter(({ name }) => isSettings(name))) {
    const rows = (users.get(name) ?? []).map((user) => cells.get(user)!.row);
    place(name, rows.length ? Math.min(...rows) - 1 : 0);
  }
  const widest = Math.max(...widths);
  for (const cell of cells.values()) cell.column += (widest - widths[cell.row]) / 2;
  return cells;
}

const sourcesOf = (pipeline: Pipeline, name: string) => [
  ...new Set(Object.values(pipeline.sourcesOf(name)).map(({ module }) => module)),
];

/** Leave out inputs that another input already depends on. Their lines would only repeat the
 * order of the modules. */
function directSources(pipeline: Pipeline, name: string): string[] {
  const used = sourcesOf(pipeline, name);
  const isBefore = (source: string, other: string) =>
    other !== source && pipeline.upstream(other).some((module) => module.name === source);
  return used.filter((source) => !used.some((other) => isBefore(source, other)));
}

const corner = ({ column, row }: Cell) => ({
  x: MARGIN + column * (CARD_WIDTH + GAP_X),
  y: MARGIN + row * (CARD_HEIGHT + GAP_Y),
});

function connect(from: Cell, to: Cell): SVGPathElement {
  const start = corner(from);
  const end = corner(to);
  const x = start.x + CARD_WIDTH / 2;
  const y = start.y + CARD_HEIGHT;
  const endX = end.x + CARD_WIDTH / 2;
  const bend = (end.y - y) / 2;
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('d', `M${x} ${y} C${x} ${y + bend} ${endX} ${end.y - bend} ${endX} ${end.y}`);
  return path;
}
