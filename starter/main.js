import { defineModule, listOf } from '@vistrails/dataflow';
import { Pipeline } from '@vistrails/dataflow';
import { startApp } from '@vistrails/app';

const out = document.body;

const daily = listOf('days');
const monthly = listOf('months');

const readDays = defineModule({
  name: 'read-days',
  title: 'Read days',
  outputs: { days: daily },
  defaults: { values: [] },
  run: (_, { values }) => ({ outputs: { days: values } }),
});

// The mean of each day and the days around it
const smoothDays = defineModule({
  name: 'smooth-days',
  title: 'Smooth',
  inputs: { days: daily },
  outputs: { days: daily },
  defaults: { reach: 3 },
  run({ days }, { reach }) {
    const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const around = (day) => days.slice(Math.max(0, day - reach), day + reach + 1);
    return { outputs: { days: days.map((_, day) => mean(around(day))) } };
  },
});

const countWarmDays = defineModule({
  name: 'count-warm-days',
  title: 'Count warm days',
  inputs: { days: daily },
  outputs: { months: monthly },
  defaults: { limit: 18 },
  run({ days }, { limit }) {
    const months = Array(12).fill(0);
    const pairs = [];
    days.forEach((value, day) => {
      if (value < limit) return;
      const month = new Date(Date.UTC(2025, 0, 1 + day)).getUTCMonth();
      months[month] += 1;
      pairs.push(day, month);
    });
    // Which day was counted in which month. We use this in step 7.
    const map = { kind: 'pairs', pairs: Uint32Array.from(pairs) };
    return { outputs: { months }, relations: [{ input: 'days', from: 'days', output: 'months', to: 'months', map }] };
  },
});

const chart = defineModule({
  name: 'chart',
  title: 'Chart',
  inputs: { days: daily, smooth: daily, months: monthly },
  defaults: { color: '#d2691e' },
});

const year = Array.from({ length: 365 }, (_, day) => {
  const season = 12 - 11 * Math.cos((day / 365) * 2 * Math.PI);
  return Math.round(10 * (season + 5 * Math.sin(day * day))) / 10;
});

const pipeline = new Pipeline([readDays, smoothDays, countWarmDays, chart])
  .add('read', readDays, { values: year })
  .add('smooth', smoothDays, { reach: 3 })
  .add('warm', countWarmDays, { limit: 18 })
  .add('chart', chart, { color: '#d2691e' })
  .connect('read.days', 'smooth.days')
  .connect('smooth.days', 'warm.days')
  .connect('read.days', 'chart.days')
  .connect('smooth.days', 'chart.smooth')
  .connect('warm.months', 'chart.months');

const picture = new Image();
picture.alt = 'Temperatures of a year, and the number of warm days per month';

function drawChart({ days, smooth, months }, { color }) {
  const line = (values) => values.map((value, day) => `${(day * 640) / 365},${150 - 4 * value}`).join(' ');
  const bars = months.map((count, month) => {
    const x = (month * 640) / 12;
    const label = `<text x="${x + 20}" y="${225 - 1.5 * count}">${count || ''}</text>`;
    return `<rect x="${x + 4}" y="${230 - 1.5 * count}" width="45" height="${1.5 * count}" fill="${color}"/>${label}`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" font-family="sans-serif" font-size="11">
    <polyline points="${line(days)}" fill="none" stroke="#b8c7d3"/>
    <polyline points="${line(smooth)}" fill="none" stroke="${color}" stroke-width="2"/>
    ${bars.join('')}</svg>`;
  picture.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
  return picture.src;
}

const app = await startApp({ pipeline, views: { chart: drawChart } });
out.append(picture);

const form = document.createElement('form');
form.innerHTML = `
  <label>Smoothing <input name="smooth.reach" type="range" min="0" max="30"></label>
  <label>Warm from <input name="warm.limit" type="range" min="10" max="26"></label>
  <label>Color <input name="chart.color" type="color"></label>`;
app.bind(form);
out.append(form);

app.panel.setOpen(true);
out.append(app.panel.element);
