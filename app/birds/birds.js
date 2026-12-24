/**
 * @module BirdsPage
 * A small app on the dataflow and provenance packages that has nothing to do with scans.
 *
 * The form sets a parameter of the pipeline, which then runs at once, because every module here is
 * quick. The result is a preview until it is accepted. The chart has a color, which belongs to a
 * view, so changing it runs nothing and needs no decision.
 */
import { Engine, History, Session, stepOf } from '@faceta/dataflow';
import { ProvenancePanel } from '@faceta/provenance-view';
import { birdModules, birdsPerHabitat } from '../../examples/birds.mjs';

const TITLES = {
  sightings: 'Read sightings',
  species: 'Read species',
  join: 'Add habitats',
  season: 'Choose weeks',
  count: 'Count',
  chart: 'Chart',
};
const element = (id) => document.getElementById(id);

const engine = new Engine(birdModules);
await engine.run(birdsPerHabitat);
const session = new Session(birdModules, {
  history: History.start(birdsPerHabitat.toJSON(), 'Spring').toJSON(),
});

const weeksOf = (version) => session.pipelineOf(version).find('season').parameters;

/** A bar chart as an SVG file, which is also the picture of the version. */
async function drawChart(pipeline) {
  const bars = await engine.value({ step: pipeline.signatures.get('count'), output: 'bars' });
  const { color = '#106780' } = pipeline.find('chart').parameters;
  const rows = bars.map(
    ({ label, value }, i) =>
      `<text x="4" y="${61 + 60 * i}">${label}</text>` +
      `<rect x="80" y="${46 + 60 * i}" width="${7 * value}" height="20" rx="4" fill="${color}"/>` +
      `<text x="${86 + 7 * value}" y="${61 + 60 * i}">${value}</text>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" font-family="sans-serif" font-size="13">`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg + rows.join('') + '</svg>');
}

const panel = new ProvenancePanel({
  describe(version) {
    const { min = 'the first', max } = weeksOf(version);
    return { detail: `Weeks ${min}–${max}`, action: `Counted the birds of weeks ${min} to ${max}` };
  },
  select: (id) => session.select(id),
  settle: (isAccepted) => (isAccepted ? session.accept() : session.reject()),
  run: () => run(),
  dataflow: {
    steps: engine.steps,
    title: (name) => TITLES[name],
    lines(name) {
      const { text, ...parameters } = session.pipeline.find(name).parameters;
      return text ? ['Table'] : Object.entries(parameters).map(([key, value]) => `${key} ${value}`);
    },
    select: showResult,
  },
});

/** Write the result of a module below the panel. */
async function showResult(name) {
  const step = name && stepOf(session.pipeline, engine.steps, name);
  const [output] = Object.keys(step?.outputs ?? {});
  element('result').textContent = output ? JSON.stringify(await engine.value({ step: step.signature, output })) : '';
}

async function show() {
  const { current, pipeline, isDraft } = session;
  if (isDraft) return;
  const picture = await drawChart(pipeline);
  if (session.pipeline !== pipeline) return;
  if (current.picture !== picture) return session.setPicture(current.id, picture);
  element('chart').replaceChildren(Object.assign(new Image(320), { src: picture, alt: 'Birds per habitat' }));
}

async function run() {
  const { pipeline } = session;
  await engine.run(pipeline);
  const { min, max } = pipeline.find('season').parameters;
  if (session.pipeline === pipeline) session.propose(`Weeks ${min}–${max}`);
}

element('weeks').onsubmit = async (event) => {
  event.preventDefault();
  const [min, max] = ['from', 'to'].map((id) => element(id).valueAsNumber);
  session.edit(session.pipeline.configure('season', { column: 'week', min, max }));
  await run();
};
element('color').onchange = () => session.edit(session.pipeline.configure('chart', { color: element('color').value }));

element('versions').append(panel.element);
session.subscribe(show);
panel.show(session);
panel.setOpen(true);
await show();
