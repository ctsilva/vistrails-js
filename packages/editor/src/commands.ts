/**
 * @module Commands
 * What the user can do with the modules and groups that are selected, by key or by button.
 */
import type { App } from '@vistrails/app';
import type { Pipeline } from '@vistrails/dataflow';
import { titleOf } from '@vistrails/provenance-view';
import type { Canvas } from './canvas.ts';
import { fragmentOf, insertFragment, parseFragment } from './clipboard.ts';
import { freeName } from './connections.ts';
import { selectionOf } from './selection.ts';

/** Names of modules that the user made start with this. */
const OWN_PACKAGE = 'own.';

/** Letters and digits of any language, because titles can have others. */
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'module';

export class Commands {
  private readonly app: App;
  private readonly canvas: Canvas;
  private readonly edit: (pipeline: Pipeline) => void;
  private readonly tell: (message: string) => void;

  constructor(app: App, canvas: Canvas, edit: (pipeline: Pipeline) => void, tell: (message: string) => void) {
    this.app = app;
    this.canvas = canvas;
    this.edit = edit;
    this.tell = tell;
  }

  /** Make a closed group. */
  group(names: readonly string[]): void {
    if (names.length < 2) return this.tell('Select several modules first, with Shift');
    const { pipeline } = this.app;
    const name = freeName('group', new Set([...pipeline.modules, ...pipeline.groups].map((each) => each.name)));
    const title = `Group${name.slice('group'.length) && ` ${name.slice('group'.length)}`}`;
    this.attempt(() => {
      this.edit(pipeline.group(name, names, { title }));
      this.choose(name);
    });
  }

  /** Dissolve the groups among these names. */
  ungroup(names: readonly string[]): void {
    const { pipeline } = this.app;
    const groups = names.filter((name) => pipeline.findGroup(name));
    if (!groups.length) return;
    const members = groups.flatMap((name) => pipeline.findGroup(name)!.members);
    const places = groups.flatMap((name) =>
      pipeline.findGroup(name)!.isOpen ? [] : [...this.canvas.scene.makeRoom(name)],
    );
    this.edit(groups.reduce((made, name) => made.ungroup(name), pipeline).place(new Map(places)));
    this.choose(...members);
  }

  /** Make a module from a group. Its title becomes that of the new type. */
  compose(group: string): void {
    const { pipeline } = this.app;
    const title = titleOf(pipeline, group);
    this.attempt(() => {
      this.edit(pipeline.compose(group, { name: OWN_PACKAGE + slugOf(title), title }));
      this.choose(group);
    });
  }

  /** Turn composites into groups of the modules inside. */
  expand(name: string): void {
    this.edit(this.app.pipeline.expand(name));
    this.choose(name);
  }

  toggle(group: string): void {
    const { pipeline } = this.app;
    const isOpen = !pipeline.findGroup(group)!.isOpen;
    const places = isOpen ? this.canvas.scene.makeRoom(group) : new Map();
    this.edit(pipeline.changeGroup(group, { isOpen }).place(places));
    this.choose(group);
  }

  rename(group: string, title: string): void {
    this.edit(this.app.pipeline.changeGroup(group, { title: title.trim() || undefined }));
  }

  remove(names: readonly string[]): void {
    this.edit(this.app.pipeline.remove(...names));
    this.choose();
  }

  duplicate(names: readonly string[]): void {
    this.insert(this.textOf(names));
  }

  /** For the clipboard. */
  textOf(names: Iterable<string>): string {
    return JSON.stringify(fragmentOf(this.app.pipeline, names, this.canvas.scene.positions));
  }

  /** Add what `textOf` wrote.
   * @returns False if the text is something else. */
  insert(text: string): boolean {
    const fragment = parseFragment(text);
    if (!fragment) return false;
    this.attempt(() => {
      const { pipeline, names } = insertFragment(this.app.pipeline, fragment);
      this.edit(pipeline);
      this.choose(...names);
    });
    return true;
  }

  /** The button for a command can go away, and would take the focus with it, and so the next key. */
  private choose(...names: string[]): void {
    this.canvas.select(selectionOf(...names));
    this.canvas.element.focus();
  }

  private attempt(change: () => void): void {
    try {
      change();
    } catch (error) {
      this.tell((error as Error).message);
    }
  }
}
