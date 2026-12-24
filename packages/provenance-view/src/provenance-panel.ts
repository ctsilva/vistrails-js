/**
 * @module ProvenancePanel
 * The panel with everything about the provenance of a session: its versions, as a tree or a gallery,
 * and the dataflow of the current one.
 *
 * It redraws itself when the session changes. Selecting a version can mean loading data, so the
 * app does that, and it also decides what happens after a preview is accepted or rejected.
 */
import type { Session, Version, Versioned } from '@vistrails/dataflow';
import { ComparisonView } from './comparison-view.ts';
import { DataflowView, type DataflowActions } from './dataflow-view.ts';
import { create } from './elements.ts';
import { drawGallery } from './gallery.ts';
import { findVersions } from './search.ts';
import { VersionDetails } from './version-details.ts';
import { VersionTree } from './version-tree.ts';
import { Zoom } from './zoom.ts';
import { describeChange } from './words.ts';

/** How the app describes a version. */
export interface VersionText {
  /** A few words, such as the main setting. */
  detail: string;
  /** What the user did, as a sentence. */
  action: string;
}

/** Everything is optional. By default, the panel changes the session itself. */
export interface PanelActions {
  /** Without an `action`, the panel says what changed since the version before. */
  describe?(version: Version): Partial<VersionText>;
  /** Go to a version, with `session.select`. */
  select?(id: number): void;
  /** Accept or reject the preview. Rejecting also discards a draft. */
  settle?(isAccepted: boolean): void;
  /** Run the draft. The user asks for this, because it can take long. Without this, there is no such button. */
  run?: () => void;
  /** Show the version before the preview, or the preview again. Without this, there is no such
   * button. */
  compare?: (showsBefore: boolean) => void;
  /** Without this, there is no dataflow tab. */
  dataflow?: DataflowActions;
  /** Run everything again, and compare the results with the record. */
  verify?: () => void;
}

type View = 'tree' | 'gallery' | 'dataflow';

const textButton = (text: string, onclick?: () => void) => create('button', { type: 'button', onclick }, text);

export class ProvenancePanel {
  readonly element: HTMLElement;
  /** The bar at the top, for dragging the panel. */
  readonly bar: HTMLElement;
  private readonly actions: PanelActions;
  private session: Session<Versioned> | undefined;
  private stop: (() => void) | undefined;
  /** What the panel shows of the session. */
  private drawn: Pick<Session<Versioned>, 'document' | 'settled' | 'isPreview'> | undefined;
  private isLocked = false;
  private isRunning = false;
  private view: View = 'tree';
  /** A click on a version then chooses the one to compare with. */
  private isComparing = false;
  private other: number | undefined;

  private readonly toggle = textButton('Versions', () => this.setOpen(!this.isOpen));
  private readonly currentName = create('span', { className: 'pv-current' });
  private readonly undo = textButton('Undo', () => this.go(this.session?.undoTarget));
  private readonly redo = textButton('Redo', () => this.go(this.session?.redoTarget));

  private readonly tabs: Record<View, HTMLButtonElement> = {
    tree: textButton('Tree', () => this.setView('tree')),
    gallery: textButton('Gallery', () => this.setView('gallery')),
    dataflow: textButton('Dataflow', () => this.setView('dataflow')),
  };
  private readonly query = create('input', {
    type: 'search',
    placeholder: 'Search versions',
    ariaLabel: 'Search versions',
  });
  private readonly showHidden = create('input', { type: 'checkbox' });
  private readonly hiddenLabel = create('label', { className: 'pv-show-hidden' }, this.showHidden, 'Hidden');
  private readonly verify = textButton('Recompute', () => this.actions.verify?.());
  private readonly canvas = create('div', { className: 'pv-view' });
  private readonly zoom = new Zoom(this.canvas);
  private readonly tree = new VersionTree(this.canvas);
  private readonly details = new VersionDetails(() => this.compare(true));
  private readonly comparison = new ComparisonView({ swap: () => this.swap(), end: () => this.compare(false) });
  private readonly dataflow: DataflowView | undefined;
  private readonly body: HTMLElement;

  private readonly previewName = create('span', { role: 'status' });
  private readonly before = textButton('Before', () => this.setBefore(this.before.ariaPressed !== 'true'));
  private readonly runDraft = textButton('Run', () => this.actions.run?.());
  private readonly reject = textButton('Reject', () => this.settle(false));
  private readonly accept = textButton('Accept', () => this.settle(true));
  private readonly preview: HTMLElement;

  constructor(actions: PanelActions = {}) {
    this.actions = actions;
    this.dataflow = actions.dataflow && new DataflowView(this.canvas, actions.dataflow);
    this.tabs.dataflow.hidden = !this.dataflow;
    this.verify.className = 'pv-verify';
    this.verify.title = 'Run every module again without stored results, and compare';
    this.toggle.className = 'pv-toggle';
    this.bar = create('div', { className: 'pv-bar' }, this.toggle, this.currentName, this.undo, this.redo);
    this.body = create(
      'div',
      { className: 'pv-body', hidden: true },
      create('div', { className: 'pv-tools' }, ...Object.values(this.tabs), this.query, this.hiddenLabel, this.verify),
      this.zoom.element,
      this.details.element,
      this.comparison.element,
      ...(this.dataflow ? [this.dataflow.details] : []),
    );
    this.accept.className = 'pv-accept';
    this.reject.className = 'pv-reject';
    this.runDraft.className = 'pv-accept pv-run';
    this.before.className = 'pv-before';
    this.preview = create(
      'div',
      { className: 'pv-preview', hidden: true },
      this.previewName,
      this.before,
      this.reject,
      this.runDraft,
      this.accept,
    );
    this.element = create('div', { className: 'pv-panel' }, this.bar, this.body, this.preview);
    this.query.oninput = this.showHidden.onchange = () => this.draw();
    this.setOpen(false);
  }

  /** Show another session, or none. */
  show(session: Session<Versioned> | undefined): void {
    this.stop?.();
    this.session = session;
    this.stop = session?.subscribe(() => this.follow(session));
    this.query.value = '';
    this.isComparing = false;
    this.other = undefined;
    this.draw();
  }

  /** Adjustments come many times per second and change nothing here. */
  private follow({ document, settled, isPreview }: Session<Versioned>): void {
    const { drawn } = this;
    const isSame = document === drawn?.document && settled === drawn.settled && isPreview === drawn.isPreview;
    if (!isSame) this.draw();
  }

  /** Ignore clicks on versions, for example during a computation. */
  setLocked(isLocked: boolean): void {
    this.isLocked = isLocked;
    this.draw();
  }

  /** Say that the draft is running, so there is nothing to start. */
  setRunning(isRunning: boolean): void {
    this.isRunning = isRunning;
    this.draw();
  }

  get isOpen(): boolean {
    return !this.body.hidden;
  }

  setOpen(isOpen: boolean): void {
    this.body.hidden = !isOpen;
    this.toggle.setAttribute('aria-expanded', String(isOpen));
    if (!isOpen) this.dataflow?.leave();
    this.draw();
  }

  private setView(view: View): void {
    if (view !== 'dataflow') this.dataflow?.leave();
    this.view = view;
    this.draw();
  }

  private setBefore(showsBefore: boolean): void {
    this.before.ariaPressed = String(showsBefore);
    this.actions.compare?.(showsBefore);
  }

  /** Start with the version that this one was made from. */
  private compare(isComparing: boolean): void {
    this.isComparing = isComparing;
    this.other = isComparing ? (this.session?.current.parent ?? undefined) : undefined;
    this.draw();
  }

  private swap(): void {
    const { other, session } = this;
    if (other === undefined || !session) return;
    this.other = session.current.id;
    this.select(other);
  }

  private go(id: number | null | undefined): void {
    if (typeof id === 'number') this.select(id);
  }

  private select(id: number): void {
    if (this.actions.select) this.actions.select(id);
    else this.session?.select(id);
  }

  private settle(isAccepted: boolean): void {
    if (this.actions.settle) this.actions.settle(isAccepted);
    else if (isAccepted) this.session?.accept();
    else this.session?.reject();
  }

  private describe(version: Version): VersionText {
    const text = this.actions.describe?.(version);
    if (text?.action !== undefined) return { detail: '', ...text, action: text.action };
    const { session } = this;
    const before = session!.document.history.versions[version.parent ?? version.id];
    const change = describeChange(session!.pipelineOf(version), session!.pipelineOf(before));
    return { detail: '', ...text, action: change || version.label };
  }

  private draw(): void {
    const { session } = this;
    this.element.hidden = !session;
    if (!session) return;
    const { isPreview, isDraft, current, document, settled } = session;
    this.drawn = { document, settled, isPreview };
    const count = document.history.versions.length - (isPreview ? 1 : 0);
    this.toggle.textContent = 'Versions · ' + count;
    this.currentName.textContent = current.label;
    this.undo.disabled = this.isLocked || session.undoTarget === null;
    this.redo.disabled = this.isLocked || session.redoTarget === null;
    this.preview.hidden = !isPreview && !isDraft;
    const draftText = this.isRunning ? 'Running…' : 'Changed · Needs to run';
    this.previewName.textContent = isPreview ? 'Preview · ' + current.label : draftText;
    this.reject.textContent = isPreview ? 'Reject' : 'Discard';
    this.reject.hidden = isDraft && this.isRunning;
    this.before.hidden = !isPreview || !this.actions.compare;
    this.accept.hidden = !isPreview;
    this.runDraft.hidden = !isDraft || this.isRunning || !this.actions.run;
    for (const button of [this.before, this.reject, this.accept, this.runDraft]) button.disabled = this.isLocked;
    if (!isPreview) this.before.ariaPressed = 'false';
    if (!this.isOpen) return;
    this.zoom.enter(this.view === 'gallery' ? undefined : this.view);
    this.drawBody(session);
    this.zoom.keepHeight();
  }

  private drawBody(session: Session<Versioned>): void {
    const showsDataflow = this.view === 'dataflow';
    for (const [view, tab] of Object.entries(this.tabs)) tab.setAttribute('aria-pressed', String(view === this.view));
    this.query.hidden = showsDataflow;
    this.details.element.hidden = showsDataflow || this.isComparing;
    this.comparison.element.hidden = showsDataflow || !this.isComparing;
    this.verify.hidden = !showsDataflow || !this.actions.verify;
    this.verify.disabled = this.isLocked || session.isDraft;
    if (this.dataflow) this.dataflow.details.hidden = !showsDataflow;
    if (!showsDataflow) return this.drawVersions(session);
    this.hiddenLabel.hidden = true;
    this.canvas.classList.remove('pv-locked');
    this.dataflow!.draw(session.settled, this.isLocked);
  }

  private drawVersions(session: Session<Versioned>): void {
    const { history } = session.document;
    this.hiddenLabel.hidden = !history.versions.some(({ isHidden }) => isHidden);
    const showsHidden = this.showHidden.checked;
    const found = this.query.value.trim()
      ? findVersions(history.versions, this.query.value, (version) => Object.values(this.describe(version)).join(' '))
      : undefined;
    const isLocked = this.isLocked || session.isPreview;
    const { isComparing } = this;
    // Undo can lead to the other version, and one is not enough to compare.
    const other = this.other === session.current.id ? undefined : this.other;
    this.canvas.classList.toggle('pv-locked', isLocked && !isComparing);
    const options = {
      detailOf: (version: Version) => this.describe(version).detail,
      select: (id: number) => {
        if (isComparing) {
          this.other = id;
          this.draw();
        } else if (!isLocked) this.select(id);
      },
      other,
    };
    // With a draft, a click on the current version goes back to it.
    const rename =
      isLocked || isComparing || session.isDraft ? undefined : (id: number, label: string) => session.rename(id, label);
    if (this.view === 'tree')
      this.tree.draw(history, { ...options, rename, found, showsHidden, isPreview: session.isPreview });
    else {
      const isHidden = (version: Version): boolean =>
        !!version.isHidden || (version.parent !== null && isHidden(history.versions[version.parent]));
      const isShown = (version: Version) => (showsHidden || !isHidden(version)) && (!found || found.has(version.id));
      drawGallery(this.canvas, history, { ...options, isShown });
    }
    if (!isComparing) return this.details.draw(session, this.describe(session.current).action);
    const sideOf = (version: Version) => ({
      version,
      pipeline: session.pipelineOf(version),
      detail: this.describe(version).detail,
    });
    const chosen = other === undefined ? undefined : sideOf(history.versions[other]);
    this.comparison.draw(chosen, sideOf(session.current), this.actions.dataflow?.steps, !isLocked);
  }
}
