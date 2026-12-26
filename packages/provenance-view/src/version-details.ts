/**
 * @module VersionDetails
 * Shows one version with its picture, name, action and note, and lets the user change them.
 */
import { dateText } from './dates.ts';
import { create, fillField, MAX_NAME } from './elements.ts';
import type { Version, Work } from './work.ts';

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

  /** @param action - What made this version, in words. It can be empty. */
  draw(work: Work, action: string): void {
    const { current, isPreview, versions, preferred } = work;
    const { id, label, note, parent, who, annotations } = current;
    const { picture, hidden: isHidden } = annotations;
    const isPreferred = id === preferred?.id;
    this.picture.hidden = !picture;
    if (picture) this.picture.src = picture;
    fillField(this.name, label);
    this.action.textContent = action;
    this.action.hidden = !action;
    this.origin.textContent = [who, dateText(current), parent && 'from ' + parent.label].filter(Boolean).join(' · ');
    const missingTypes = work.pipelineOf?.(current).missingTypes ?? [];
    this.missing.hidden = !missingTypes.length;
    this.missing.textContent = `Not everything can run, because this app does not have ${missingTypes.join(', ')}.`;
    fillField(this.note, note);
    this.prefer.textContent = isPreferred ? '★ Preferred' : '☆ Prefer';
    this.prefer.setAttribute('aria-pressed', String(isPreferred));
    this.hide.textContent = isHidden ? 'Show again' : 'Hide';
    this.hide.title = 'Hide this version and everything made from it. Nothing is deleted.';
    this.hide.hidden = !parent;
    this.compare.hidden = versions.length < 2;
    this.prefer.disabled = this.hide.disabled = isPreview;
    this.connect(work, current);
  }

  private connect(work: Work, version: Version): void {
    this.name.oninput = () => {
      if (this.name.value.trim()) work.annotate(version, { label: this.name.value, isNamed: true });
    };
    this.name.onblur = () =>
      (this.name.value = work.versions.find(({ id }) => id === version.id)?.label ?? version.label);
    this.note.oninput = () => work.annotate(version, { note: this.note.value });
    this.prefer.onclick = () => work.annotate(version, { preferred: version.id !== work.preferred?.id });
    this.hide.onclick = () => work.annotate(version, { hidden: !version.annotations.hidden });
  }
}
