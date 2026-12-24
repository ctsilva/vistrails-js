/**
 * @module UnknownType
 * Stands for a module type that an app does not have, for example because a package is missing. With it, the rest of a
 * saved pipeline can still be shown and used.
 */
import type { DataType } from './data.ts';
import type { InputPort, ModuleType } from './module-type.ts';
import type { Module } from './pipeline.ts';

/** Data between two unknown modules. */
export const UNKNOWN_DATA: DataType<unknown> = {
  name: 'unknown data',
  parts: () => ({}),
  elements: () => ({}),
};

/**
 * @param inputs - What is known about the ports, which is only that they are connected.
 * @param outputs - The same.
 */
export function createUnknownType(
  { type, parameters }: Module,
  inputs: Record<string, InputPort>,
  outputs: Record<string, DataType<any>>,
): ModuleType {
  const slash = type.lastIndexOf('/');
  return {
    name: type.slice(0, slash),
    version: Number(type.slice(slash + 1)),
    description: `This app does not have ${type}, so the module cannot run.`,
    isUnknown: true,
    parameters: Object.fromEntries(Object.keys(parameters).map((name) => [name, { kind: 'data' as const }])),
    inputs,
    outputs,
    resolve: (given) => given,
    run() {
      throw Error(`Unknown module type ${type}`);
    },
  };
}
