/**
 * @module ProvenancePanel
 * The panel with everything about the provenance of an app: its versions, as a tree or a gallery, and the dataflow of the
 * current one, if there is a pipeline.
 *
 * It shows a `History`, or a `Session`, and redraws itself when that changes. Selecting a version can mean loading data, so the
 * app does that, and it also decides what happens after a preview is accepted or rejected.
 */
import type { Session } from '@vistrails/dataflow';
import { isHidden, type History } from '@vistrails/history';
import { ComparisonView, type Compared } from './comparison-view.ts';
import { DataflowView, type DataflowActions } from './dataflow-view.ts';
import { listDifferences, type Difference } from './differences.ts';
import { create } from './elements.ts';
import { drawGallery } from './gallery.ts';
import { drawRuns, hasRuns } from './runs.ts';
import { findVersions } from './search.ts';
import { listStateDifferences } from './state-differences.ts';
import { VersionDetails } from './version-details.ts';
import { VersionTree } from './version-tree.ts';
import { describeChange } from './words.ts';
import { workOn, type Version, type Work } from './work.ts';
import { Zoom } from './zoom.ts';

/** How the app describes a version. */
export interface VersionText {
  /** A few words, such as the main setting. */
  detail: string;
  /** What the user did, as a sentence. */
  action: string;
}

/** Everything is optional. By default, the panel changes the history or session itself. */
export interface PanelActions {
  /** Without an `action`, the panel says what changed in the pipeline since the version before. */
  describe?(version: Version): Partial<VersionText>;
  /** What differs between two versions. By default, the panel compares their pipelines, or their states. */
  differences?(before: Version, after: Version): Difference[];
  /** Go to a version, with `session.select` or `history.go`. */
  select?(version: Version): void;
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

type View = 'tree' | 'gallery' | 'dataflow' | 'runs';

const textButton = (text: string, onclick?: () => void) => create('button', { type: 'button', onclick }, text);

const hasHidden = ({ versions }: Work) => versions.some(({ annotations }) => annotations.hidden);

export class ProvenancePanel {
  readonly element: HTMLElement;
  /** The bar at the top, for dragging the panel. */
  readonly bar: HTMLElement;
  private readonly actions: PanelActions;
  private work: Work | undefined;
  private stop: (() => void) | undefined;
  /** What the panel shows now. */
  private drawn: Pick<Work, 'revision' | 'settled'> | undefined;
  private isLocked = false;
  private isRunning = false;
  private view: View = 'tree';
  /** A click on a version then chooses the one to compare with. */
  private isComparing = false;
  private other: string | undefined;

  private readonly toggle = textButton('Versions', () => this.setOpen(!this.isOpen));
  private readonly currentName = create('span', { className: 'pv-current' });
  private readonly undo = textButton('Undo', () => this.go(this.work?.undoTarget));
  private readonly redo = textButton('Redo', () => this.go(this.work?.redoTarget));

  private readonly tabs: Record<View, HTMLButtonElement> = {
    tree: textButton('Tree', () => this.setView('tree')),
    gallery: textButton('Gallery', () => this.setView('gallery')),
    dataflow: textButton('Dataflow', () => this.setView('dataflow')),
    runs: textButton('Log', () => this.setView('runs')),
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

  /** Show another history or session, or none. */
  show(source: History | Session | undefined): void {
    this.stop?.();
    const work = source && workOn(source);
    this.work = work;
    this.stop = work?.subscribe(() => this.follow(work));
    // Without a pipeline, there is no dataflow.
    this.tabs.dataflow.hidden = !this.dataflow || !work?.settled;
    if (this.view === 'dataflow' && this.tabs.dataflow.hidden) this.view = 'tree';
    this.query.value = '';
    this.isComparing = false;
    this.other = undefined;
    this.draw();
  }

  /** Adjustments come many times per second and change nothing here. */
  private follow({ revision, settled }: Work): void {
    const { drawn } = this;
    const isSame = revision === drawn?.revision && settled === drawn.settled;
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
    this.other = isComparing ? this.work?.current.parent?.id : undefined;
    this.draw();
  }

  private swap(): void {
    const { other, work } = this;
    const version = work?.versions.find(({ id }) => id === other);
    if (!version) return;
    this.other = work!.current.id;
    this.select(version);
  }

  private go(version: Version | undefined): void {
    if (version) this.select(version);
  }

  private select(version: Version): void {
    if (this.actions.select) this.actions.select(version);
    else this.work?.select(version);
  }

  private settle(isAccepted: boolean): void {
    if (this.actions.settle) this.actions.settle(isAccepted);
    else if (isAccepted) this.work?.accept?.();
    else this.work?.reject?.();
  }

  private describe(version: Version): VersionText {
    const text = this.actions.describe?.(version);
    if (text?.action !== undefined) return { detail: '', ...text, action: text.action };
    const pipeline = this.work!.pipelineOf?.(version);
    // The name is there already, and nobody else knows what someone did.
    if (!pipeline) return { detail: '', ...text, action: '' };
    const before = version.parent ? this.work!.pipelineOf!(version.parent) : pipeline;
    return { detail: '', ...text, action: describeChange(pipeline, before) || version.label };
  }

  private differencesOf(before: Version, after: Version): Compared {
    const [old, now] = [before, after].map((version) => this.work!.pipelineOf?.(version));
    const differences =
      this.actions.differences?.(before, after) ??
      (old && now
        ? listDifferences(old, now, this.actions.dataflow?.steps)
        : listStateDifferences(before.state, after.state));
    const same = old ? 'Both have the same modules and settings.' : 'Both are the same.';
    if (!differences.length) return { differences, summary: same };
    const isOnlyLooks = !!old && !!now?.computesLike(old);
    return { differences, summary: isOnlyLooks ? 'Both compute the same. Only this looks different:' : '' };
  }

  private draw(): void {
    const { work } = this;
    this.element.hidden = !work;
    if (!work) return;
    const { isPreview, isDraft, current, revision, settled, versions } = work;
    this.drawn = { revision, settled };
    const count = versions.length - (isPreview ? 1 : 0);
    this.toggle.textContent = 'Versions · ' + count;
    this.currentName.textContent = current.label;
    this.undo.disabled = this.isLocked || !work.undoTarget;
    this.redo.disabled = this.isLocked || !work.redoTarget;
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
    this.zoom.enter(this.view === 'tree' || this.view === 'dataflow' ? this.view : undefined);
    this.drawBody(work);
    this.zoom.keepHeight();
  }

  private drawBody(work: Work): void {
    this.tabs.runs.hidden = !hasRuns(work);
    if (this.view === 'runs' && this.tabs.runs.hidden) this.view = 'tree';
    const showsDataflow = this.view === 'dataflow';
    const showsRuns = this.view === 'runs';
    for (const [view, tab] of Object.entries(this.tabs)) tab.setAttribute('aria-pressed', String(view === this.view));
    this.query.hidden = showsDataflow || showsRuns;
    this.details.element.hidden = showsDataflow || (this.isComparing && !showsRuns);
    this.comparison.element.hidden = showsDataflow || showsRuns || !this.isComparing;
    this.verify.hidden = !showsDataflow || !this.actions.verify;
    this.verify.disabled = this.isLocked || work.isDraft;
    if (this.dataflow) this.dataflow.details.hidden = !showsDataflow;
    if (showsRuns) return this.drawRuns(work);
    if (!showsDataflow) return this.drawVersions(work);
    this.hiddenLabel.hidden = true;
    this.canvas.classList.remove('pv-locked');
    this.dataflow!.draw(work.settled!, this.isLocked);
  }

  private drawRuns(work: Work): void {
    this.hiddenLabel.hidden = !hasHidden(work);
    const isLocked = this.isLocked || work.isPreview;
    this.canvas.classList.toggle('pv-locked', isLocked);
    drawRuns(this.canvas, work, {
      select: (version) => isLocked || this.select(version),
      isShown: (version) => this.showHidden.checked || !isHidden(version),
    });
    this.details.draw(work, this.describe(work.current).action);
  }

  private drawVersions(work: Work): void {
    const { versions } = work;
    this.hiddenLabel.hidden = !hasHidden(work);
    const showsHidden = this.showHidden.checked;
    const found = this.query.value.trim()
      ? findVersions(versions, this.query.value, (version) => Object.values(this.describe(version)).join(' '))
      : undefined;
    const isLocked = this.isLocked || work.isPreview;
    const { isComparing } = this;
    // Undo can lead to the other version, and one is not enough to compare.
    const other = this.other === work.current.id ? undefined : this.other;
    this.canvas.classList.toggle('pv-locked', isLocked && !isComparing);
    const options = {
      detailOf: (version: Version) => this.describe(version).detail,
      select: (version: Version) => {
        if (isComparing) {
          this.other = version.id;
          this.draw();
        } else if (!isLocked) this.select(version);
      },
      other,
    };
    // With a draft, a click on the current version goes back to it.
    const rename =
      isLocked || isComparing || work.isDraft
        ? undefined
        : (version: Version, label: string) => work.annotate(version, { label, isNamed: true });
    if (this.view === 'tree')
      this.tree.draw(work, { ...options, rename, found, showsHidden, isPreview: work.isPreview });
    else {
      const isShown = (version: Version) => (showsHidden || !isHidden(version)) && (!found || found.has(version.id));
      drawGallery(this.canvas, work, { ...options, isShown });
    }
    if (!isComparing) return this.details.draw(work, this.describe(work.current).action);
    const sideOf = (version: Version) => ({
      version,
      detail: this.describe(version).detail,
    });
    const chosen = versions.find(({ id }) => id === other);
    const compared = chosen ? this.differencesOf(chosen, work.current) : { differences: [], summary: '' };
    this.comparison.draw(chosen && sideOf(chosen), sideOf(work.current), compared, !isLocked);
  }
}
