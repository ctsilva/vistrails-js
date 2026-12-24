/**
 * @module Selection
 * What the user chose on the canvas: modules and groups, or one connection.
 */
import type { Pipeline, Port } from '@vistrails/dataflow';
import { shownAs } from './scene.ts';

export interface Selection {
  /** Modules and groups. */
  names: ReadonlySet<string>;
  /** The input where the connection ends. */
  connection?: Port;
}

export const NOTHING: Selection = { names: new Set() };

export const selectionOf = (...names: string[]): Selection => ({ names: new Set(names) });

/** Add a module or group to a selection, or take it away. What contains it, or is in it, is no longer selected itself. */
export function toggled(pipeline: Pipeline, { names }: Selection, name: string): Selection {
  if (names.has(name)) return selectionOf(...[...names].filter((other) => other !== name));
  const inside = new Set(pipeline.modulesIn(name));
  const isApart = (other: string) => !pipeline.modulesIn(other).some((module) => inside.has(module));
  return selectionOf(...[...names].filter(isApart), name);
}

/** Drop what is not in the pipeline any more, or not shown. */
export function validSelection(pipeline: Pipeline, { names, connection }: Selection): Selection {
  const isShown = (name: string) => {
    if (!pipeline.find(name) && !pipeline.findGroup(name)) return false;
    return shownAs(pipeline, name) === name;
  };
  const isConnected =
    connection && pipeline.find(connection.module) && pipeline.sourceOf(connection.module, connection.port);
  return { names: new Set([...names].filter(isShown)), ...(isConnected ? { connection } : {}) };
}
