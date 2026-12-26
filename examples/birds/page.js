/**
 * @module BirdsPage
 * A small app on tables.
 *
 * The form sets parameters of the pipeline, and the result is a preview until it is accepted. The color belongs to the
 * chart, which is a view, so changing it runs nothing and needs no decision.
 *
 * The observations of a habitat come from a trace, which goes from its bar back to the table.
 */
import { startApp } from '@vistrails/app';
import { trace } from '@vistrails/dataflow';
import { birdsPerHabitat } from './birds.mjs';

const observations = document.getElementById('observations');
/** The habitat whose observations are shown. */
let chosen;

const picture = Object.assign(new Image(320), { alt: 'Birds per habitat' });

/** Draw the bars as an SVG file, which is also the picture of the version. */
async function drawChart({ bars }, { color }) {
  const rows = bars.map(
    ({ label, value }, i) =>
      `<text x="4" y="${61 + 60 * i}">${label}</text>` +
      `<rect x="80" y="${46 + 60 * i}" width="${7 * value}" height="20" rx="4" fill="${color}"/>` +
      `<text x="${86 + 7 * value}" y="${61 + 60 * i}">${value}</text>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" font-family="sans-serif" font-size="13">`;
  picture.src = 'data:image/svg+xml,' + encodeURIComponent(svg + rows.join('') + '</svg>');
  if (chosen) await listObservations();
  return picture.src;
}

/** List the rows of the table that are behind the bar of the chosen habitat. */
async function listObservations() {
  const { engine, pipeline } = app;
  const habitat = chosen;
  const counts = pipeline.output('count.bars');
  const bar = (await engine.value(counts)).findIndex(({ label }) => label === habitat);
  const origins = bar < 0 ? [] : await trace(engine, counts, 'bars', [bar]);
  // The trace also leads to the table of species.
  const { step } = pipeline.output('sightings.table');
  const origin = origins.find(({ ref }) => ref.step === step);
  const rows = origin ? await engine.value(origin.ref) : [];
  // Meanwhile, someone can have chosen another habitat or other weeks.
  if (habitat !== chosen || app.pipeline.output('count.bars').step !== counts.step) return;
  const texts = origin?.elements.map((row) => `Week ${rows[row].week}: ${rows[row].count} ${rows[row].species}`);
  const items = (texts ?? ['None']).map((textContent) => Object.assign(document.createElement('li'), { textContent }));
  observations.querySelector('ul').replaceChildren(...items);
}

observations.addEventListener('click', ({ target }) => {
  if (!target.value) return;
  chosen = target.value;
  for (const button of observations.querySelectorAll('button')) button.ariaPressed = String(button === target);
  void listObservations();
});

const app = await startApp({
  pipeline: birdsPerHabitat,
  views: { chart: drawChart },
  describe(pipeline) {
    const { min = 1, max } = pipeline.find('season').parameters;
    return `Weeks ${min}–${max}`;
  },
});
app.bind(document.getElementById('settings'));
app.panel.setOpen(true);
document.getElementById('chart').append(picture);
document.getElementById('versions').append(app.panel.element);
