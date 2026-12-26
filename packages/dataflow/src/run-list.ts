/**
 * @module RunList
 * Reads from a history what happened besides new versions: what ran for each version and how long it took, what failed, and
 * whatever else an app recorded.
 */
import { Result, type Step } from '@vistrails/history';
import {
  isAttempt,
  isLogged,
  isModuleRun,
  isVersionRun,
  PIPELINE,
  type HowAttemptFailed,
  type HowLogged,
  type Version,
} from './record.ts';

/** A module that ran, or failed. */
export interface ListedModule {
  /** What people call it. */
  title: string;
  /** In milliseconds. Old records do not have it. */
  duration?: number;
  /** Why it failed. */
  error?: string;
}

export interface ListedRun {
  /** Says when it was, and who did it. */
  step: Step;
  /** The version that ran, or that something was made from. */
  version?: Version;
  /** Whether this is a change that failed, and so became no version. Its label says what it was. */
  isAttempt: boolean;
  /** The modules with new results, and those that failed. */
  modules: ListedModule[];
  /** How many results were there already. */
  reused: number;
}

/** @param steps - Those of a history. It does not need to be one of a pipeline.
 * @returns The newest first. What has no date is at the end. */
export function listRuns(steps: readonly Step[]): ListedRun[] {
  const runs: ListedRun[] = [];
  /** Modules come before the run of the version that they belong to. */
  const waiting = new Map<Version | undefined, Step[]>();
  for (const step of steps) {
    if (step.isVersion) continue;
    const version = versionOf(step);
    if (isModuleRun(step)) {
      waiting.set(version, [...(waiting.get(version) ?? []), step]);
      continue;
    }
    const run = { step, version, isAttempt: isAttempt(step), modules: [] as ListedModule[], reused: 0 };
    if (isVersionRun(step)) {
      run.modules = (waiting.get(version) ?? []).map(moduleOf);
      run.reused = Object.keys(step.from).length - 1 - step.how.ran.length;
      waiting.delete(version);
    } else if (run.isAttempt)
      run.modules = (step.how as HowAttemptFailed).failures.map(({ title, message }) => ({
        title,
        error: message,
      }));
    else if (isLogged(step)) {
      const { log } = step.how as HowLogged;
      run.modules = log.filter(({ isReused }) => !isReused).map(loggedModuleOf);
      run.reused = log.length - run.modules.length;
    }
    runs.push(run);
  }
  const timeOf = ({ step }: ListedRun) => step.when?.getTime() ?? -Infinity;
  // Of those with the same date, the last one is the newest.
  return runs.reverse().sort((a, b) => (timeOf(a) === timeOf(b) ? 0 : timeOf(b) - timeOf(a)));
}

function versionOf({ from }: Step): Version | undefined {
  const own = from[PIPELINE];
  if (own instanceof Result) return own.step;
  return Object.values(from)
    .flat()
    .find(({ step }) => step.isVersion)?.step;
}

function loggedModuleOf({ title, start, end, error }: HowLogged['log'][number]): ListedModule {
  const duration = start && end ? Date.parse(end) - Date.parse(start) : 0;
  // Such a log can have whole seconds only, so nothing says how long a short run took.
  return { title, ...(duration > 0 && { duration }), ...(error !== undefined && { error }) };
}

function moduleOf({ label, how, when }: Step): ListedModule {
  const { start, error } = how;
  return {
    title: label,
    ...(start && when && { duration: when.getTime() - Date.parse(start) }),
    ...(error !== undefined && { error }),
  };
}
