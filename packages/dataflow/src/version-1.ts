/**
 * @module Version1
 * Reads files of version 1 of the format, from before versions and runs were steps of one history.
 *
 * Such a file does not say who made a version, or when a module ran. The history does not say it either.
 */
import { History } from '@vistrails/history';
import type { PipelineDescription } from './description.ts';
import { Pipeline } from './pipeline.ts';
import type { ModuleRun } from './provenance.ts';
import { recordRun, type Version } from './record.ts';

interface OldVersion {
  /** Position in the list of versions. */
  id: number;
  uuid: string;
  /** Null only for the first. */
  parent: number | null;
  label: string;
  created: string;
  pipeline: PipelineDescription;
  note?: string;
  picture?: string;
  isHidden?: boolean;
}

export interface OldFile {
  history: { versions: OldVersion[]; current: number; preferred?: number };
  steps: ModuleRun[];
}

/** @throws If the versions do not form one tree. */
export function readVersion1({ history: old, steps }: OldFile): History<PipelineDescription> {
  const { versions, current, preferred } = old;
  if (!Array.isArray(versions)) throw Error('It has no versions');
  versions.forEach(assertVersion);
  if (new Set(versions.map(({ uuid }) => uuid)).size !== versions.length) throw Error('Repeated version');
  for (const id of [current, preferred ?? 0])
    if (!Number.isInteger(id) || !versions[id]) throw Error('There is no such version');

  // The UUID gives the same file the same steps whenever it is read.
  const stepOf = ({ uuid, parent, label, created: when, pipeline }: OldVersion, made: Version[]) => ({
    ...(parent !== null && { from: { state: made[parent] } }),
    to: { state: pipeline },
    how: { uuid },
    when,
    label,
  });
  const [first, ...others] = versions;
  const history = History.start(first.pipeline, stepOf(first, []));
  const made: Version[] = [history.current];
  for (const version of others) made.push(history.record(stepOf(version, made)));
  versions.forEach(({ id, note, picture, isHidden }) =>
    history.annotate(made[id], { note, picture, hidden: isHidden, preferred: id === preferred || undefined }),
  );
  const bySignature = new Map(steps.map((step) => [step.signature, step]));
  for (const version of made)
    recordRun(history, version, Pipeline.open([], version.state), bySignature, { isOld: true });
  history.go(made[current]);
  return history;
}

function assertVersion({ id, uuid, parent, label, created, note, picture }: OldVersion, i: number): void {
  const isRooted = i === 0 ? parent === null : Number.isInteger(parent) && parent! >= 0 && parent! < i;
  if (id !== i || !isRooted) throw Error('Invalid version tree');
  if (typeof uuid !== 'string' || !uuid) throw Error('A version needs a UUID');
  if (typeof label !== 'string' || !label.trim()) throw Error('A version needs a name');
  if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) throw Error('Invalid version date');
  if (note !== undefined && typeof note !== 'string') throw Error('A note must be text');
  if (picture !== undefined && !picture.startsWith('data:image/')) throw Error('A picture must be a data URL');
}
