/**
 * @module Runs
 * Lists what ran for the versions, how long it took, and what failed, with the newest first.
 */
import { listRuns, type ListedModule, type ListedRun } from '@vistrails/dataflow';
import { dateText, durationText } from './dates.ts';
import { create } from './elements.ts';
import type { Version, Work } from './work.ts';

export interface RunOptions {
  /** Go to a version. */
  select(version: Version): void;
  isShown(version: Version): boolean;
}

/** Whether there is anything to list. */
export const hasRuns = ({ steps }: Work): boolean => steps.some(({ isVersion }) => !isVersion);

export function drawRuns(container: HTMLElement, { steps, current }: Work, { select, isShown }: RunOptions): void {
  const runs = listRuns(steps).filter(({ version }) => !version || isShown(version));
  const items = runs.map((run) => {
    const { step, version, modules } = run;
    const about = [step.who, dateText(step), reusedText(run)].filter(Boolean).join(' · ');
    const name = create('button', { type: 'button', onclick: () => version && select(version) }, titleOf(run));
    name.disabled = !version;
    const item = create('li', {}, name, create('small', {}, about), create('ul', {}, ...modules.map(drawModule)));
    if (version?.id === current.id) item.setAttribute('aria-current', 'true');
    return item;
  });
  container.replaceChildren(create('ol', { className: 'pv-runs' }, ...items));
}

/** The name of the version, because it can have a better one now. What is not a run has a name of its own. */
function titleOf({ step, version, isAttempt, modules, reused }: ListedRun): string {
  const isRun = modules.length > 0 || reused > 0;
  if (!version || (isRun && !isAttempt)) return version?.label ?? step.label;
  return `${step.label}, from ${version.label}`;
}

function drawModule({ title, duration, error }: ListedModule): HTMLElement {
  if (error !== undefined) return create('li', { className: 'pv-failed' }, `${title}: ${error}`);
  const time = duration === undefined ? '' : durationText(duration);
  return create('li', {}, title, create('small', {}, time));
}

function reusedText({ modules, reused }: ListedRun): string {
  if (!reused) return '';
  if (!modules.length) return 'Nothing had to run';
  return `${reused} reused`;
}
