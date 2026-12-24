/**
 * @module GroupForm
 * What the user can do with a group, or with several modules at once.
 */
import type { Pipeline } from '@vistrails/dataflow';
import { groupText, titleOf } from '@vistrails/provenance-view';
import type { Commands } from './commands.ts';
import { create } from './elements.ts';

export class GroupForm {
  private readonly commands: Commands;
  private readonly title = create('input', { type: 'text', maxLength: 64, name: 'group-title' });
  /** What the buttons were made for. */
  private shown = '';

  constructor(commands: Commands) {
    this.commands = commands;
  }

  /** @param names - A group, or several modules and groups. */
  show(element: HTMLElement, pipeline: Pipeline, names: readonly string[]): void {
    const [name] = names;
    const group = names.length === 1 ? pipeline.findGroup(name) : undefined;
    if (group && document.activeElement !== this.title) this.title.value = titleOf(pipeline, name);
    const members = group?.members ?? names;
    const titles = members.map((member) => titleOf(pipeline, member));
    const key = JSON.stringify([names, titles, group?.isOpen]);
    if (key === this.shown && element.contains(this.title) === !!group && element.querySelector('.vt-actions')) return;
    this.shown = key;
    const { commands } = this;
    this.title.onchange = () => commands.rename(name, this.title.value);
    const list = create('ul', { className: 'vt-members' }, ...titles.map((title) => create('li', {}, title)));
    const actions: [string, () => void][] = [
      ...(group
        ? ([
            [group.isOpen ? 'Close' : 'Open', () => commands.toggle(name)],
            ['Ungroup', () => commands.ungroup([name])],
            ['Make a module', () => commands.compose(name)],
          ] satisfies [string, () => void][])
        : ([['Group', () => commands.group(names)]] satisfies [string, () => void][])),
      ['Duplicate', () => commands.duplicate(names)],
      ['Remove', () => commands.remove(names)],
    ];
    const buttons = actions.map(([text, onclick]) => create('button', { type: 'button', onclick }, text));
    element.replaceChildren(
      create('h2', {}, group ? 'Group' : `${names.length} selected`),
      ...(group ? [create('label', {}, create('span', {}, 'Title'), this.title)] : []),
      ...(group ? [create('h3', {}, groupText(pipeline, name))] : []),
      list,
      create('div', { className: 'vt-actions' }, ...buttons),
    );
  }

  /** Let the user type a title for a new group. */
  focus(): void {
    this.title.focus();
    this.title.select();
  }
}
