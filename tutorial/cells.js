/**
 * @module Cells
 * Turns every `<figure class="cell">` of a page into code that can be edited and run.
 *
 * The cells of a page share their top-level names, as in a notebook, so together they are one file. Those with
 * `data-app` make up the app, and `<figure class="cell" data-whole>` shows them as that file. The other cells only
 * look at something.
 *
 * Those with `data-yours` are for an exercise. They are only in that file if someone asks for their own changes.
 *
 * A `<figure class="diagram">` is a picture of what the cells define, see `diagrams.js`.
 *
 * Cells get two names from here: `out`, the element below the code, and `show(value)`, which writes a value there.
 */
import { javascript } from '@codemirror/lang-javascript';
import { basicSetup, EditorView } from 'codemirror';
import * as app from '@vistrails/app';
import * as dataflow from '@vistrails/dataflow';
import * as history from '@vistrails/history';
import * as editor from '@vistrails/editor';
import * as provenanceView from '@vistrails/provenance-view';
import * as runner from '@vistrails/runner';
import { drawDiagrams } from './diagrams.js';

/** What cells can import. Autark is large, so only pages that use it load it. */
const PACKAGES = {
  '@urban-toolkit/autk-map': () => import('@urban-toolkit/autk-map'),
  '@vistrails/app': () => app,
  '@vistrails/dataflow': () => dataflow,
  '@vistrails/history': () => history,
  '@vistrails/editor': () => editor,
  '@vistrails/provenance-view': () => provenanceView,
  '@vistrails/runner': () => runner,
};
const AsyncFunction = (async () => {}).constructor;
const IMPORT = /^import (\{[^}]*\}) from '([^']+)';/gm;
/** A declaration at the start of a line: a function or class, one name, or several in braces or brackets. */
const DECLARATION = /^(?:(?:async )?function|class|const|let) (?:([\w$]+)|[{[]([^}\]]*)[}\]])/gm;

/** What the cells declared so far. */
const scope = {};
const cells = [];
/** Cells run one after another, in the order in which they were asked for. */
let queue = Promise.resolve();

const create = (tag, properties, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

function namesIn(code) {
  const names = [...code.matchAll(DECLARATION)].flatMap(([, name, several]) =>
    name ? [name] : several.split(',').map((part) => part.split(':').at(-1).split('=')[0].trim()),
  );
  return names.filter(Boolean);
}

/** Run code with the names in `scope`, and add the ones that it declares. */
async function evaluate(code, { scope, out, show }) {
  const body = code.replace(IMPORT, (_, names, name) => {
    if (!PACKAGES[name]) throw Error(`These pages only have ${Object.keys(PACKAGES).join(', ')}`);
    return `const ${names} = await packages['${name}']();`;
  });
  const declared = namesIn(body);
  const given = { ...scope, out, show, packages: PACKAGES };
  for (const name of declared) delete given[name];
  const run = new AsyncFunction(...Object.keys(given), `${body}\nreturn { ${declared.join(', ')} };`);
  Object.assign(scope, await run(...Object.values(given)));
}

const button = (text, onclick, className = '') => create('button', { type: 'button', onclick, className }, text);

/** Run cells in their order, up to the first one that fails. */
async function runAll(several) {
  for (const cell of several) if (!(await cell.execute())) return;
}

function setUp(figure, code) {
  const title = figure.dataset.title;
  const isWhole = 'whole' in figure.dataset;
  const out = create('div', { className: 'out' });
  const state = create('span', { className: 'state', role: 'status' });
  const editorElement = create('div', { className: 'editor' });
  /** The code that made the output, and how that went. */
  let ran;
  let verdict = '';
  const editor = new EditorView({
    doc: code,
    parent: editorElement,
    extensions: [
      basicSetup,
      javascript(),
      EditorView.contentAttributes.of({ 'aria-label': `Code: ${title}` }),
      EditorView.updateListener.of(({ docChanged }) => {
        if (docChanged && ran !== undefined) tell(currentCode() === ran ? '' : 'The code changed. Run it again');
      }),
    ],
  });
  const currentCode = () => editor.state.doc.toString();
  const replaceCode = (insert) => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert } });

  /** @param problem - Why the output is not to be trusted. */
  function tell(problem = '') {
    figure.toggleAttribute('data-stale', problem !== '');
    state.textContent = problem || verdict;
  }
  function finish(name, text) {
    figure.dataset.state = name;
    verdict = text;
    tell();
  }
  const show = (value) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    out.append(value instanceof Node ? value : create('pre', {}, text ?? String(value)));
  };

  const cell = {
    figure,
    currentCode,
    /** An earlier cell is different now. */
    expire: () => ran !== undefined && !isWhole && tell('A cell above changed. Run this again'),
    /** @returns Whether it worked. */
    async execute() {
      const now = currentCode();
      const isOther = ran !== undefined && ran !== now;
      ran = now;
      out.replaceChildren();
      finish('running', 'Running…');
      let isDone = true;
      try {
        await evaluate(now, { scope, out, show });
        if ('app' in figure.dataset) await (await redraw)?.(scope);
        finish('done', 'Done');
      } catch (error) {
        isDone = false;
        console.error(error);
        out.append(create('pre', { className: 'error' }, String(error)));
        finish('failed', 'Failed');
      }
      // Someone can type while it runs.
      if (currentCode() !== now) tell('The code changed. Run it again');
      if (!isWhole && (isOther || !isDone)) for (const later of cells.slice(cells.indexOf(cell) + 1)) later.expire();
      return isDone;
    },
  };
  cells.push(cell);
  const ask = (several) => (queue = queue.then(() => runAll(several)));
  const run = () => ask([cell]);
  const buttons = [button('Run', run, 'run')];
  // The whole app needs nothing from the cells before it.
  if (isWhole) buttons.push(button('Use my changes', () => replaceCode(assemble(yours()))));
  else if (cells.length > 1)
    buttons.push(button('Run all up to here', () => ask(cells.slice(0, cells.indexOf(cell) + 1)), 'all'));
  buttons.push(button('Reset code', () => replaceCode(code)));
  editorElement.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      event.stopPropagation();
      run();
    },
    { capture: true },
  );
  figure.replaceChildren(
    create('figcaption', {}, title),
    editorElement,
    create('div', { className: 'bar' }, ...buttons, state),
    out,
  );
}

/** The code in a figure, without the indentation that it has in the page. */
function codeOf(figure) {
  const lines = figure.querySelector('script').textContent.trimEnd().split('\n');
  const first = lines.findIndex((line) => line.trim());
  const indentation = lines[first].search(/\S/);
  return lines
    .slice(first)
    .map((line) => line.slice(indentation))
    .join('\n');
}

/** Put cells together as one file, with the imports at the top. */
function assemble(codes) {
  const imports = codes.flatMap((code) => code.match(IMPORT) ?? []).join('\n');
  return [imports, ...codes.map((code) => code.replace(IMPORT, '').trim())].join('\n\n');
}

/** The code of the app as it is in the cells now, with the exercises. */
function yours() {
  const isPart = ({ figure: { dataset } }) => 'app' in dataset || 'yours' in dataset;
  return cells.filter(isPart).map((cell) => cell.currentCode());
}

const figures = [...document.querySelectorAll('figure.cell')];
const parts = figures.filter(({ dataset }) => 'app' in dataset).map(codeOf);
const whole = assemble(parts);
/** Draws the pictures again. The tutorial works without them too. */
const redraw = drawDiagrams(parts, { evaluate, namesIn, codeOf }).catch((error) => console.error(error));
for (const figure of figures) setUp(figure, 'whole' in figure.dataset ? whole : codeOf(figure));
