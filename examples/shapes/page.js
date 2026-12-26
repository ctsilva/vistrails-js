/**
 * The shapes example of the VisTrails SDK: a drawing app that remembers everything. Its state is a list
 * of shapes.
 */
import { History } from '@vistrails/history';
import { ProvenancePanel } from '@vistrails/provenance-view';
import '@vistrails/provenance-view/theme.css';
import '@vistrails/provenance-view/style.css';

const name = document.getElementById('who');
name.value = localStorage.getItem('shapes-who') ?? name.value;

const saved = localStorage.getItem('shapes');
const history = saved ? History.open(saved, { who: name.value }) : History.start([], { who: name.value });
history.subscribe(() => localStorage.setItem('shapes', history.save()));

name.onchange = () => {
  history.who = name.value;
  localStorage.setItem('shapes-who', name.value);
  panel.show(history);
};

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
const drawingAsText = () => new XMLSerializer().serializeToString(canvas);

function update() {
  draw(history.state);
  // For the gallery. Saying something about a version calls this again, and then there is a picture.
  if (!history.current.annotations.picture)
    history.annotate(history.current, { picture: 'data:image/svg+xml,' + encodeURIComponent(drawingAsText()) });
}
history.subscribe(update);
update();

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

const say = (text) => (document.querySelector('output').textContent = text);

/** A picture is not a version, but it is made from one. */
function makePicture() {
  const svg = drawingAsText();
  const step = history.record({ from: { shapes: history.current }, to: { svg }, label: 'Picture' });
  const labels = history.trace(step).map(({ label }) => label);
  say(`This picture comes from: ${labels.slice(0, -1).join(' → ')}`);
}

function saveFile() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([history.save()], { type: 'application/json' }));
  link.download = 'shapes.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Add what is in a file, for example of someone who continued this drawing. Nothing here is replaced. */
document.getElementById('file').onchange = async ({ target }) => {
  const [file] = target.files;
  target.value = '';
  if (!file) return;
  try {
    const count = history.versions.length;
    history.go(history.merge(History.open(await file.text())));
    say(`${file.name} had ${history.versions.length - count} new versions`);
  } catch (error) {
    say(`${file.name} could not be opened. ${error.message}`);
  }
};

const buttons = {
  box: () => add('box'),
  triangle: () => add('triangle'),
  undo: () => history.undo(),
  redo: () => history.redo(),
  picture: makePicture,
  save: saveFile,
  open: () => document.getElementById('file').click(),
};
for (const [id, onclick] of Object.entries(buttons)) document.getElementById(id).onclick = onclick;

const panel = new ProvenancePanel({
  describe: ({ who }) => ({ detail: who === history.who ? '' : who }),
});
panel.show(history);
panel.setOpen(true);
document.querySelector('aside').append(panel.element);
