/**
 * @module DataflowView
 * Shows the pipeline of a session, and the settings and the result of the module that the user
 * selects. Groups open and close only here, and the versions stay as they are.
 */
import { statusOf, stepOf, type Pipeline, type Steps } from '@vistrails/dataflow';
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
  private selected: string | undefined;
  private isLocked = false;
  /** Groups that the user opened or closed, whatever the pipeline says. */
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
    this.graph.draw(pipeline, statusOf(pipeline, this.actions.steps), this.selected);
    this.describe(pipeline);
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
    // A group has no result of its own.
    this.actions.select?.(this.pipeline!.findGroup(name) ? undefined : name);
  }

  private isOpen(group: string): boolean {
    return this.opened.get(group) ?? !!this.pipeline!.findGroup(group)!.isOpen;
  }

  private titleOf(module: string): string {
    return this.actions.title?.(module) ?? titleOf(this.pipeline!, module);
  }

  private linesOf(module: string): string[] {
    return this.actions.lines?.(module) ?? linesOf(this.pipeline!, module);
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
    const record = JSON.stringify(step ?? pipeline.find(selected), null, 2);
    this.details.replaceChildren(
      create('b', {}, this.titleOf(selected)),
      create('ul', {}, ...this.linesOf(selected).map((line) => create('li', {}, line))),
      create('details', {}, create('summary', {}, 'Full record'), create('pre', {}, record)),
    );
    if (!actions.canRemove?.(selected)) return;
    const remove = create('button', { type: 'button', className: 'pv-remove', disabled: this.isLocked }, 'Remove');
    remove.onclick = () => actions.remove?.(selected);
    this.details.append(remove);
  }
}
