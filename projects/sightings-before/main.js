const out = document.body;

const text = `species,habitat,week,birds
Bobolink,grassland,18,4
Wood Thrush,woodland,19,2
Bobolink,grassland,22,7
Indigo Bunting,woodland,23,3
Wood Thrush,woodland,24,5`;

function readTable(text) {
  const [names, ...lines] = text.split('\n').map((line) => line.split(','));
  const valueOf = (cell) => (Number.isNaN(Number(cell)) ? cell : Number(cell));
  return lines.map((cells) => Object.fromEntries(names.map((name, i) => [name, valueOf(cells[i])])));
}

function chooseWeeks(rows, from) {
  return rows.filter(({ week }) => week >= from);
}

function countBirds(rows) {
  const counts = new Map();
  for (const { habitat, birds } of rows) counts.set(habitat, (counts.get(habitat) ?? 0) + birds);
  return [...counts].map(([habitat, birds]) => ({ habitat, birds }));
}

const form = document.createElement('form');
form.innerHTML = '<label>From week <input name="from" type="range" min="18" max="24" value="18"></label>';

const chart = document.createElement('div');
chart.className = 'bars';

function drawChart(bars) {
  const elements = bars.map(({ habitat, birds }) => {
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.textContent = `${habitat} ${birds}`;
    bar.style.width = `${100 + 25 * birds}px`;
    return bar;
  });
  chart.replaceChildren(...elements);
}

out.append(form, chart);

function update() {
  const rows = readTable(text);
  const chosen = chooseWeeks(rows, form.querySelector('input').valueAsNumber);
  drawChart(countBirds(chosen));
}
form.addEventListener('input', update);
update();
