/**
 * @module Gallery
 * Shows the pictures of the versions, newest first.
 */
import type { Session, Version } from '@vistrails/dataflow';
import { oldestFirst } from './dates.ts';
import { create } from './elements.ts';

export interface GalleryOptions {
  detailOf(version: Version): string;
  select(version: Version): void;
  isShown(version: Version): boolean;
  /** The version that the current one is compared with. */
  other?: string;
}

export function drawGallery(
  container: HTMLElement,
  { versions, current, preferred }: Pick<Session, 'versions' | 'current' | 'preferred'>,
  { detailOf, select, isShown, other }: GalleryOptions,
): void {
  const cards = oldestFirst(versions)
    .reverse()
    .filter(isShown)
    .map((version) => {
      const { id, label, note, annotations } = version;
      const { picture } = annotations;
      const card = create(
        'button',
        { type: 'button', title: note || label, onclick: () => select(version) },
        picture ? create('img', { src: picture, alt: '' }) : create('span', { className: 'pv-no-picture' }),
        create('b', {}, (id === preferred?.id ? '★ ' : '') + label),
        create('small', {}, detailOf(version)),
      );
      card.classList.toggle('pv-other', id === other);
      card.setAttribute('aria-current', String(id === current.id));
      return card;
    });
  container.replaceChildren(
    create('div', { className: 'pv-gallery' }, ...(cards.length ? cards : [create('small', {}, 'No versions found')])),
  );
}
