/**
 * The shapes example of the VisTrails SDK: a drawing app that remembers everything. Its state is a list
 * of shapes.
 */
import { History } from '@vistrails/history';
import { versionTree } from './version-tree.js';

const saved = localStorage.getItem('shapes');
const history = saved ? History.open(saved, { who: 'Ana' }) : History.start([], { who: 'Ana' });
history.subscribe(() => localStorage.setItem('shapes', history.save()));

// The drawing. Nothing here knows about versions

const POINTS = { box: '0,0 50,0 50,50 0,50', triangle: '25,0 50,50 0,50' };
const canvas = document.querySelector('svg');

function draw(shapes) {
  canvas.innerHTML = shapes
    .map(
      ({ id, kind, x, y, hue }) =>
        `<polygon data-id="${id}" points="${POINTS[kind]}" transform="translate(${x} ${y})" fill="hsl(${hue} 60% 55%)"/>`,
    )
    .join('');
}
history.subscribe(() => draw(history.state));
draw(history.state);

// What people can do. Each of these makes a version

function add(kind) {
  const place = 20 + 25 * history.state.length;
  const shape = { id: crypto.randomUUID(), kind, x: place % 430, y: place % 250, hue: Math.floor(360 * Math.random()) };
  history.change(`Add ${kind}`, [...history.state, shape], { how: { add: shape.id } });
}
const moved = (shape, x, y) => history.state.map((other) => (other === shape ? { ...shape, x, y } : other));

let drag;
canvas.onpointerdown = (event) => {
  const shape = history.state.find(({ id }) => id === event.target.dataset.id);
  if (!shape) return;
  canvas.setPointerCapture(event.pointerId);
  const start = pointAt(event);
  drag = (event) => {
    const { x, y } = pointAt(event);
    return [shape, Math.round(shape.x + x - start.x), Math.round(shape.y + y - start.y)];
  };
};
canvas.onpointermove = (event) => drag && draw(moved(...drag(event)));
canvas.onpointerup = (event) => {
  if (!drag) return;
  const [shape, x, y] = drag(event);
  drag = undefined;
  history.change(`Move ${shape.kind}`, moved(shape, x, y), { how: { move: shape.id, to: [x, y] } });
};
canvas.onpointercancel = () => {
  drag = undefined;
  draw(history.state);
};
canvas.ondblclick = (event) => {
  const [shape] = document.elementsFromPoint(event.clientX, event.clientY);
  const { id, kind } = history.state.find(({ id }) => id === shape.dataset.id) ?? {};
  if (id)
    history.change(
      `Delete ${kind}`,
      history.state.filter((other) => other.id !== id),
      { how: { delete: id } },
    );
};
const pointAt = ({ clientX, clientY }) =>
  new DOMPoint(clientX, clientY).matrixTransform(canvas.getScreenCTM().inverse());

/** A picture is not a version, but it is made from one. */
function makePicture() {
  const svg = new XMLSerializer().serializeToString(canvas);
  const step = history.record({ from: { shapes: history.current }, to: { svg }, label: 'Picture' });
  const labels = history.trace(step).map(({ label }) => label);
  document.querySelector('output').textContent = `This picture comes from: ${labels.slice(0, -1).join(' → ')}`;
}

const buttons = {
  box: () => add('box'),
  triangle: () => add('triangle'),
  undo: () => history.undo(),
  redo: () => history.redo(),
  picture: makePicture,
};
for (const [id, onclick] of Object.entries(buttons)) document.getElementById(id).onclick = onclick;
document.querySelector('aside').append(versionTree(history));
