/**
 * @module Dataflow
 * Describes what to compute: operations, their parameters, and how they connect.
 *
 * A dataflow holds no data and no results. Running it adds steps to a `Provenance`, which
 * says what was computed. The same dataflow can run on different data, and the same record
 * can hold runs of many dataflows.
 */
import { assertInputs, mapInputs, operationId, type Operation } from './operation.ts';
import type { DataType } from './data.ts';
import type { DataRef, Provenance, Step } from './provenance.ts';

// Available in Node, browsers and workers. Keep the library free of DOM types.
declare const structuredClone: <T>(value: T) => T;

/** Where a node gets an input: the name of a source, or an output of another node. */
export type Link = { source: string } | { node: string; output: string };

/** One operation in a dataflow. */
export interface DataflowNode {
  name: string;
  /** Name and version. */
  operation: string;
  inputs: Record<string, Link | Link[]>;
  /** Only what was asked for. Defaults are filled in when it runs, because they can depend on
   * the data. The step in the provenance has the values that were used. */
  parameters: object;
}

/** A dataflow as JSON data. */
export interface DataflowDescription {
  /** Type names of the data that a run must supply. */
  sources: Record<string, string>;
  /** Every node comes after the nodes that it depends on, so there are no cycles. */
  nodes: DataflowNode[];
}

/** Connects a dataflow to the steps it produced. This is JSON data too. */
export interface Run {
  dataflow: DataflowDescription;
  sources: Record<string, DataRef>;
  /** The step of each node that ran. */
  steps: Record<string, number>;
}

export interface RunOptions {
  /** An earlier run in the same record. Nodes with the same parameters and inputs keep their
   * steps. This also keeps random results that nothing has changed. */
  previous?: Run;
  /** Names of the nodes whose results are needed. Others run only if these depend on them. */
  targets?: readonly string[];
  /** Receives what a running node reports. */
  progress?: (node: string, value: unknown) => void;
}

/** A dataflow never changes. Its methods return a new one, so a history can keep them all. */
export class Dataflow {
  private readonly operations: readonly Operation[];
  private readonly description: DataflowDescription;

  /**
   * @param operations - Every operation that nodes can use.
   * @param description - A saved dataflow. Without it, start with an empty one.
   * @throws If the saved dataflow does not fit the operations.
   */
  constructor(operations: readonly Operation[], description: DataflowDescription = { sources: {}, nodes: [] }) {
    this.operations = operations;
    this.description = structuredClone(description);
    this.description.nodes.forEach((node, i) => this.assertNode(node, this.description.nodes.slice(0, i)));
  }

  /** Declare data that a run must supply. */
  source(name: string, type: DataType<any>): Dataflow {
    const { sources, nodes } = this.description;
    if (Object.hasOwn(sources, name)) throw Error(`There is already a source "${name}"`);
    return new Dataflow(this.operations, { sources: { ...sources, [name]: type.name }, nodes });
  }

  /** Add an operation that uses sources or earlier nodes. */
  add<Inputs, Outputs, Parameters>(
    name: string,
    operation: Operation<Inputs, Outputs, Parameters>,
    inputs: { [Port in keyof Inputs]: Link | Link[] },
    parameters: Partial<Parameters> = {},
  ): Dataflow {
    const node = { name, operation: operationId(operation), inputs, parameters } as DataflowNode;
    return this.withNodes([...this.description.nodes, node]);
  }

  /** Replace the parameters of a node. */
  change(name: string, parameters: object): Dataflow {
    const { nodes } = this.description;
    if (!nodes.some((node) => node.name === name)) throw Error(`There is no node "${name}"`);
    return this.withNodes(nodes.map((node) => (node.name === name ? { ...node, parameters } : node)));
  }

  /** Used by `JSON.stringify`. */
  toJSON(): DataflowDescription {
    return structuredClone(this.description);
  }

  /**
   * Compute the nodes and record the steps.
   *
   * @param sources - Data for each source, already imported into the record.
   */
  async run(
    provenance: Provenance,
    sources: Record<string, DataRef>,
    { previous, targets, progress }: RunOptions = {},
  ): Promise<Run> {
    this.assertSources(provenance, sources);
    const steps: Record<string, number> = {};
    const find = linkResolver(sources, steps);
    for (const node of this.nodesFor(targets)) {
      const inputs = mapInputs(node.inputs, find);
      const step =
        previousStep(provenance, node, inputs, previous) ?? (await this.runNode(provenance, node, inputs, progress));
      steps[node.name] = step.id;
    }
    return { dataflow: this.toJSON(), sources: structuredClone(sources), steps };
  }

  /**
   * Check that a saved run belongs to this dataflow and record.
   *
   * @throws If a step did not do what its node says.
   */
  assertRun(provenance: Provenance, { sources, steps }: Run): void {
    this.assertSources(provenance, sources);
    const names = this.description.nodes.map(({ name }) => name);
    if (!Object.keys(steps).every((name) => names.includes(name))) throw Error('A run has unknown nodes');
    for (const node of this.description.nodes) {
      if (!Object.hasOwn(steps, node.name)) continue;
      const step = provenance.steps[steps[node.name]];
      const inputs = mapInputs(node.inputs, linkResolver(sources, steps));
      if (step?.operation !== node.operation || !isEqual(step.inputs, inputs))
        throw Error(`Node "${node.name}" does not match its step`);
    }
  }

  private async runNode(
    provenance: Provenance,
    node: DataflowNode,
    inputs: Step['inputs'],
    progress: RunOptions['progress'],
  ): Promise<Step> {
    // After a file is opened, only some of the data is in memory.
    for (const { step } of Object.values(inputs).flat()) await provenance.restore(step, this.operations);
    const report = progress && ((value: unknown) => progress(node.name, value));
    return provenance.run(this.operationOf(node), inputs, node.parameters, report);
  }

  /** The targets and everything that they depend on, or all nodes. */
  private nodesFor(targets?: readonly string[]): DataflowNode[] {
    const { nodes } = this.description;
    if (!targets) return nodes;
    for (const name of targets)
      if (!nodes.some((node) => node.name === name)) throw Error(`There is no node "${name}"`);
    const needed = new Set(targets);
    // Going backward meets every consumer before the nodes that it uses.
    for (const node of [...nodes].reverse())
      if (needed.has(node.name))
        for (const link of Object.values(node.inputs).flat()) if ('node' in link) needed.add(link.node);
    return nodes.filter(({ name }) => needed.has(name));
  }

  private withNodes(nodes: DataflowNode[]): Dataflow {
    return new Dataflow(this.operations, { ...this.description, nodes });
  }

  private operationOf({ operation }: DataflowNode): Operation {
    const found = this.operations.find((candidate) => operationId(candidate) === operation);
    if (!found) throw Error(`Unknown operation ${operation}`);
    return found;
  }

  private assertNode(node: DataflowNode, earlier: DataflowNode[]): void {
    if (earlier.some(({ name }) => name === node.name)) throw Error(`There is already a node "${node.name}"`);
    assertInputs(this.operationOf(node), node.inputs, (link: Link) => this.typeOf(link, earlier));
  }

  /** The type name of what a link provides. */
  private typeOf(link: Link, earlier: DataflowNode[]): string {
    if ('source' in link) {
      const { sources } = this.description;
      if (!Object.hasOwn(sources, link.source)) throw Error(`There is no source "${link.source}"`);
      return sources[link.source];
    }
    const node = earlier.find(({ name }) => name === link.node);
    const type = node && this.operationOf(node).outputs[link.output];
    if (!type) throw Error(`There is no earlier output "${link.output}" of "${link.node}"`);
    return type.name;
  }

  private assertSources(provenance: Provenance, given: Record<string, DataRef>): void {
    const { sources } = this.description;
    const names = Object.keys(sources);
    if (Object.keys(given).length !== names.length || !names.every((name) => Object.hasOwn(given, name)))
      throw Error(`The dataflow needs these sources: ${names.join(', ')}`);
    for (const name of names) {
      const { type } = provenance.datum(given[name]);
      if (type !== sources[name]) throw Error(`Source "${name}" takes ${sources[name]}, not ${type}`);
    }
  }
}

function linkResolver(sources: Record<string, DataRef>, steps: Record<string, number>) {
  return (link: Link): DataRef =>
    'source' in link ? sources[link.source] : { step: steps[link.node], output: link.output };
}

/** The step from an earlier run, if the node would now do exactly the same. */
function previousStep(
  provenance: Provenance,
  node: DataflowNode,
  inputs: Step['inputs'],
  previous?: Run,
): Step | undefined {
  const before = previous?.dataflow.nodes.find(({ name }) => name === node.name);
  if (!previous || !before || before.operation !== node.operation) return undefined;
  const step = provenance.steps[previous.steps[node.name]];
  const isSame = isEqual(before.parameters, node.parameters) && !!step && isEqual(step.inputs, inputs);
  return isSame ? step : undefined;
}

/** Compare JSON data. The order of object keys does not matter. */
function isEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b;
  const keys = Object.keys(a);
  return (
    Array.isArray(a) === Array.isArray(b) &&
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && isEqual(a[key as keyof typeof a], b[key as keyof typeof b]))
  );
}
