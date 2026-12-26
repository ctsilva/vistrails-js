/**
 * @module Changes
 * Compares pipelines, by the names of their modules.
 */
import { contentId } from '@vistrails/history';
import type { Module, Port } from './description.ts';
import { regroupedNames } from './groups.ts';
import type { Pipeline } from './pipeline.ts';

/** Names of the modules that differ between two pipelines. */
export interface PipelineChange {
  added: string[];
  /** Other parameters or another type. */
  changed: string[];
  removed: string[];
  /** Only shown at another place. */
  moved: string[];
  /** Groups that are new, gone or different. They compute nothing. */
  regrouped: string[];
}

/** What changed from one pipeline to another. */
export function changesBetween(before: Pipeline, after: Pipeline): PipelineChange {
  // Two branches of a history can define the same composite in different ways.
  const isRedefined = (name: string) => before.typeOf(name).inside?.text !== after.typeOf(name).inside?.text;
  return {
    added: after.modules.filter(({ name }) => !before.find(name)).map(({ name }) => name),
    changed: after.modules
      .filter((module) => {
        const old = before.find(module.name);
        return (
          old &&
          (isRedefined(module.name) ||
            !isSameModule([module, after.sourcesOf(module.name)], [old, before.sourcesOf(old.name)]))
        );
      })
      .map(({ name }) => name),
    removed: before.modules.filter(({ name }) => !after.find(name)).map(({ name }) => name),
    moved: after.modules
      .filter(({ name, position }) => {
        const old = before.find(name);
        return old && (position?.x !== old.position?.x || position?.y !== old.position?.y);
      })
      .map(({ name }) => name),
    regrouped: regroupedNames(after.groups, before.groups),
  };
}

type ConnectedModule = [Module, inputs: Record<string, Port>];

/** Equal text is quick to find, and most modules do not change. Otherwise the order of the keys can differ. */
const isSameModule = (a: ConnectedModule, b: ConnectedModule) => {
  const [one, other] = [a, b].map(([{ type, parameters }, inputs]) => ({ type, parameters, inputs }));
  return JSON.stringify(one) === JSON.stringify(other) || contentId(one) === contentId(other);
};
