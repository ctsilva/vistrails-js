/**
 * @module ViewDrawer
 * Draws the views of a pipeline when their inputs are there, and only if something changed for them.
 */
import { loadInputs, statusOf, type Pipeline } from '@vistrails/dataflow';
import type { AppEngine } from './app.ts';

/** Draws a view.
 * @param inputs - The values at its inputs, by port.
 * @param parameters - Its parameters, with defaults and with the settings that it shares.
 * @returns Optionally a picture of the view, as a data URL. */
export type DrawView = (inputs: any, parameters: any) => string | void | Promise<string | void>;

interface Drawing {
  /** Stands for the parameters of the view and everything before it. */
  signature: string;
  picture: Promise<string | void>;
}

export class ViewDrawer {
  private readonly engine: AppEngine;
  private readonly views: Record<string, DrawView>;
  private readonly drawings = new Map<string, Drawing>();

  constructor(engine: AppEngine, views: Record<string, DrawView>) {
    this.engine = engine;
    this.views = views;
  }

  /** Draw what changed. A view whose inputs are not there keeps showing what it has.
   * @param latest - The pipeline to show by the time the inputs have arrived.
   * @returns The first picture that a view made. */
  async draw(pipeline: Pipeline, latest: () => Pipeline): Promise<string | undefined> {
    const statuses = statusOf(pipeline, this.engine.steps);
    const pictures = Object.keys(this.views)
      .filter((name) => statuses.get(name) === 'done')
      .map((name) => {
        const signature = pipeline.signatures.get(name)!;
        const known = this.drawings.get(name);
        if (known?.signature === signature) return known.picture;
        const isLatest = () => latest().signatures.get(name) === signature;
        const picture = this.drawView(name, pipeline, isLatest);
        const drawing = { signature, picture };
        this.drawings.set(name, drawing);
        picture.catch(() => {
          // It can be tried again.
          if (this.drawings.get(name) === drawing) this.drawings.delete(name);
        });
        return picture;
      });
    return (await Promise.all(pictures)).find((picture) => typeof picture === 'string');
  }

  private async drawView(name: string, pipeline: Pipeline, isLatest: () => boolean): Promise<string | void> {
    const inputs = await loadInputs(this.engine, pipeline, name);
    if (!isLatest()) {
      // It was not drawn, so remember nothing.
      if (this.drawings.get(name)?.signature === pipeline.signatures.get(name)) this.drawings.delete(name);
      return;
    }
    const defaults = pipeline.typeOf(name).resolve(pipeline.find(name)!.parameters, inputs);
    return this.views[name](inputs, { ...defaults, ...pipeline.parametersOf(name) });
  }
}
