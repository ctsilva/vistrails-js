/**
 * @module FrameView
 * An open group on the canvas: a frame around its modules, with its title and a button that closes it.
 */
import { create } from './elements.ts';

export class FrameView {
  readonly element: HTMLElement;
  private readonly title = create('b', { className: 'vt-title' });
  private readonly close = create('button', { type: 'button', className: 'vt-toggle' }, '−');

  constructor(name: string) {
    this.element = create('div', { className: 'vt-frame', tabIndex: 0 }, this.title, this.close);
    this.element.dataset.group = name;
    this.element.setAttribute('role', 'group');
  }

  update(title: string, isSelected: boolean): void {
    this.title.textContent = title;
    this.close.title = this.close.ariaLabel = `Close ${title}`;
    this.element.setAttribute('aria-label', `${title}, open group`);
    this.element.toggleAttribute('data-selected', isSelected);
  }
}
