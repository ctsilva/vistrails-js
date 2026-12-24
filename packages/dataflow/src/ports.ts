/**
 * @module Ports
 * Small functions for ports and connections.
 */
import type { Connection, Module, Port } from './pipeline.ts';

/** Read `module.port`. */
export function parsePort(text: string): Port {
  const dot = text.lastIndexOf('.');
  return { module: text.slice(0, dot), port: text.slice(dot + 1) };
}

export const isSamePort = (a: Port, b: Port) => a.module === b.module && a.port === b.port;

/** Put producers first, and otherwise keep the order. */
export function sortModules(modules: readonly Module[], connections: readonly Connection[]): Module[] {
  const places = new Map(modules.map(({ name }, i) => [name, i]));
  // Every change starts from a sorted pipeline, so there is rarely something to do.
  if (connections.every(({ from, to }) => places.get(from.module)! < places.get(to.module)!)) return [...modules];
  const sorted: Module[] = [];
  const pending = [...modules];
  while (pending.length) {
    const isWaiting = ({ name }: Module) =>
      connections.some(({ from, to }) => to.module === name && pending.some((other) => other.name === from.module));
    const next = pending.findIndex((module) => !isWaiting(module));
    if (next < 0) throw Error('The connections form a cycle');
    sorted.push(...pending.splice(next, 1));
  }
  return sorted;
}
