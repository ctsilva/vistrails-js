// Print which sightings are behind each bar, and change the weeks.
import { Engine, trace } from '@vistrails/dataflow';
import { birdModules, birdsPerHabitat } from './birds.mjs';

const engine = new Engine(birdModules);
/** What the chart shows. */
const barsOf = (pipeline) => ({ step: pipeline.signatures.get('count'), output: 'bars' });

await engine.run(birdsPerHabitat);
const bars = barsOf(birdsPerHabitat);
for (const [bar, { label, value }] of (await engine.value(bars)).entries()) {
  console.log(`\n${label}: ${value} birds, from`);
  for (const { ref, elements } of await trace(engine, bars, 'bars', [bar]))
    for (const row of elements) console.log('  ', (await engine.value(ref))[row]);
}

const ran = [];
const summer = birdsPerHabitat.configure('season', { column: 'week', min: 22, max: 30 });
await engine.run(summer, { finished: ({ type }) => ran.push(type) });
console.log('\nFrom week 22:', await engine.value(barsOf(summer)));
console.log('Changing the weeks ran only', ran.join(' and '));
