/**
 * @module ViewDrawer
 * Draws the views of a pipeline when their inputs are there, and only if something changed for them.
 *
 * A view that takes time, for example to load a picture, is drawn once at a time. What changes meanwhile waits, and then
 * only the newest is drawn. So an old drawing never ends up over a newer one.
 */
import { loadInputs, statusOf, type Pipeline } from '@vistrails/dataflow';
import type { AppEngine } from './app.ts';

/** Draws a view. If this returns a promise, the view is not drawn again before that is settled.
 * @param inputs - The values at its inputs, by port.
 * @param parameters - Its parameters, with defaults and with the settings that it shares.
 * @returns Optionally a picture of the view, as a data URL. */
export type DrawView = (inputs: any, parameters: any) => string | void | Promise<string | void>;

/** Draws a view in an element, which is empty the first time. The rest is as for `DrawView`. */
export type DrawElement = (element: HTMLElement, inputs: any, parameters: any) => ReturnType<DrawView>;

interface Drawing {
  /** Stands for the parameters of the view and everything before it. */
  signature: string;
  picture: Promise<string | void>;
}

export class ViewDrawer {
  private readonly engine: AppEngine;
  private readonly views: Record<string, DrawView>;
  private readonly viewTypes: Record<string, DrawElement>;
  /** The last drawing of each view that was asked for. */
  private readonly drawings = new Map<string, Drawing>();
  /** Settled once a view has no drawing left that is going on or waits. */
  private readonly busy = new Map<string, Promise<unknown>>();
  private readonly elements = new Map<string, HTMLElement>();
  private readonly composites = new Map<string, HTMLElement>();

  constructor(engine: AppEngine, views: Record<string, DrawView>, viewTypes: Record<string, DrawElement>) {
    this.engine = engine;
    this.views = views;
    this.viewTypes = viewTypes;
  }

  elementOf(name: string, pipeline: Pipeline): HTMLElement | undefined {
    const { expanded } = pipeline;
    if (pipeline.find(name) && pipeline.typeOf(name).inside) return this.elementAround(name, pipeline);
    const type = expanded.find(name) && expanded.typeOf(name);
    if (!type || type.isUnknown || !Object.hasOwn(this.viewTypes, type.name)) return undefined;
    const element = this.elements.get(name) ?? document.createElement('div');
    this.elements.set(name, element);
    return element;
  }

  /** The views inside a composite, one below the other. */
  private elementAround(name: string, pipeline: Pipeline): HTMLElement | undefined {
    const views = pipeline.partsOf(name).flatMap((part) => this.elementOf(part, pipeline) ?? []);
    if (!views.length) return undefined;
    const element = this.composites.get(name) ?? document.createElement('div');
    this.composites.set(name, element);
    const isSame = element.children.length === views.length && views.every((view, i) => element.children[i] === view);
    if (!isSame) element.replaceChildren(...views);
    return element;
  }

  /** How to draw a module, if it is a view that the app can draw. */
  private functionFor(name: string, pipeline: Pipeline): DrawView | undefined {
    if (Object.hasOwn(this.views, name)) return this.views[name];
    const element = this.elementOf(name, pipeline);
    return element && ((inputs, parameters) => this.viewTypes[pipeline.typeOf(name).name](element, inputs, parameters));
  }

  /** Forget views that were removed, and empty those that lost an input or cannot run here. */
  private clear(pipeline: Pipeline): void {
    for (const [name, element] of this.elements) {
      const isPossible = pipeline.signatures.has(name) && !pipeline.unavailable.has(name);
      if (isPossible && this.elementOf(name, pipeline)) continue;
      element.replaceChildren();
      this.drawings.delete(name);
      // A drawing that is going on could still fill it.
      void this.busy.get(name)?.then(() => this.drawings.has(name) || element.replaceChildren());
      if (!pipeline.find(name)) this.elements.delete(name);
    }
  }

  /** Draw what changed. A view whose inputs are not there keeps showing what it has.
   * @param latest - The pipeline to show by the time the inputs have arrived.
   * @returns The first picture that a view made. */
  async draw({ expanded: pipeline }: Pipeline, latest: () => Pipeline): Promise<string | undefined> {
    this.clear(pipeline);
    const statuses = statusOf(pipeline, this.engine.steps);
    const pictures = pipeline.modules
      .filter(({ name }) => statuses.get(name) === 'done')
      .map(({ name }) => {
        const view = this.functionFor(name, pipeline);
        if (!view) return undefined;
        const signature = pipeline.signatures.get(name)!;
        const known = this.drawings.get(name);
        if (known?.signature === signature) return known.picture;
        const drawing: Drawing = { signature, picture: Promise.resolve() };
        this.drawings.set(name, drawing);
        const isLatest = () => this.drawings.get(name) === drawing && latest().signatures.get(name) === signature;
        const forget = () => {
          // It can be tried again.
          if (this.drawings.get(name) === drawing) this.drawings.delete(name);
        };
        const before = this.busy.get(name);
        const picture = this.drawView(name, view, pipeline, isLatest, forget);
        drawing.picture = picture;
        // If this fails early, the one before can still be going on.
        this.busy.set(
          name,
          picture.catch(forget).then(() => before),
        );
        return picture;
      });
    return (await Promise.all(pictures)).find((picture) => typeof picture === 'string');
  }

  private async drawView(
    name: string,
    view: DrawView,
    pipeline: Pipeline,
    isLatest: () => boolean,
    forget: () => void,
  ): Promise<string | void> {
    const [inputs] = await Promise.all([loadInputs(this.engine, pipeline, name), this.busy.get(name)]);
    if (!isLatest()) return forget();
    const defaults = pipeline.typeOf(name).resolve(pipeline.find(name)!.parameters, inputs);
    return view(inputs, { ...defaults, ...pipeline.parametersOf(name) });
  }
}
