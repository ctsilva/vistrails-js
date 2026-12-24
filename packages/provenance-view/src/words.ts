/**
 * @module Words
 * Describes modules and changes in general words, for apps that do not have their own.
 */
import { combineStatuses, isView, type Pipeline, type Status } from '@vistrails/dataflow';

/** Longest text of one value. */
const MAX_LENGTH = 24;
/** Changes to mention in one description. */
const MAX_CHANGES = 2;

/** What people call a module or a group. */
export function titleOf(pipeline: Pipeline, name: string): string {
  const group = pipeline.findGroup(name);
  return (group ?? pipeline.typeOf(name)).title || name;
}

/** The state of all modules in a group together. */
export function groupStatus(pipeline: Pipeline, statuses: ReadonlyMap<string, Status>, group: string): Status {
  return combineStatuses(pipeline.modulesIn(group).map((module) => statuses.get(module)));
}

/** Such as "3 modules", for a group or a composite. */
export function groupText(pipeline: Pipeline, name: string): string {
  const { length } = pipeline.findGroup(name) ? pipeline.modulesIn(name) : pipeline.partsOf(name);
  return length === 1 ? '1 module' : `${length} modules`;
}

/** Why a module or a group has no result, or nothing if it has one. */
export function statusText(pipeline: Pipeline, module: string, status: Status): string {
  if (!pipeline.findGroup(module) && pipeline.typeOf(module).isUnknown)
    return `Missing: ${pipeline.find(module)!.type}`;
  return { done: '', outdated: 'Needs to run', incomplete: 'Needs an input', unavailable: 'Needs a missing module' }[
    status
  ];
}

/** The parameters of a module, one per line. */
export function linesOf(pipeline: Pipeline, module: string): string[] {
  return Object.entries(pipeline.find(module)!.parameters).map(settingText);
}

function settingText([name, value]: [string, unknown]): string {
  const text = valueText(name, value);
  if (Array.isArray(value)) return text;
  return text.endsWith(' lines') && value !== text ? `${name}: ${text}` : `${name} ${text}`;
}

/** The value of a parameter in a few words. Long ones only say how long they are. */
export function valueText(name: string, value: unknown): string {
  if (value === undefined) return 'not set';
  if (Array.isArray(value)) return `${value.length} ${name}`;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const lines = text.trim().split('\n').length;
  if (lines > 1) return `${lines} lines`;
  return text.length > MAX_LENGTH ? text.slice(0, MAX_LENGTH - 1) + '…' : text;
}

/** What someone did to get from one pipeline to another, such as "Smooth: reach 10". Views do not count. */
export function describeChange(after: Pipeline, before: Pipeline): string {
  const { added, changed, removed } = after.changesFrom(before);
  const computes = (pipeline: Pipeline) => (module: string) => !isView(pipeline.typeOf(module));
  const texts = [
    ...added.filter(computes(after)).map((module) => `Add ${titleOf(after, module)}`),
    ...removed.filter(computes(before)).map((module) => `Remove ${titleOf(before, module)}`),
    ...changed.filter(computes(after)).map((module) => describeModule(module, after, before)),
  ];
  const rest = texts.length - MAX_CHANGES;
  return texts.slice(0, MAX_CHANGES).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
}

function describeModule(module: string, after: Pipeline, before: Pipeline): string {
  const old = before.find(module)!.parameters as Record<string, unknown>;
  const now = Object.entries(after.find(module)!.parameters);
  const settings = now.filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(old[name]));
  const title = titleOf(after, module);
  return settings.length ? `${title}: ${settings.map(settingText).join(', ')}` : `Change ${title}`;
}
