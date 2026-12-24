/**
 * @module StepGraph
 * Draws the steps that led to a result, from left to right, as node editors do.
 *
 * Each card shows an operation and its main settings. Data flows along the lines.
 */
import { IMPORT, lineage, type DataRef, type Step } from '@faceta/dataflow';
import { create } from './elements.ts';

const CARD_WIDTH = 168;
const CARD_HEIGHT = 78;
/** Space between columns and between cards of one column, in pixels. */
const GAP_X = 52;
const GAP_Y = 14;
const MARGIN = 14;
/** More imports of one kind than this are drawn as one card. */
const MAX_SEPARATE_IMPORTS = 3;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export interface StepGraphActions {
  /** Name of a card. A card of imports can have several steps. */
  title(steps: readonly Step[]): string;
  /** A few short lines, such as settings. */
  lines(steps: readonly Step[]): string[];
  /** The user clicked a card. */
  select(steps: readonly Step[]): void;
}

/** Steps that share a card, and where it is. */
interface Card {
  steps: Step[];
  column: number;
  row: number;
}

export class StepGraph {
  private readonly container: HTMLElement;
  private readonly actions: StepGraphActions;

  constructor(container: HTMLElement, actions: StepGraphActions) {
    this.container = container;
    this.actions = actions;
  }

  /**
   * @param record - Every recorded step.
   * @param results - The steps to explain. Only these and what they used are drawn.
   * @param selected - The step whose card is highlighted.
   */
  draw(record: readonly Step[], results: readonly number[], selected?: number): void {
    const needed = new Set(results.flatMap((id) => lineage(record, id)));
    const cards = arrange(record.filter((step) => needed.has(step)));
    const cardOf = new Map(cards.flatMap((card) => card.steps.map(({ id }) => [id, card] as const)));
    const columns = 1 + Math.max(...cards.map(({ column }) => column));
    const rows = 1 + Math.max(...cards.map(({ row }) => row));
    const sheet = create('div', { className: 'pv-steps' });
    sheet.style.width = 2 * MARGIN + columns * (CARD_WIDTH + GAP_X) - GAP_X + 'px';
    sheet.style.height = 2 * MARGIN + rows * (CARD_HEIGHT + GAP_Y) - GAP_Y + 'px';
    const lines = document.createElementNS(SVG_NAMESPACE, 'svg');
    lines.setAttribute('aria-hidden', 'true');
    sheet.append(lines);
    for (const card of cards) {
      for (const from of new Set(directInputs(record, card.steps[0]).map((id) => cardOf.get(id)!)))
        lines.append(connect(from, card));
      sheet.append(this.createCard(card, sheet, selected));
    }
    this.container.replaceChildren(sheet);
    sheet.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private createCard(card: Card, sheet: HTMLElement, selected?: number): HTMLButtonElement {
    const { steps } = card;
    const { x, y } = corner(card);
    const button = create(
      'button',
      { type: 'button' },
      create('b', {}, this.actions.title(steps)),
      ...this.actions.lines(steps).map((line) => create('small', {}, line)),
    );
    button.style.cssText = `left:${x}px;top:${y}px;width:${CARD_WIDTH}px;height:${CARD_HEIGHT}px`;
    button.classList.toggle('pv-import', steps[0].operation === IMPORT);
    button.setAttribute('aria-current', String(steps.some(({ id }) => id === selected)));
    button.onclick = () => {
      for (const other of sheet.querySelectorAll('button'))
        other.setAttribute('aria-current', String(other === button));
      this.actions.select(steps);
    };
    return button;
  }
}

/** Give each step a column after its inputs, and center the cards of each column. */
function arrange(steps: readonly Step[]): Card[] {
  const cards: Card[] = [];
  const columnOf = new Map<number, number>();
  const kinds = new Map<string, Step[]>();
  for (const step of steps) {
    if (step.operation !== IMPORT) continue;
    const kind = Object.values(step.outputs)[0].type;
    kinds.set(kind, [...(kinds.get(kind) ?? []), step]);
  }
  for (const group of kinds.values())
    for (const shared of group.length > MAX_SEPARATE_IMPORTS ? [group] : group.map((step) => [step]))
      cards.push({ steps: shared, column: 0, row: 0 });
  for (const step of steps) {
    const column = step.operation === IMPORT ? 0 : 1 + Math.max(...inputsOf(step).map((id) => columnOf.get(id)!));
    columnOf.set(step.id, column);
    if (column) cards.push({ steps: [step], column, row: 0 });
  }
  const heights: number[] = [];
  for (const { column } of cards) heights[column] = (heights[column] ?? 0) + 1;
  const tallest = Math.max(...heights);
  const next = heights.map((height) => (tallest - height) / 2);
  for (const card of cards) card.row = next[card.column]++;
  return cards;
}

const inputsOf = ({ inputs }: Step) =>
  Object.values(inputs)
    .flat()
    .map((ref: DataRef) => ref.step);

/** Leave out inputs that another input already depends on. Their lines would only repeat the
 * order of the steps. */
function directInputs(record: readonly Step[], step: Step): number[] {
  const used = [...new Set(inputsOf(step))];
  const earlier = new Set(used.flatMap((id) => lineage(record, id).filter((other) => other.id !== id)));
  return used.filter((id) => !earlier.has(record[id]));
}

const corner = ({ column, row }: Card) => ({
  x: MARGIN + column * (CARD_WIDTH + GAP_X),
  y: MARGIN + row * (CARD_HEIGHT + GAP_Y),
});

function connect(from: Card, to: Card): SVGPathElement {
  const start = corner(from);
  const end = corner(to);
  const x = start.x + CARD_WIDTH;
  const y = start.y + CARD_HEIGHT / 2;
  const v = end.y + CARD_HEIGHT / 2;
  const bend = Math.max(GAP_X / 2, (end.x - x) / 2);
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('d', `M${x} ${y} C${x + bend} ${y} ${end.x - bend} ${v} ${end.x} ${v} m-6 -4 l6 4 -6 4`);
  return path;
}
