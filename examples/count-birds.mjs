// Print which sightings are behind each bar, and change the weeks.
import { Provenance, trace } from '@faceta/dataflow';
import { birdsPerHabitat, sightings, species, table } from './birds.mjs';

const provenance = new Provenance();
const sources = {
  sightings: await provenance.import(table, sightings, 'sightings'),
  species: await provenance.import(table, species, 'species'),
};
const run = await birdsPerHabitat.run(provenance, sources);
const chart = { step: run.steps.chart, output: 'bars' };
for (const [bar, { label, value }] of provenance.value(chart).entries()) {
  console.log(`\n${label}: ${value} birds, from`);
  for (const { ref, elements } of trace(provenance, chart, 'bars', [bar]))
    for (const row of elements) console.log('  ', provenance.value(ref)[row]);
}

const stepsBefore = provenance.steps.length;
const summer = birdsPerHabitat.change('season', { column: 'week', min: 22, max: 30 });
const changed = await summer.run(provenance, sources, { previous: run });
console.log('\nFrom week 22:', provenance.value({ step: changed.steps.chart, output: 'bars' }));
console.log(`Changing the weeks ran ${provenance.steps.length - stepsBefore} of 3 operations again.`);
