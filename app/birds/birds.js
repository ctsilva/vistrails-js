/**
 * @module BirdsPage
 * A small app on the dataflow and provenance packages that has nothing to do with scans.
 *
 * Choosing other weeks runs the dataflow again, which repeats only the steps that change. The
 * result is a preview until it is accepted.
 */
import { History, IMPORT, Provenance, Session } from '@faceta/dataflow';
import { ProvenancePanel, StepGraph } from '@faceta/provenance-view';
import { birdsPerHabitat, sightings, species, table } from '../../examples/birds.mjs';

const TITLES = { 'table.join': 'Add habitats', 'table.filter': 'Choose weeks', 'table.sum': 'Count' };
const element = (id) => document.getElementById(id);

const provenance = new Provenance();
const sources = {
  sightings: await provenance.import(table, sightings, 'sightings'),
  species: await provenance.import(table, species, 'species'),
};
const session = new Session({
  history: History.start(await birdsPerHabitat.run(provenance, sources), 'Spring').toJSON(),
});

const barsOf = ({ run }) => provenance.value({ step: run.steps.chart, output: 'bars' });
const weeksOf = ({ run }) => provenance.steps[run.steps.season].parameters;

/** A bar chart as an SVG file, which is also the picture of the version. */
function chart(version) {
  const rows = barsOf(version).map(
    ({ label, value }, i) =>
      `<text x="4" y="${61 + 60 * i}">${label}</text>` +
      `<rect x="80" y="${46 + 60 * i}" width="${7 * value}" height="20" rx="4" fill="#106780"/>` +
      `<text x="${86 + 7 * value}" y="${61 + 60 * i}">${value}</text>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" font-family="sans-serif" font-size="13">`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg + rows.join('') + '</svg>');
}

const panel = new ProvenancePanel({
  describe(version) {
    const { min, max } = weeksOf(version);
    return { detail: `Weeks ${min}–${max}`, action: `Counted the birds of weeks ${min} to ${max}` };
  },
  select: (id) => session.select(id),
  settle: (isAccepted) => (isAccepted ? session.accept() : session.reject()),
});
const steps = new StepGraph(element('steps'), {
  title: ([step]) => (step.operation === IMPORT ? step.parameters.label : TITLES[step.operation.split('/')[0]]),
  lines: ([{ parameters, operation }]) =>
    operation === IMPORT ? ['Table'] : Object.entries(parameters).map(([name, value]) => `${name} ${value}`),
  select([{ id, outputs }]) {
    const [output] = Object.keys(outputs);
    element('result').textContent = JSON.stringify(provenance.value({ step: id, output }));
  },
});

function show() {
  const { current } = session;
  const picture = chart(current);
  if (!current.picture) return session.setPicture(current.id, picture);
  element('chart').replaceChildren(Object.assign(new Image(320), { src: picture, alt: 'Birds per habitat' }));
  const results = Object.values(current.run.steps);
  steps.draw(provenance.steps, results, results.at(-1));
}

element('weeks').onsubmit = async (event) => {
  event.preventDefault();
  if (session.isPreview) return;
  const [min, max] = ['from', 'to'].map((id) => element(id).valueAsNumber);
  const { run } = session.current;
  const changed = birdsPerHabitat.change('season', { column: 'week', min, max });
  const next = await changed.run(provenance, sources, { previous: run });
  const history = new History(session.document.history);
  const action = { type: 'weeks', min, max };
  session.propose({ history: history.add(next, `Weeks ${min}–${max}`, { action }).toJSON() });
};

element('versions').append(panel.element);
session.subscribe(show);
panel.show(session);
panel.setOpen(true);
show();
