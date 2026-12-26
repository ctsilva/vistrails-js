/** The starter app, on a `History`. */
import { Dataflow } from './dataflow.mjs';
import { History } from './history.mjs';
import { versionTree } from './version-tree.mjs';
import { drawChart, pipeline, types } from './warm-days.mjs';

const saved = localStorage.getItem('warm-days');
const history = saved ? History.open(saved, { who: 'Ana' }) : History.start(pipeline.toJSON(), { who: 'Ana' });
const flow = await Dataflow.open(history, types);
const form = document.querySelector('form');

form.onchange = ({ target: { name, type, value } }) => {
  const [module, parameter] = name.split('.');
  const changed = flow.pipelineOf().configure(module, { [parameter]: type === 'range' ? Number(value) : value });
  flow.change(`${parameter} ${value}`, changed);
};

let shown;
async function show() {
  const version = history.current;
  if (version === shown) return;
  shown = version;
  for (const { name, form } of document.querySelectorAll('input')) {
    const [module, parameter] = name.split('.');
    form.elements[name].value = flow.pipelineOf().parametersOf(module)[parameter];
  }
  const before = history.steps.length;
  await flow.run();
  if (version !== history.current) return;
  const [read, smooth, warm] = ['read', 'smooth', 'warm'].map((name) => flow.runOf(name));
  const data = { days: read.to.days.value, smooth: smooth.to.days.value, months: warm.to.months.value };
  const svg = drawChart(data, flow.pipelineOf().parametersOf('chart'));
  document.querySelector('img').src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  const ran = history.steps
    .slice(before)
    .filter(({ how }) => how?.module)
    .map(({ label }) => label);
  document.querySelector('output').textContent = `Ran: ${ran.join(', ') || 'nothing'}`;
  localStorage.setItem('warm-days', history.save());
}

history.subscribe(show);
document.querySelector('aside').append(versionTree(history));
show();
