/**
 * @module Gallery
 * Shows the pictures of the versions, newest first.
 */
import type { HistoryDescription, Version } from '@vistrails/dataflow';
import { create } from './elements.ts';

export interface GalleryOptions {
  detailOf(version: Version): string;
  select(id: number): void;
  isShown(version: Version): boolean;
  /** The version that the current one is compared with. */
  other?: number;
}

export function drawGallery(
  container: HTMLElement,
  { versions, current, preferred }: HistoryDescription,
  { detailOf, select, isShown, other }: GalleryOptions,
): void {
  const cards = [...versions]
    .reverse()
    .filter(isShown)
    .map((version) => {
      const { id, label, note, picture } = version;
      const card = create(
        'button',
        { type: 'button', title: note ?? label, onclick: () => select(id) },
        picture ? create('img', { src: picture, alt: '' }) : create('span', { className: 'pv-no-picture' }),
        create('b', {}, (id === preferred ? '★ ' : '') + label),
        create('small', {}, detailOf(version)),
      );
      card.classList.toggle('pv-other', id === other);
      card.setAttribute('aria-current', String(id === current));
      return card;
    });
  container.replaceChildren(
    create('div', { className: 'pv-gallery' }, ...(cards.length ? cards : [create('small', {}, 'No versions found')])),
  );
}
