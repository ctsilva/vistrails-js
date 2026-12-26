/**
 * @module ComparisonView
 * Shows two versions next to each other, and what differs. The one on the right is the current version, which the app
 * shows as well.
 */
import type { Pipeline, Steps, Version } from '@vistrails/dataflow';
import { listDifferences, type Difference } from './differences.ts';
import { create } from './elements.ts';

/** A version, and what the panel knows about it. */
export interface Side {
  version: Version;
  pipeline: Pipeline;
  detail: string;
}

export interface ComparisonActions {
  /** Go to the version on the left, and compare it with this one. */
  swap(): void;
  end(): void;
}

export class ComparisonView {
  readonly element = create('div', { className: 'pv-comparison' });
  private readonly sides = create('div', { className: 'pv-sides' });
  private readonly list = create('ul');
  private readonly message = create('p', { role: 'status' });
  private readonly swap: HTMLButtonElement;

  constructor(actions: ComparisonActions) {
    this.swap = create('button', { type: 'button', onclick: () => actions.swap() }, 'Swap');
    this.swap.title = 'Go to the version on the left';
    const done = create('button', { type: 'button', onclick: () => actions.end() }, 'Done');
    this.element.append(this.sides, this.message, this.list, create('div', { className: 'pv-marks' }, this.swap, done));
  }

  /** @param other - Undefined until the user has chosen one. */
  draw(other: Side | undefined, current: Side, steps: Steps | undefined, canSwap: boolean): void {
    this.swap.disabled = !other || !canSwap;
    const hasPictures = !!(other?.version.annotations.picture || current.version.annotations.picture);
    this.sides.replaceChildren(createSide(other, hasPictures), createSide(current, hasPictures));
    const differences = other ? listDifferences(other.pipeline, current.pipeline, steps) : [];
    this.list.replaceChildren(...differences.map(createItem));
    this.list.hidden = !differences.length;
    this.message.textContent = other
      ? summaryOf(differences, current.pipeline.computesLike(other.pipeline))
      : 'Click another version to compare it with this one.';
    this.message.hidden = !this.message.textContent;
  }
}

function summaryOf(differences: readonly Difference[], computesSame: boolean): string {
  if (!differences.length) return 'Both have the same modules and settings.';
  return computesSame ? 'Both compute the same. Only this looks different:' : '';
}

function createSide(side: Side | undefined, hasPictures: boolean): HTMLElement {
  const { label = '?', annotations } = side?.version ?? {};
  const picture = annotations?.picture;
  const image = picture
    ? create('img', { src: picture, alt: `Picture of ${label}` })
    : create('span', { className: 'pv-no-picture' });
  return create(
    'div',
    { title: label },
    ...(hasPictures ? [image] : []),
    create('b', {}, label),
    create('small', {}, side?.detail ?? ''),
  );
}

function createItem({ title, kind, lines }: Difference): HTMLElement {
  const texts = { changed: lines, added: ['only on the right'], removed: ['only on the left'] }[kind];
  return create('li', {}, create('b', {}, title), ...texts.map((text) => create('span', {}, text)));
}
