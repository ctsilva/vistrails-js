/**
 * Shows any file of steps. Only `FORMATS` knows about an app: it can compare data that it recognizes.
 */
import { readWorkflow } from './formats.mjs';
import { countLines, place, shorten, stepOf, walkBack, withNext } from './graph.mjs';
import { compareWorkflows } from './notebook.mjs';

const FORMATS = [{ title: 'As a workflow', read: readWorkflow, compare: compareWorkflows }];

const { title, steps, data, labels, bookmarks, pictures } = JSON.parse(document.querySelector('#data').textContent);
const [nav, main, aside, next] = ['nav', 'main', 'aside', 'input'].map((name) => document.querySelector(name));
const marked = new Set(Object.keys(bookmarks).map(stepOf));
const dateOf = ({ when }) => (when ? new Date(when).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '');
const labelOf = (hash) => labels[hash] ?? hash.slice(7, 15);
const cut = (text, length) => (text.length > length ? text.slice(0, length - 1) + '…' : text);

let shown;
let current;
let other;
let isComparing = false;

function element(name, properties = {}, ...children) {
  const made = Object.assign(document.createElement(name), properties);
  made.append(...children.filter((child) => child !== undefined));
  return made;
}

function svg(name, attributes = {}, ...children) {
  const made = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
  made.append(...children);
  return made;
}

function choose(hash) {
  if (isComparing) other = hash;
  else [current, other] = [hash, undefined];
  isComparing = false;
  draw();
}

function draw() {
  for (const button of nav.children) button.setAttribute('aria-current', String(button.value === shown));
  drawGraph();
  drawStep();
}

function drawGraph() {
  const back = shown ? walkBack(steps, stepOf(shown)) : new Set(Object.keys(steps));
  const chosen = next.checked ? withNext(steps, back) : back;
  const { nodes, links, rows, columns } = place(
    shorten(steps, chosen, (hash) => marked.has(hash) || hash === current || hash === other),
  );
  const at = new Map(nodes.map((node) => [node.hash, [20 + node.column * 230, 20 + node.row * 78]]));
  const drawing = svg('svg', { width: 20 + columns * 230, height: 20 + rows * 78 });
  for (const { from, to, skipped } of links) {
    const [[x1, y1], [x2, y2]] = [at.get(from), at.get(to)];
    drawing.append(
      svg('path', { d: `M${x1 + 105} ${y1 + 46}C${x1 + 105} ${y1 + 66} ${x2 + 105} ${y2 - 20} ${x2 + 105} ${y2}` }),
    );
    if (skipped) drawing.append(svg('text', { x: x2 + 112, y: y2 - 6, class: 'date' }, `+${skipped}`));
  }
  for (const [hash, [x, y]] of at) {
    const step = steps[hash];
    const group = svg(
      'g',
      {
        transform: `translate(${x} ${y})`,
        tabindex: 0,
        role: 'button',
        class: hash === current ? 'chosen' : hash === other ? 'other' : '',
      },
      svg('title', {}, labelOf(hash)),
      svg('rect', { width: 210, height: 46, rx: 6 }),
      svg('text', { x: 10, y: 19 }, cut(labelOf(hash), 31)),
      svg('text', { x: 10, y: 36, class: 'date' }, [step.who, dateOf(step)].filter(Boolean).join(' · ')),
    );
    group.onclick = () => choose(hash);
    group.onkeydown = ({ key }) => key === 'Enter' && choose(hash);
    drawing.append(group);
  }
  main.replaceChildren(drawing);
}

function drawStep() {
  const { from = {}, to = {}, how, who, when } = steps[current];
  const row = (name, value) => [element('dt', {}, name), element('dd', {}, value)];
  const parts = [
    element('h1', {}, labelOf(current)),
    element(
      'dl',
      {},
      ...row('Who', who ?? 'Not recorded'),
      ...row('When', when ? new Date(when).toLocaleString() : 'Not recorded'),
      ...row('Step', current.slice(7, 19)),
    ),
    element(
      'button',
      { type: 'button', onclick: startComparing },
      isComparing ? 'Now click another step…' : 'Compare with another step',
    ),
  ];
  if (pictures[current]) parts.splice(1, 0, element('img', { src: pictures[current], alt: '' }));
  if (other) parts.push(...comparison(steps[other], steps[current]));
  parts.push(element('h2', {}, 'From'));
  for (const [name, reference] of Object.entries(from).flatMap(([key, all]) => [all].flat().map((one) => [key, one]))) {
    const hash = stepOf(reference);
    parts.push(
      element(
        'div',
        {},
        name + ' ← ',
        element('button', { type: 'button', onclick: () => choose(hash) }, labelOf(hash)),
      ),
    );
  }
  if (!Object.keys(from).length) parts.push(element('small', {}, 'Nothing that was recorded'));
  if (how)
    parts.push(element('h2', {}, 'How'), element('pre', {}, JSON.stringify(how, null, 2).replaceAll('\\n', '\n')));
  parts.push(element('h2', {}, 'To'));
  for (const [name, hash] of Object.entries(to)) {
    const text = data[hash];
    parts.push(
      element('div', {}, name, element('br'), element('small', {}, hash?.slice(0, 19) ?? 'Content not recorded')),
    );
    if (text !== undefined) parts.push(element('pre', {}, cut(text, 20_000)));
    for (const [twin, step] of Object.entries(steps))
      if (hash && twin !== current && Object.values(step.to ?? {}).includes(hash))
        parts.push(
          element(
            'div',
            {},
            'Same data: ',
            element('button', { type: 'button', onclick: () => choose(twin) }, labelOf(twin)),
          ),
        );
  }
  if (!Object.keys(to).length) parts.push(element('small', {}, 'Nothing'));
  aside.replaceChildren(...parts);
}

function startComparing() {
  isComparing = true;
  drawStep();
}

/** Compares results with the same name, or the only ones. */
function comparison(before, after) {
  const parts = [element('h2', {}, `What differs from “${labelOf(other)}”`)];
  const [old, now] = [before.to ?? {}, after.to ?? {}];
  const isSingle = Object.keys(old).length === 1 && Object.keys(now).length === 1;
  const pairs = isSingle
    ? [[Object.keys(old)[0], Object.keys(now)[0]]]
    : Object.keys(now)
        .filter((n) => n in old)
        .map((n) => [n, n]);
  if (!pairs.length) parts.push(element('small', {}, 'They have no results to compare'));
  for (const [oldName, name] of pairs) {
    if (old[oldName] && old[oldName] === now[name]) {
      parts.push(element('p', {}, `${name}: the same data`));
      continue;
    }
    const texts = [data[old[oldName]], data[now[name]]];
    if (texts.includes(undefined)) {
      parts.push(element('p', {}, `${name}: the content was not recorded`));
      continue;
    }
    const { removed, added } = countLines(...texts);
    parts.push(element('p', {}, `As text: ${removed} lines removed, ${added} added`));
    for (const { title: words, read, compare } of FORMATS) {
      const values = texts.map(read);
      if (values.includes(undefined)) continue;
      const found = compare(...values);
      parts.push(
        element('p', {}, words + ':'),
        element('ul', {}, ...(found.length ? found : ['No difference']).map((text) => element('li', {}, text))),
      );
    }
  }
  return parts;
}

document.title = `Provenance of ${title}`;
document.querySelector('h1').textContent = title;
document.querySelector('header small').textContent = `${Object.keys(steps).length} steps`;
const sizes = new Map(Object.keys(bookmarks).map((reference) => [reference, walkBack(steps, stepOf(reference)).size]));
sizes.set('', Object.keys(steps).length);
const results = [['', 'Everything'], ...Object.entries(bookmarks)];
for (const [reference, name] of results.sort(([a], [b]) => sizes.get(b) - sizes.get(a))) {
  const show = () => {
    shown = reference;
    current = reference ? stepOf(reference) : Object.keys(steps).at(-1);
    other = undefined;
    isComparing = false;
    draw();
  };
  nav.append(
    element(
      'button',
      { type: 'button', value: reference, onclick: show },
      name,
      ' ',
      element('small', {}, String(sizes.get(reference))),
    ),
  );
}
next.onchange = draw;
nav.firstElementChild?.click();
