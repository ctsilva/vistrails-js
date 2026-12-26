/**
 * @module Signatures
 * Finds out which modules can run, and by which name an engine keeps their results.
 */
import { contentId, type ContentId } from '@vistrails/history';
import { isView } from './module-type.ts';
import type { Pipeline } from './pipeline.ts';

/** See `Pipeline.signatures`. */
export function signaturesOf(pipeline: Pipeline): Map<string, ContentId> {
  const { expanded } = pipeline;
  if (expanded !== pipeline) return new Map([...expanded.signatures, ...compositeSignatures(pipeline)]);
  const signatures = new Map<string, ContentId>();
  for (const { name } of pipeline.modules) {
    const sources = pipeline.sourcesOf(name);
    const isComplete =
      Object.entries(pipeline.typeOf(name).inputs).every(([port, { isOptional }]) => isOptional || sources[port]) &&
      Object.values(sources).every(({ module }) => signatures.has(module));
    if (isComplete) signatures.set(name, signModule(pipeline, name, signatures));
  }
  return signatures;
}

/** @param signatures - Those of the modules before it. */
function signModule(pipeline: Pipeline, name: string, signatures: ReadonlyMap<string, ContentId>): ContentId {
  const { type, parameters } = pipeline.find(name)!;
  const inputs = Object.fromEntries(
    Object.entries(pipeline.sourcesOf(name)).map(([port, from]) => [port, [signatures.get(from.module), from.port]]),
  );
  return contentId({ type, parameters, inputs });
}

/** What a pipeline computes, whatever its modules are called. Modules that lack an input count too. */
export function computationsOf({ expanded }: Pipeline): string {
  const known = new Map(expanded.signatures);
  for (const { name } of expanded.modules) if (!known.has(name)) known.set(name, signModule(expanded, name, known));
  const computing = expanded.modules.filter(({ name }) => !isView(expanded.typeOf(name)));
  return computing
    .map(({ name }) => known.get(name))
    .sort()
    .join();
}

/** That of a composite stands for everything inside. No step has it. */
function compositeSignatures(pipeline: Pipeline): [string, ContentId][] {
  const { signatures } = pipeline.expanded;
  return pipeline.modules.flatMap(({ name }): [string, ContentId][] => {
    if (!pipeline.typeOf(name).inside) return [];
    const parts = pipeline.partsOf(name).map((part) => signatures.get(part));
    return parts.includes(undefined) ? [] : [[name, contentId(parts)]];
  });
}

/** Names of the modules that cannot run, because they are unknown or depend on one that is. */
export function unavailableIn(pipeline: Pipeline, unknown: Iterable<string>): Set<string> {
  const { expanded } = pipeline;
  if (expanded !== pipeline) {
    const { unavailable } = expanded;
    const isBlocked = (name: string) => pipeline.partsOf(name).some((part) => unavailable.has(part));
    return new Set([...unavailable, ...pipeline.modules.map(({ name }) => name).filter(isBlocked)]);
  }
  const blocked = new Set(unknown);
  if (blocked.size)
    for (const { name } of pipeline.modules)
      if (Object.values(pipeline.sourcesOf(name)).some(({ module }) => blocked.has(module))) blocked.add(name);
  return blocked;
}
