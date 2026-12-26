/**
 * @module Cells
 * Turns every `<figure class="cell">` of a page into code that can be edited and run.
 *
 * The cells of a page share their top-level names, as in a notebook, so together they are one file. Those with
 * `data-app` make up the app, and `<figure class="cell" data-whole>` shows them as that file. The other cells only
 * look at something.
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

/** Run code with the names of earlier cells, and keep the ones that it declares. */
async function evaluate(code, out, show) {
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

function setUp(figure, code) {
  const title = figure.dataset.title;
  const out = create('div', { className: 'out' });
  const state = create('span', { className: 'state', role: 'status' });
  const editorElement = create('div', { className: 'editor' });
  const editor = new EditorView({
    doc: code,
    parent: editorElement,
    extensions: [basicSetup, javascript(), EditorView.contentAttributes.of({ 'aria-label': `Code: ${title}` })],
  });

  const show = (value) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    out.append(value instanceof Node ? value : create('pre', {}, text ?? String(value)));
  };
  async function execute() {
    out.replaceChildren();
    figure.dataset.state = 'running';
    state.textContent = 'Running…';
    try {
      await evaluate(editor.state.doc.toString(), out, show);
      figure.dataset.state = 'done';
      state.textContent = 'Done';
    } catch (error) {
      console.error(error);
      out.append(create('pre', { className: 'error' }, String(error)));
      figure.dataset.state = 'failed';
      state.textContent = 'Failed';
    }
  }
  const run = () => (queue = queue.then(execute));
  const index = cells.push(run) - 1;
  const button = (text, onclick, className = '') => create('button', { type: 'button', onclick, className }, text);
  const reset = () => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
  const buttons = [button('Run', run, 'run'), button('Reset', reset)];
  // The whole app needs nothing from the cells before it.
  if (index && !('whole' in figure.dataset))
    buttons.splice(
      1,
      0,
      button('Run all up to here', () => cells.slice(0, index + 1).forEach((each) => each()), 'all'),
    );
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

const figures = [...document.querySelectorAll('figure.cell')];
const appCells = figures.filter(({ dataset }) => 'app' in dataset).map(codeOf);
// Imports go to the top of a file.
const imports = appCells.flatMap((code) => code.match(IMPORT) ?? []).join('\n');
const whole = [imports, ...appCells.map((code) => code.replace(IMPORT, '').trim())].join('\n\n');
for (const figure of figures) setUp(figure, 'whole' in figure.dataset ? whole : codeOf(figure));
