/**
 * @module Diagrams
 * Pictures of modules, pipelines, versions and relations, for the text of a tutorial.
 *
 * A `<figure class="diagram">` has a line of code that says what to show, such as `show(modules(smoothDays))`. It uses
 * the names of the cells, so a picture always agrees with the code. Pipelines and versions look as in the panel.
 *
 * Each function here returns one that draws into an element of the page, and returns a description for people who do
 * not see the picture, unless its text says it all.
 */
import { linesOf, titleOf } from '../packages/provenance-view/src/words.ts';
import { PipelineGraph } from '../packages/provenance-view/src/pipeline-graph.ts';
import { VersionTree } from '../packages/provenance-view/src/version-tree.ts';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const nothing = () => {};

function create(tag, className, ...children) {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

/** Module types side by side, with the names of their ports and parameters. */
const modules =
  (...types) =>
  (container) => {
    const captions = ['Inputs', 'Parameters', 'Outputs'].map((text) => create('span', 'caption', text));
    const parts = create('div', 'parts', ...captions, ...types.map(moduleParts));
    parts.style.setProperty('--count', types.length);
    container.replaceChildren(parts);
  };

function moduleParts({ name, title, inputs, outputs, parameters = {}, defaults = {} }) {
  const names = [...new Set([...Object.keys(defaults), ...Object.keys(parameters)])];
  const box = create('div', 'box', create('b', '', title ?? name), create('small', '', names.join(', ')));
  return create('div', 'part', portList('inputs', inputs), box, portList('outputs', outputs));
}

function portList(className, ports) {
  const items = Object.entries(ports).map(([name, port]) => {
    const type = (port.type ?? port).name;
    return create('li', '', name, type === name ? '' : create('small', '', ` ${type}`));
  });
  return items.length ? create('ul', className, ...items) : create('span', `${className} none`, 'none');
}

/**
 * A pipeline, as in the dataflow of the panel.
 * @param changed - A module that was changed. It has to run again, and so does what comes after it.
 */
const flow =
  (pipeline, { changed } = {}) =>
  (container) => {
    const outdated = new Set(changed && [changed]);
    // A set also visits what is added on the way.
    for (const name of outdated)
      for (const { from, to } of pipeline.connections) if (from.module === name) outdated.add(to.module);
    // Views do not run. The app draws them.
    const isOutdated = ({ name }) => outdated.has(name) && Object.keys(pipeline.typeOf(name).outputs).length > 0;
    const statuses = new Map(pipeline.modules.map((module) => [module.name, isOutdated(module) ? 'outdated' : 'done']));
    const graph = new PipelineGraph(container, {
      title: (module) => titleOf(pipeline, module),
      detail: (module) => linesOf(pipeline, module).join(' · '),
      select: nothing,
      isOpen: () => false,
      toggle: nothing,
    });
    graph.draw(pipeline, statuses);
    const lines = pipeline.connections.map(
      ({ from, to }) => `${titleOf(pipeline, from.module)} to ${titleOf(pipeline, to.module)}`,
    );
    return `Connections: ${lines.join(', ')}`;
  };

/**
 * A version tree, as in the panel.
 * @param detailOf - The second line of a version.
 */
const versions =
  (history, detailOf = () => '') =>
  (container) => {
    // As if all were found by a search, so that none is folded away.
    const found = new Set(history.versions.map(({ id }) => id));
    new VersionTree(container).draw(history, { detailOf, select: nothing, found, showsHidden: true, isPreview: false });
    const lines = history.versions.map(({ label, parent }) => (parent ? `${label}, from ${parent.label}` : label));
    return `Versions: ${lines.join('; ')}`;
  };

/** Sizes in the picture of a relation */
const ROW = 30;
const WIDTH = 600;
const LEFT = 230;
const RIGHT = 420;

/**
 * Which elements became which.
 * @param from - `title` and `items`, as texts.
 * @param to - The same for the results.
 * @param pairs - Positions in both lists.
 * @param traced - The position of a result. What led to it stands out.
 */
const relation =
  ({ from, to, pairs, traced }) =>
  (container) => {
    const height = ROW * (1 + Math.max(from.items.length, to.items.length));
    const svg = createSvg('svg', { viewBox: `0 0 ${WIDTH} ${height}`, class: 'relation' });
    const middle = ({ items }, i) => ROW + (height - ROW) * ((i + 0.5) / items.length);
    const isTraced = ([, result]) => result === traced;
    const sources = new Set(pairs.filter(isTraced).map(([source]) => source));
    const line = (pair) => {
      const ends = { x1: LEFT, y1: middle(from, pair[0]), x2: RIGHT, y2: middle(to, pair[1]) };
      return createSvg('line', { ...ends, class: isTraced(pair) ? 'traced' : '' });
    };
    const column = (list, x, width, has) => [
      createSvg('text', { x: x + width / 2, y: 16, class: 'caption' }, list.title),
      ...list.items.flatMap((text, i) => {
        const y = middle(list, i);
        const box = { x, y: y - 12, width, height: 24, rx: 4, class: has(i) ? 'traced' : '' };
        return [createSvg('rect', box), createSvg('text', { x: x + width / 2, y: y + 4 }, text)];
      }),
    ];
    svg.append(
      ...pairs.map(line),
      ...column(from, 1, LEFT - 1, (i) => sources.has(i)),
      ...column(to, RIGHT, WIDTH - RIGHT - 1, (i) => i === traced),
    );
    container.replaceChildren(svg);
    return pairs.map(([source, result]) => `${from.items[source]} became part of ${to.items[result]}`).join('; ');
  };

function createSvg(tag, attributes, text = '') {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.textContent = text;
  return element;
}

/** What the code of a picture can use. */
const DRAWINGS = { modules, flow, versions, relation };

/**
 * Draw all pictures of the page, before any cell runs.
 * @param codes - The cells of the app, in order. As many of them run as the pictures need, unseen.
 * @param evaluate - Runs code with a scope, and adds to it what the code declares.
 * @param namesIn - The names that code declares.
 * @param codeOf - The code in a figure.
 * @returns Draws them again, with the names that cells declared since.
 */
export async function drawDiagrams(codes, { evaluate, namesIn, codeOf }) {
  const diagrams = [...document.querySelectorAll('figure.diagram')].map((figure) => {
    const code = codeOf(figure);
    const container = create('div', 'drawing pv-panel');
    figure.querySelector('script').replaceWith(container);
    return { code, container };
  });
  const original = {};

  async function draw({ code, container }, scope) {
    let drawing;
    await evaluate(code, { scope: { ...scope, ...DRAWINGS }, out: undefined, show: (value) => (drawing = value) });
    const description = drawing(container);
    if (!description) return;
    container.role = 'img';
    container.ariaLabel = description;
    // It looks like the panel, but there is nothing to click.
    for (const child of container.children) child.inert = true;
  }

  let done = 0;
  for (const diagram of diagrams) {
    // Trying it does not tell what is missing: `pipeline` is also a section of the page, and `blur` a function of the browser.
    const words = new Set(diagram.code.replace(/'[^']*'/g, '').match(/[\w$]+/g));
    const end = codes.findLastIndex((code) => namesIn(code).some((name) => words.has(name))) + 1;
    for (; done < end; done++) await evaluate(codes[done], { scope: original, out: create('div', ''), show: nothing });
    await draw(diagram, original);
  }

  return async (scope) => {
    // While someone changes the code, a picture may not be possible. Then it stays as it was.
    for (const diagram of diagrams) await draw(diagram, { ...original, ...scope }).catch(nothing);
  };
}
