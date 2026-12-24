/**
 * @module Description
 * A pipeline as JSON data, which is what versions and files keep.
 */
import type { CompositeDescription } from './composite.ts';
import type { Group } from './groups.ts';

/** One use of a module type. */
export interface Module {
  /** Unique in the pipeline. It stays the same when the module changes, so versions can be compared. */
  name: string;
  /** Name and version of the module type. */
  type: string;
  /** Only what was asked for. Defaults can depend on the data, so they are filled in when the
   * module runs. */
  parameters: object;
  /** Where an editor shows it. This changes nothing about the results. */
  position?: Position;
}

/** The top left corner, in pixels. */
export interface Position {
  x: number;
  y: number;
}

export interface Port {
  module: string;
  port: string;
}

export interface Connection {
  /** An output. It can have many connections. */
  from: Port;
  /** An input. It can have only one. */
  to: Port;
}

/** A pipeline as JSON data. */
export interface PipelineDescription {
  modules: Module[];
  connections: Connection[];
  /** Modules that a diagram can show as one box. */
  groups?: Group[];
  /** What the composites among the modules are made of, by type. */
  definitions?: Record<string, CompositeDescription>;
}
