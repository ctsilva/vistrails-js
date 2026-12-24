/**
 * @module Cache
 * Finds results of earlier computations outside the record, such as in a browser database.
 *
 * A computation ID covers the operation, its inputs and its parameters, so a result is valid in
 * any record. A cache may lose or damage its contents. Then the operation simply runs.
 */
import type { ContentId } from './content-id.ts';
import { describe, type DataType } from './data.ts';
import { operationId, type Operation, type OperationResult } from './operation.ts';

export interface CachedResult extends OperationResult<Record<string, unknown>> {
  /** Content ID of each output, to notice damage. */
  ids: Record<string, ContentId>;
}

export interface ResultCache {
  get(computation: ContentId): Promise<CachedResult | undefined>;
  /** @param operation - Name and version. Ignore results that are quick to compute. */
  put(computation: ContentId, operation: string, result: CachedResult): Promise<void>;
}

export async function findResult(
  cache: ResultCache | undefined,
  computation: ContentId,
  operation: Operation,
): Promise<OperationResult<any> | undefined> {
  try {
    const result = await cache?.get(computation);
    if (!result) return undefined;
    const ids = await idsOf(operation, result.outputs);
    return Object.keys(ids).every((port) => ids[port] === result.ids[port]) ? result : undefined;
  } catch {
    return undefined;
  }
}

export async function keepResult(
  cache: ResultCache | undefined,
  computation: ContentId,
  operation: Operation,
  result: OperationResult<any>,
): Promise<void> {
  if (!cache) return;
  try {
    const ids = await idsOf(operation, result.outputs);
    await cache.put(computation, operationId(operation), { ...result, ids });
  } catch {
    // The result is still valid without being cached.
  }
}

async function idsOf(operation: Operation, outputs: Record<string, unknown>): Promise<Record<string, ContentId>> {
  const ids: Record<string, ContentId> = {};
  for (const [port, type] of Object.entries<DataType<unknown>>(operation.outputs))
    ids[port] = (await describe(type, outputs[port])).id;
  return ids;
}
