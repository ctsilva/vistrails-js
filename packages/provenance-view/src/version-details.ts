/**
 * @module VersionDetails
 * Shows one version with its picture, name, action and note, and lets the user change them.
 */
import type { Session, Version, Versioned } from '@vistrails/dataflow';
import { create, fillField, MAX_NAME } from './elements.ts';
import { dateText } from './search.ts';

export class VersionDetails {
  readonly element: HTMLElement;
  private readonly picture = create('img', { alt: '' });
  private readonly name = create('input', { type: 'text', maxLength: MAX_NAME, ariaLabel: 'Version name' });
  private readonly action = create('p');
  private readonly origin = create('small');
  private readonly missing = create('p', { className: 'pv-missing', role: 'status' });
  private readonly note = create('textarea', {
    rows: 2,
    maxLength: 2000,
    placeholder: 'Add a note…',
    ariaLabel: 'Note on this version',
  });
  private readonly prefer = create('button', { type: 'button', className: 'pv-prefer' });
  private readonly compare = create('button', { type: 'button' }, 'Compare');
  private readonly hide = create('button', { type: 'button', className: 'pv-hide' });

  /** @param compare - Compare this version with another one. */
  constructor(compare: () => void) {
    this.compare.title = 'See what differs from another version';
    this.compare.onclick = compare;
    this.element = create(
      'div',
      { className: 'pv-details' },
      this.picture,
      create('div', {}, this.name, this.action, this.origin),
      this.missing,
      this.note,
      create('div', { className: 'pv-marks' }, this.prefer, this.compare, this.hide),
    );
  }

  /** @param action - What made this version, in words. */
  draw(session: Session<Versioned>, action: string): void {
    const { current, isPreview } = session;
    const { versions, preferred } = session.document.history;
    const { id, label, note = '', picture, parent, isHidden } = current;
    this.picture.hidden = !picture;
    if (picture) this.picture.src = picture;
    fillField(this.name, label);
    this.action.textContent = action;
    this.origin.textContent = [dateText(current), parent !== null && 'from ' + versions[parent].label]
      .filter(Boolean)
      .join(' · ');
    const { missingTypes } = session.pipelineOf(current);
    this.missing.hidden = !missingTypes.length;
    this.missing.textContent = `Not everything can run, because this app does not have ${missingTypes.join(', ')}.`;
    fillField(this.note, note);
    this.prefer.textContent = id === preferred ? '★ Preferred' : '☆ Prefer';
    this.prefer.setAttribute('aria-pressed', String(id === preferred));
    this.hide.textContent = isHidden ? 'Show again' : 'Hide';
    this.hide.title = 'Hide this version and everything made from it. Nothing is deleted.';
    this.hide.hidden = parent === null;
    this.compare.hidden = versions.length < 2;
    this.prefer.disabled = this.hide.disabled = isPreview;
    this.connect(session, current);
  }

  private connect(session: Session<Versioned>, { id, label, isHidden }: Version): void {
    this.name.oninput = () => {
      if (this.name.value.trim()) session.rename(id, this.name.value);
    };
    this.name.onblur = () => (this.name.value = session.document.history.versions[id]?.label ?? label);
    this.note.oninput = () => session.annotate(id, this.note.value);
    this.prefer.onclick = () => session.togglePreferred(id);
    this.hide.onclick = () => (isHidden ? session.reveal(id) : session.hide(id));
  }
}
