/**
 * @module ResultStore
 * Keeps results in memory up to a limit, and forgets those that were not used for long.
 *
 * The engine can make a forgotten result again from its step, so forgetting costs time and nothing else. Quick
 * results go first, because slow ones cost the most. A result that cannot be made again stays.
 */
import type { ContentId } from '@vistrails/history';
import type { Result } from './module-type.ts';

export interface KeptResult {
  result: Result;
  /** About how much memory it takes. */
  bytes: number;
  isSlow?: boolean;
  /** Never forget it. */
  isPinned?: boolean;
}

export class ResultStore {
  private readonly maxBytes: number;
  /** The one that was used last is at the end. */
  private readonly entries = new Map<ContentId, KeptResult>();
  private total = 0;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
  }

  /** Memory of all results, in bytes. */
  get bytes(): number {
    return this.total;
  }

  get(signature: ContentId): Result | undefined {
    const entry = this.entries.get(signature);
    if (!entry) return undefined;
    this.entries.delete(signature);
    this.entries.set(signature, entry);
    return entry.result;
  }

  /** Add a result, and forget others if there are too many. The new one stays, even if it is larger than the limit. */
  set(signature: ContentId, entry: KeptResult): void {
    this.forget(signature);
    this.makeRoom(entry.bytes);
    this.entries.set(signature, entry);
    this.total += entry.bytes;
  }

  private makeRoom(bytes: number): void {
    for (const areSlow of [false, true])
      for (const [signature, { bytes: size, isSlow = false, isPinned }] of this.entries) {
        if (this.total + bytes <= this.maxBytes) return;
        if (size && !isPinned && isSlow === areSlow) this.forget(signature);
      }
  }

  private forget(signature: ContentId): void {
    this.total -= this.entries.get(signature)?.bytes ?? 0;
    this.entries.delete(signature);
  }
}
