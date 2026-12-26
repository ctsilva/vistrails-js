/**
 * node check-vt.mjs <folder>
 *
 * Read all files of VisTrails in a folder. The log says which modules ran in which version, so it shows
 * whether the actions were performed correctly.
 */
import { globSync } from 'node:fs';
import { join } from 'node:path';
import { readVt } from './from-vt.mjs';
import { Provenance } from './model.mjs';

const total = { files: 0, versions: 0, steps: 0, withRuns: 0, failed: 0, loose: 0 };
const people = new Set();
for (const file of globSync('**/*.vt', { cwd: process.argv[2] }).sort()) {
  const provenance = new Provenance();
  try {
    const { versions, problems } = readVt(provenance, join(process.argv[2], file));
    total.files++;
    total.versions += versions.size - 1;
    total.steps += provenance.steps.size - versions.size;
    if (provenance.steps.size > versions.size) total.withRuns++;
    for (const { who } of provenance.steps.values()) people.add(who);
    for (const { workflow } of versions.values())
      for (const { from, to } of workflow.connections)
        if (!workflow.modules[from.module] || !workflow.modules[to.module]) total.loose++;
    if (problems.length) console.log(file, problems.length, problems.slice(0, 2));
  } catch (error) {
    total.failed++;
    console.log(file, error.message.split('\n')[0]);
  }
}
console.log(total, people.size, 'people');
