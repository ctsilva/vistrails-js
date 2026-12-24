/**
 * @module Inspector
 * Shows the selected module: what it does, why it failed, where its inputs come from, and a form for its parameters.
 * Connections can also be made here, without a pointer.
 */
import type { App } from '@vistrails/app';
import { loadInputs, type Pipeline } from '@vistrails/dataflow';
import { groupText, titleOf } from '@vistrails/provenance-view';
import { outputsFor } from './connections.ts';
import { create } from './elements.ts';
import type { Commands } from './commands.ts';
import { createField, refreshReadouts } from './fields.ts';
import { GroupForm } from './group-form.ts';

/** A module can have many optional inputs. The free ones after this number can only be connected on the canvas. */
const MAX_INPUTS = 12;

export class Inspector {
  readonly element = create('div', { className: 'vt-inspector' });
  private readonly app: App;
  private readonly commands: Commands;
  private readonly form: GroupForm;
  private readonly edit: (pipeline: Pipeline) => void;
  private readonly problem = create('p', { className: 'vt-problem', role: 'status' });
  /** What the form was made for. While that stays the same, only its values change. */
  private shown = '';
  private stop: (() => void) | undefined;

  constructor(app: App, edit: (pipeline: Pipeline) => void, commands: Commands) {
    this.app = app;
    this.edit = edit;
    this.commands = commands;
    this.form = new GroupForm(commands);
    this.update();
  }

  /** @param names - The selected modules and groups. */
  update(names: ReadonlySet<string> = new Set()): void {
    const { pipeline } = this.app;
    const [first] = names;
    const module = names.size === 1 && pipeline.find(first) ? first : undefined;
    if (names.size && !module) {
      this.shown = '';
      this.stop?.();
      this.stop = undefined;
      return this.form.show(this.element, pipeline, [...names]);
    }
    const key = module ? this.keyFor(module) : 'none';
    if (key !== this.shown) {
      this.shown = key;
      this.stop?.();
      this.stop = undefined;
      if (module) void this.draw(module, key);
      else this.element.replaceChildren(create('p', {}, 'Select a module to change it. Select several with Shift.'));
    }
    const failure = module && this.app.failureOf(module);
    this.problem.textContent = failure ?? '';
    this.problem.hidden = !failure;
    if (module && pipeline.find(module)) refreshReadouts(this.element);
  }

  /** Everything that decides which fields there are. */
  private keyFor(module: string): string {
    const { pipeline, engine } = this.app;
    // What a composite gives comes from a module inside.
    const { expanded } = pipeline;
    const inside = expanded.find(module) ? expanded : pipeline;
    const sources = Object.entries(inside.sourcesOf(module)).map(([port, from]) => {
      const signature = pipeline.signatures.get(from.module) ?? '';
      return [port, from, signature, engine.steps.has(signature)];
    });
    const names = pipeline.modules.map(({ name }) => name);
    return JSON.stringify([module, pipeline.find(module)!.type, sources, names, pipeline.connections]);
  }

  private async draw(module: string, key: string): Promise<void> {
    const { pipeline } = this.app;
    const type = pipeline.typeOf(module);
    const infos = Object.entries(type.parameters ?? {});
    const depends = infos.some(([, { options }]) => typeof options === 'function');
    // Without its inputs, a choice becomes a text field.
    const inputs = depends ? await loadInputs(this.app.engine, pipeline, module).catch(() => undefined) : undefined;
    if (key !== this.shown) return;
    // The user can have changed something in the meantime.
    const values = this.app.pipeline.find(module)!.parameters as Record<string, unknown>;
    const fields = infos.map(([name, info]) => {
      const options = typeof info.options === 'function' ? inputs && optionsFrom(info.options, inputs) : info.options;
      return createField(`${module}.${name}`, info, values[name] ?? info.default, options);
    });
    const form = create('form', {}, ...fields);
    const remove = create('button', { type: 'button', className: 'vt-remove' }, 'Remove');
    remove.onclick = () => this.edit(this.app.pipeline.remove(module));
    this.element.replaceChildren(
      create('h2', {}, titleOf(pipeline, module)),
      ...(type.inside ? [this.createContents(pipeline, module)] : []),
      ...(type.description ? [create('p', {}, type.description)] : []),
      this.problem,
      form,
      ...this.createInputs(pipeline, module),
      remove,
    );
    this.stop = this.app.bind(form);
    refreshReadouts(form);
  }

  /** What a composite is made of, and a way to change that. */
  private createContents(pipeline: Pipeline, module: string): HTMLElement {
    const inside = pipeline.typeOf(module).inside!.pipeline;
    const titles = inside.modules.map(({ name }) => create('li', {}, titleOf(inside, name)));
    const onclick = () => this.commands.expand(module);
    const title = 'Turn it into a group again, to change what is inside';
    return create(
      'div',
      {},
      create('p', {}, `Made of ${groupText(pipeline, module)}`),
      create('ul', { className: 'vt-members' }, ...titles),
      create('button', { type: 'button', title, onclick }, 'Take apart'),
    );
  }

  private createInputs(pipeline: Pipeline, module: string): HTMLElement[] {
    const ports = Object.keys(pipeline.typeOf(module).inputs);
    const shown = ports.filter((port, i) => i < MAX_INPUTS || pipeline.sourceOf(module, port));
    if (!shown.length) return [];
    const rows = shown.map((port) => {
      const source = pipeline.sourceOf(module, port);
      const current = source ? `${source.module}.${source.port}` : '';
      const choices = outputsFor(pipeline, { module, port }).map((from) => {
        const name = `${from.module}.${from.port}`;
        return create('option', { value: name }, `${titleOf(pipeline, from.module)} (${name})`);
      });
      const select = create('select', {}, create('option', { value: '' }, 'Nothing'), ...choices);
      select.value = current;
      select.onchange = () => {
        const now = this.app.pipeline;
        const to = `${module}.${port}`;
        this.edit(select.value ? now.connect(select.value, to) : now.disconnect(to));
      };
      return create('label', {}, create('span', {}, port), select);
    });
    return [create('h3', {}, 'Inputs'), ...rows];
  }
}

function optionsFrom(find: (inputs: any) => readonly string[], inputs: object): readonly string[] | undefined {
  try {
    return find(inputs);
  } catch {
    // It can need an input that is not connected.
    return undefined;
  }
}
