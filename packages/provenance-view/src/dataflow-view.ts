/**
 * @module DataflowView
 * Shows the pipeline of a session, and the settings and the result of the module that the user
 * selects. Groups and composites open and close only here, and the versions stay as they are.
 */
import { statusOf, stepOf, type ModuleRun, type Pipeline, type Steps } from '@vistrails/dataflow';
import { dateText, durationText } from './dates.ts';
import { create } from './elements.ts';
import { PipelineGraph } from './pipeline-graph.ts';
import { groupText, linesOf, titleOf } from './words.ts';

/** How the app describes modules, and what it can do with them. Titles are those of the module types by default. */
export interface DataflowActions {
  /** Everything that ran. */
  steps: Steps;
  title?(module: string): string;
  /** Settings and sizes, one per line. The first ones are also on the card. Without this, all parameters. */
  lines?(module: string): string[];
  /** Show the result of a module, or the end of the pipeline again. */
  select?(module: string | undefined): void;
  /** Without this, modules cannot be removed. */
  canRemove?: (module: string) => boolean;
  remove?: (module: string) => void;
}

/** Lines on a card. */
const CARD_LINES = 2;

export class DataflowView {
  /** Describes the selected module. */
  readonly details = create('div', { className: 'pv-module' });
  private readonly graph: PipelineGraph;
  private readonly actions: DataflowActions;
  private pipeline: Pipeline | undefined;
  /** The same one, with groups in the place of composites that are open. */
  private shown: Pipeline | undefined;
  private selected: string | undefined;
  private isLocked = false;
  /** Groups and composites that the user opened or closed, whatever the pipeline says. */
  private readonly opened = new Map<string, boolean>();

  constructor(container: HTMLElement, actions: DataflowActions) {
    this.actions = actions;
    this.graph = new PipelineGraph(container, {
      title: (module) => this.titleOf(module),
      detail: (module) => this.linesOf(module).slice(0, CARD_LINES).join(' · '),
      select: (name) => this.select(name),
      isOpen: (group) => this.isOpen(group),
      toggle: (group) => {
        this.opened.set(group, !this.isOpen(group));
        this.draw(this.pipeline!, this.isLocked);
      },
    });
  }

  draw(pipeline: Pipeline, isLocked: boolean): void {
    // The app shows the end of a pipeline that changed, so no module is selected any more.
    if (pipeline !== this.pipeline) this.selected = undefined;
    this.pipeline = pipeline;
    this.isLocked = isLocked;
    this.shown = this.openComposites(pipeline);
    // A module inside a composite that closed is not there any more.
    const { selected, shown } = this;
    if (selected !== undefined && !shown.find(selected) && !shown.findGroup(selected)) this.leave();
    this.graph.draw(this.shown, statusOf(this.shown, this.actions.steps), this.selected);
    this.describe(this.shown);
  }

  private openComposites(pipeline: Pipeline): Pipeline {
    const next = pipeline.modules.find(({ name }) => pipeline.typeOf(name).inside && this.opened.get(name));
    // There can be others inside.
    return next ? this.openComposites(pipeline.expand(next.name)) : pipeline;
  }

  /** Return to the end of the pipeline. */
  leave(): void {
    if (this.selected === undefined) return;
    this.selected = undefined;
    this.actions.select?.(undefined);
  }

  private select(name: string): void {
    this.selected = name;
    this.draw(this.pipeline!, this.isLocked);
    // A group or a composite has no result of its own.
    const { shown } = this;
    this.actions.select?.(shown!.findGroup(name) || shown!.typeOf(name).inside ? undefined : name);
  }

  private isOpen(group: string): boolean {
    return this.opened.get(group) ?? !!this.shown!.findGroup(group)?.isOpen;
  }

  private titleOf(module: string): string {
    return this.actions.title?.(module) ?? titleOf(this.shown!, module);
  }

  private linesOf(module: string): string[] {
    return this.actions.lines?.(module) ?? linesOf(this.shown!, module);
  }

  private describe(pipeline: Pipeline): void {
    const { selected, actions } = this;
    if (selected === undefined) {
      this.details.replaceChildren('Select a module to see its result.');
      return;
    }
    const group = pipeline.findGroup(selected);
    if (group) {
      const titles = group.members.map((member) =>
        pipeline.findGroup(member) ? titleOf(pipeline, member) : this.titleOf(member),
      );
      this.details.replaceChildren(
        create('b', {}, titleOf(pipeline, selected)),
        create('p', {}, `A group of ${groupText(pipeline, selected)}`),
        create('ul', {}, ...titles.map((title) => create('li', {}, title))),
      );
      return;
    }
    const step = stepOf(pipeline, actions.steps, selected);
    const { inside } = pipeline.typeOf(selected);
    const record = JSON.stringify(step ?? pipeline.find(selected), null, 2);
    this.details.replaceChildren(
      create('b', {}, this.titleOf(selected)),
      ...(inside ? [create('p', {}, `Made of ${groupText(pipeline, selected)}`)] : []),
      create('ul', {}, ...this.linesOf(selected).map((line) => create('li', {}, line))),
      ...(step?.end ? [create('p', {}, ranText(step))] : []),
      create('details', {}, create('summary', {}, 'Full record'), create('pre', {}, record)),
    );
    // What is inside an open composite belongs to it.
    if (!this.pipeline!.find(selected) || !actions.canRemove?.(selected)) return;
    const remove = create('button', { type: 'button', className: 'pv-remove', disabled: this.isLocked }, 'Remove');
    remove.onclick = () => actions.remove?.(selected);
    this.details.append(remove);
  }
}

/** When a module ran, and how long that took. */
function ranText({ start, end }: ModuleRun): string {
  const when = new Date(end!);
  const duration = start ? ` · ${durationText(when.getTime() - Date.parse(start))}` : '';
  return `Ran ${dateText({ when })}${duration}`;
}
