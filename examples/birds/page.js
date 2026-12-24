/**
 * @module BirdsPage
 * A small app on tables.
 *
 * The form sets parameters of the pipeline, and the result is a preview until it is accepted. The color belongs to the
 * chart, which is a view, so changing it runs nothing and needs no decision.
 */
import { startApp } from '@vistrails/app';
import { birdsPerHabitat } from './birds.mjs';

const picture = Object.assign(new Image(320), { alt: 'Birds per habitat' });

/** Draw the bars as an SVG file, which is also the picture of the version. */
function drawChart({ bars }, { color }) {
  const rows = bars.map(
    ({ label, value }, i) =>
      `<text x="4" y="${61 + 60 * i}">${label}</text>` +
      `<rect x="80" y="${46 + 60 * i}" width="${7 * value}" height="20" rx="4" fill="${color}"/>` +
      `<text x="${86 + 7 * value}" y="${61 + 60 * i}">${value}</text>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" font-family="sans-serif" font-size="13">`;
  picture.src = 'data:image/svg+xml,' + encodeURIComponent(svg + rows.join('') + '</svg>');
  return picture.src;
}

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
