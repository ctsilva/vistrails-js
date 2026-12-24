/**
 * @module ProvenancePanel
 * The panel with the versions of a session.
 *
 * It redraws itself when the session changes. Selecting a version can mean loading data, so the
 * app does that, and it also decides what happens after a preview is accepted or rejected.
 */
import type { Session, Version, Versioned } from '@faceta/dataflow';
import { create } from './elements.ts';
import { drawGallery } from './gallery.ts';
import { findVersions } from './search.ts';
import { VersionDetails } from './version-details.ts';
import { VersionTree } from './version-tree.ts';

/** How the app describes a version. */
export interface VersionText {
  /** A few words, such as the main setting. */
  detail: string;
  /** What the user did, as a sentence. */
  action: string;
}

export interface PanelActions {
  describe(version: Version): VersionText;
  /** Go to a version, with `session.select`. */
  select(id: number): void;
  /** Accept or reject the preview. */
  settle(isAccepted: boolean): void;
  /** Show the version before the preview, or the preview again. Without this, there is no such
   * button. */
  compare?: (showsBefore: boolean) => void;
}

type View = 'tree' | 'gallery';

const textButton = (text: string, onclick?: () => void) => create('button', { type: 'button', onclick }, text);

export class ProvenancePanel {
  readonly element: HTMLElement;
  /** The bar at the top, for dragging the panel. */
  readonly bar: HTMLElement;
  private readonly actions: PanelActions;
  private session: Session<Versioned> | undefined;
  private stop: (() => void) | undefined;
  private isLocked = false;
  private view: View = 'tree';

  private readonly toggle = textButton('Versions', () => this.setOpen(!this.isOpen));
  private readonly currentName = create('span', { className: 'pv-current' });
  private readonly undo = textButton('Undo', () => this.go(this.session?.undoTarget));
  private readonly redo = textButton('Redo', () => this.go(this.session?.redoTarget));

  private readonly tabs: Record<View, HTMLButtonElement> = {
    tree: textButton('Tree', () => this.setView('tree')),
    gallery: textButton('Gallery', () => this.setView('gallery')),
  };
  private readonly query = create('input', {
    type: 'search',
    placeholder: 'Search versions',
    ariaLabel: 'Search versions',
  });
  private readonly showHidden = create('input', { type: 'checkbox' });
  private readonly hiddenLabel = create('label', { className: 'pv-show-hidden' }, this.showHidden, 'Hidden');
  private readonly canvas = create('div', { className: 'pv-view' });
  private readonly tree = new VersionTree(this.canvas);
  private readonly details = new VersionDetails();
  private readonly body: HTMLElement;

  private readonly previewName = create('span', { role: 'status' });
  private readonly before = textButton('Before', () => this.setBefore(this.before.ariaPressed !== 'true'));
  private readonly preview: HTMLElement;

  constructor(actions: PanelActions) {
    this.actions = actions;
    this.toggle.className = 'pv-toggle';
    this.bar = create('div', { className: 'pv-bar' }, this.toggle, this.currentName, this.undo, this.redo);
    this.body = create(
      'div',
      { className: 'pv-body', hidden: true },
      create('div', { className: 'pv-tools' }, this.tabs.tree, this.tabs.gallery, this.query, this.hiddenLabel),
      this.canvas,
      this.details.element,
    );
    const accept = textButton('Accept', () => this.actions.settle(true));
    accept.className = 'pv-accept';
    const reject = textButton('Reject', () => this.actions.settle(false));
    reject.className = 'pv-reject';
    this.before.className = 'pv-before';
    this.before.hidden = !actions.compare;
    this.preview = create(
      'div',
      { className: 'pv-preview', hidden: true },
      this.previewName,
      this.before,
      reject,
      accept,
    );
    this.element = create('div', { className: 'pv-panel' }, this.bar, this.body, this.preview);
    this.query.oninput = this.showHidden.onchange = () => this.draw();
    this.setOpen(false);
  }

  /** Show another session, or none. */
  show(session: Session<Versioned> | undefined): void {
    this.stop?.();
    this.session = session;
    this.stop = session?.subscribe(() => this.draw());
    this.query.value = '';
    this.draw();
  }

  /** Ignore clicks on versions, for example during a computation. */
  setLocked(isLocked: boolean): void {
    this.isLocked = isLocked;
    this.draw();
  }

  get isOpen(): boolean {
    return !this.body.hidden;
  }

  setOpen(isOpen: boolean): void {
    this.body.hidden = !isOpen;
    this.toggle.setAttribute('aria-expanded', String(isOpen));
    this.draw();
  }

  private setView(view: View): void {
    this.view = view;
    this.draw();
  }

  private setBefore(showsBefore: boolean): void {
    this.before.ariaPressed = String(showsBefore);
    this.actions.compare?.(showsBefore);
  }

  private go(id: number | null | undefined): void {
    if (typeof id === 'number') this.actions.select(id);
  }

  private draw(): void {
    const { session } = this;
    this.element.hidden = !session;
    if (!session) return;
    const { isPreview, current, document } = session;
    const count = document.history.versions.length - (isPreview ? 1 : 0);
    this.toggle.textContent = 'Versions · ' + count;
    this.currentName.textContent = current.label;
    this.undo.disabled = this.isLocked || session.undoTarget === null;
    this.redo.disabled = this.isLocked || session.redoTarget === null;
    this.preview.hidden = !isPreview;
    this.previewName.textContent = 'Preview · ' + current.label;
    if (!isPreview) this.before.ariaPressed = 'false';
    if (this.isOpen) this.drawBody(session);
  }

  private drawBody(session: Session<Versioned>): void {
    const { history } = session.document;
    const { describe, select } = this.actions;
    for (const [view, tab] of Object.entries(this.tabs)) tab.setAttribute('aria-pressed', String(view === this.view));
    this.hiddenLabel.hidden = !history.versions.some(({ isHidden }) => isHidden);
    const showsHidden = this.showHidden.checked;
    const found = this.query.value.trim()
      ? findVersions(history.versions, this.query.value, (version) => Object.values(describe(version)).join(' '))
      : undefined;
    const isLocked = this.isLocked || session.isPreview;
    this.canvas.classList.toggle('pv-locked', isLocked);
    const options = {
      detailOf: (version: Version) => describe(version).detail,
      select: (id: number) => {
        if (!isLocked) select(id);
      },
    };
    if (this.view === 'tree') this.tree.draw(history, { ...options, found, showsHidden, isPreview: session.isPreview });
    else {
      const isHidden = (version: Version): boolean =>
        !!version.isHidden || (version.parent !== null && isHidden(history.versions[version.parent]));
      const isShown = (version: Version) => (showsHidden || !isHidden(version)) && (!found || found.has(version.id));
      drawGallery(this.canvas, history, { ...options, isShown });
    }
    this.details.draw(session, describe(session.current).action);
  }
}
