# Guide

`@vistrails/dataflow` describes computations, runs them, and records what they did. It works on any kind of data.
`@vistrails/history` remembers the versions and what ran. `@vistrails/runner` runs it all in a Web Worker, and
`@vistrails/provenance-view` shows it.

If your app computes nothing and only needs versions, read [Apps without a pipeline](#apps-without-a-pipeline). That is all.

This is for people who make apps or modules. For those who use an app, there is a [user's guide](USERS-GUIDE.md).

## Four parts

| Question | Here |
| --- | --- |
| What should be computed? | `Pipeline`: modules, their parameters and connections |
| How does it run? | `Engine`: runs what has not run yet, and keeps the results |
| What was computed, and from what? | `ModuleRun`: the record of one module that ran, in `engine.steps` |
| How did the user get here? | `History`: a tree of versions, each with its whole pipeline, and what ran for them |

A `Session` joins them for an app. There is always one current pipeline. The user changes it, it
runs, and the result becomes a version if the user accepts it.

This is the model of [VisTrails](https://www.vistrails.org/): a pipeline is a specification, and the
engine always gets all of it. Unlike VisTrails, a history has one version per accepted result, not
one per change. What the user did is the difference between the pipelines of a version and its parent.

## Terms

- **A module type** is a function from inputs and parameters to outputs. It has a name, a version,
  typed ports, and a `resolve` function that checks the parameters and fills in defaults.
- **A package** is a collection of module types with a name, such as `table`. The names of its types start with it, as in
  `table.sort`.
- **A module** is a module type in a pipeline. It has a name of its own, which it keeps from version
  to version.
- **A composite** is a module type that is made of other modules, see [below](#modules-made-of-modules).
- **A view** is a module without outputs. The app draws its inputs. It never has to run, so changing
  one, such as a color, makes no new version.
- **Data** is any value that never changes. Its `DataType` gives it a content ID, which is a hash,
  and says how many elements it has. Element 12 of a set is simply the one at position 12.
- **A signature** is a hash of a module's type, parameters and the signatures before it. In an
  engine, nothing with a known signature runs again. Equal signatures also mean equal results in another engine, unless
  the module or one before it is [random](#randomness).
- **A relation** says which input elements became which output elements. It is optional. Without it, a
  result can still be traced to modules, but not to elements.

Names of modules are unique in a pipeline, and one type can be there many times under different names. Two module types
cannot have the same name and version, which packages take care of. The `title`, which people see, can be the same.

A pipeline and the record can have different values for one parameter. If a default depends on the
data, the pipeline leaves it open, and the step has the value that was used.

## Example

```js
import { defineModule, Engine, follow, listOf, Pipeline, trace } from '@vistrails/dataflow';

// What flows: lists of numbers. Their elements can be traced.
const numbers = listOf('numbers');

// Three kinds of modules
const read = defineModule({
  name: 'read',
  outputs: { values: numbers },
  defaults: { values: [] },
  run: (_, { values }) => ({ outputs: { values } }),
});
const smooth = defineModule({
  name: 'smooth',
  inputs: { values: numbers },
  outputs: { values: numbers },
  defaults: { weight: 0.5 },
  run({ values }, { weight }) {
    const mix = (value, before) => (1 - weight) * value + weight * before;
    return { outputs: { values: values.map((value, i) => mix(value, values[i - 1] ?? value)) } };
  },
});
const above = defineModule({
  name: 'above',
  inputs: { values: numbers },
  outputs: { values: numbers },
  defaults: { limit: 0 },
  run({ values }, { limit }) {
    const kept = values.flatMap((value, i) => (value > limit ? [i] : []));
    // Says which input became which output, so that results can be traced.
    const pairs = Uint32Array.from(kept.flatMap((i, place) => [i, place]));
    const relation = {
      input: 'values',
      from: 'numbers',
      output: 'values',
      to: 'numbers',
      map: { kind: 'pairs', pairs },
    };
    return { outputs: { values: kept.map((i) => values[i]) }, relations: [relation] };
  },
});
const types = [read, smooth, above];

// What to compute
const pipeline = new Pipeline(types)
  .add('days', read, { values: [12, 20, 28, 24, 10] })
  .add('smooth', smooth, { weight: 0.5 })
  .add('warm', above, { limit: 20 })
  .connect('days.values', 'smooth.values')
  .connect('smooth.values', 'warm.values');

// Compute it
const engine = new Engine(types);
await engine.run(pipeline);
const result = pipeline.output('warm.values');
console.log(await engine.value(result)); // [24, 26]

// Which smoothed day became the second result?
const [origin] = await trace(engine, result, 'numbers', [1]);
console.log(origin.elements); // [3]

// What became of the smoothed days 0 and 2?
const source = pipeline.output('smooth.values');
const found = await follow(engine, { from: source, set: 'numbers', elements: [0, 2] }, { to: result, set: 'numbers' });
console.log(found.elements); // [0]

// Change a setting. Only the last module runs again.
const ran = [];
await engine.run(pipeline.configure('warm', { limit: 15 }), { finished: ({ type }) => ran.push(type) });
console.log(ran); // ['above/1']
```

Pipelines never change. `add`, `configure`, `connect` and `remove` return a new one. It can be
incomplete: modules without all their inputs just do not run. `statusOf(pipeline, engine.steps)` says
which modules are `done`, `outdated`, `incomplete` or `unavailable`. To compute only some modules, name them in
`targets`.

This is [examples/temperatures.mjs](../examples/temperatures.mjs). [examples/birds](../examples/birds) is a
small app: it joins two tables, counts them for a bar chart, and has the panel described below. Open `/examples/birds/`
on the development server, or run `npm run example` to see which rows are behind each bar.

## Packages of modules

As in VisTrails, modules that belong together go into a package:

```js
import { createPackage } from '@vistrails/dataflow';

export const tables = createPackage({
  name: 'table',
  title: 'Tables',
  modules: [read, filter, sort],
});
```

The names of these modules have to start with `table.`, so two packages can both have a `sort`. Pipelines, engines and
sessions take packages and single types: `new Pipeline([tables, images, mySource])`. Two different packages with the same
name are an error. The editor shows each package under its title, if there are several.

To share a package, export it from an npm package, with `@vistrails/dataflow` as a peer dependency. Export its data types
too, so that others can make modules that connect to yours: data fits into an input if their types have the same name.

Versions belong to module types, not to packages. Otherwise, one change in a package would make all its results out of
date.

## Groups

A group shows some modules as one box, which people can open and close:

```js
const grouped = pipeline.group('season', ['join', 'filter'], { title: 'Birds of the season' });
```

It is only a name for these modules. They keep their own names and connections, so your code finds them as before, no
result changes, and nothing runs again. A group needs no new version either. Groups can contain groups, and
`pipeline.ungroup('season')` leaves the modules where they are.

The ports of a group are those of its modules that lead outside. A closed group is one box, so data must not leave it and
come back. If you group the first and the last of three modules, `group` refuses it, and so does `connect` if a new
connection would lead back into a group.

`pipeline.modulesIn(name)` has the modules in a group, and `remove` and `portsOf` take the name of one as well.

## Modules made of modules

A group is one box in one pipeline. To use the same modules in many places, make a type of them:

```js
import { defineComposite, Pipeline } from '@vistrails/dataflow';

const outline = defineComposite({
  name: 'shapes.outline',
  title: 'Outline',
  pipeline: new Pipeline([edges, draw])
    .add('edges', edges)
    .add('draw', draw, { width: 2 })
    .connect('edges.lines', 'draw.lines'),
  inputs: { shape: 'edges.shape' },
  outputs: { image: 'draw.image' },
  parameters: { width: 'draw.width' },
});
```

This is a **composite**, a module type like any other. It can be in a package, in the list of the editor, and in another
composite. Its ports and parameters are those that you choose from the modules inside. One of them can lead to several
places: `inputs: { shape: ['edges.shape', 'fill.shape'] }`. Everything else stays as it is in the definition. Inputs
inside that need data have to be connected or chosen.

An engine never sees composites. It runs `pipeline.expanded`, which has the modules from inside in their place. The
module `draw` in a composite called `panel` has the name `panel/draw` there. So every module inside has a step of its own,
results are shared with the same modules elsewhere, and tracing goes through. Use the expanded pipeline to read:

```js
const { expanded } = app.pipeline;
expanded.parametersOf('panel/draw'); // with defaults of the definition and shared settings
await loadInputs(app.engine, expanded, 'panel/draw');
```

To write, `pipeline.configure` and `app.change` take such names too, and set the parameter of the composite. If the
definition does not have it, they throw an error. In `startApp`, `views` also take these names.

A composite can have views and settings inside. The settings cannot be an output, so views that share them have to be
inside too, or the settings outside.

A pipeline carries the definitions of its composites, also in a file. So it opens without your code for them, as long as
the modules inside are there, and an old version still computes what it did if you change the definition. Increase its
`version` when you do. Two definitions with the same name and version in one pipeline are an error.

`pipeline.compose(group, { name, title })` makes a composite from a group, and `pipeline.expand(name)` makes a group from
a composite. Neither changes a result, so there is no new version.

## Once for each item

To do the same with several things, such as ten scans or the tables of ten years, make a list of them flow through the
pipeline. `itemsOf(type)` describes a list, and `defineEach(type)` makes a module type that runs another one for each item:

```js
import { defineEach, itemsOf } from '@vistrails/dataflow';

const smoothEach = defineEach(smooth); // takes itemsOf(mesh), and gives itemsOf(mesh)
```

Several of them after each other do several things with each item. A module that takes `itemsOf(mesh)` itself puts the results
together, and a view can draw the whole list.

If the module has several inputs, `over` says which ones take a list: `defineEach(align, { over: ['scan', 'pose'] })`. These lists
need the same length, and go together. The other inputs and the parameters are the same for all items.

The type is called `smooth.each` and has the version of `smooth`, unless you give it others. If an item fails, the message says
which one.

A list of meshes has two kinds of elements: the items, in the set `mesh[]`, and the elements inside, such as all `vertices`, one mesh
after the other. `trace` and `follow` work with both, so a point leads back to the scan that it is from, and to the point there.

In the record, this is one run. If one item changes, all of them run again. A [composite](#modules-made-of-modules) cannot run
for each item, but the modules inside it can.

## Starting an app

Most apps have one pipeline, some views and the panel. `startApp` from `@vistrails/app` connects them, along with the
engine, the session and the runner that the next sections describe:

```js
import { startApp } from '@vistrails/app';

const app = await startApp({
  pipeline,
  views: { chart: ({ values }, { color }) => drawChart(values, color) },
  describe: (pipeline) => `Weight ${pipeline.find('smooth').parameters.weight}`,
});
app.bind(form); // a field named "smooth.weight" has that parameter
document.body.append(app.panel.element);

await app.change('smooth', { weight: 0.7 }); // now there is a preview
app.session.accept();
const text = app.save(); // give it to `startApp` as `saved` to continue
```

With the option `who`, such as `who: 'Ana'`, each version and run says who made it, and the panel shows it.

In some apps every action counts, and nobody wants to accept each one. There, `perform` makes a version at once:

```js
await app.perform('Add box', 'scene', ({ shapes }) => ({ shapes: [...shapes, box] }));
```

A view is drawn when its inputs are there and something changed for it. If its function returns a picture as a data URL,
the versions keep it for the gallery.

The function can be `async`, for example to load a map. Then return only when everything is drawn, because the app waits for
that before it calls the function again. What changes meanwhile is not lost: the newest of it is drawn next. So an old
drawing cannot end up over a newer one, as long as nothing draws after the function has returned. If it never returns, the
view stays as it is.

`bind` returns a function that disconnects the form. Call it before you bind the form to another app, for example when
someone opens a file.

An app that needs more control can use `app.engine`, `app.session`, `app.runner`
and `app.panel`, or connect these parts itself, as Faceta and birdvis-js do.

`defineModule` and `listOf` are short ways to write types. They make plain objects like those that the packages use
everywhere, so everything can also be written out.

## Quick and slow modules

Set `isSlow` on a type whose users should decide when it runs. The engine ignores this, except that it
caches slow results and forgets them last. An app can run quick changes at once and let slow ones wait,
as the `Runner` below does. `run` calls `finished` after each module, so if a run is stopped, only the
module that was running is lost.

The engine runs one module at a time, to its end. `Pipeline` does not depend on it, so another engine
could run the same pipelines in small steps and show partial results, as
[ProgressiVis](https://github.com/progressivis/progressivis) does. Its modules would have to be able
to compute partial results.

## Settings that views share

Several maps can show the same area, and a legend the colors of its map. Put what they share in a settings
module, and connect it to each of them:

```js
const area = createSettings('area');
const map = {
  name: 'map',
  version: 1,
  inputs: { grid: { type: grid }, area: { type: area.outputs.settings } },
  outputs: {},
  resolve: (parameters) => parameters,
  run: () => ({ outputs: {} }),
};

const maps = pipeline
  .add('area', area, { x: 0, y: 0, zoom: 1 })
  .add('left', map)
  .add('right', map, { title: 'After' })
  .connect('area.settings', 'left.area')
  .connect('area.settings', 'right.area');

maps.parametersOf('right'); // { x: 0, y: 0, zoom: 1, title: 'After' }
```

`parametersOf` joins the shared settings with the module's own parameters, and its own ones win. Settings
count as a view: they never run, changing them makes no new version, and only views can be connected to them.
The pipeline has them at once, without asking the engine.

## Limiting memory

An engine keeps every result unless it has a limit:

```js
const engine = new Engine(types, { maxBytes: 1.5e9 });
```

Then it forgets results that were not used for long, and makes them again when something needs them. The
record stays complete, so this changes no status and no version. Slow results go last. Random ones without
`restore` never go, because they could not be made again.

The size of a value is that of the typed arrays in its `parts`. If it holds more, such as a file whose only
part is its hash, define `bytes` in its data type. An array that several results share counts in each of them.

## Working with a history

A `Session` lets someone work with a history, and calls your listeners after every change.

```js
const history = History.start(pipeline.toJSON(), { label: 'First', who: 'Ana' });
const session = new Session(types, history);
session.subscribe(() => draw(session));

session.edit(session.pipeline.configure('smooth', { weight: 0.9 })); // a draft
await engine.run(session.pipeline);
session.propose('Smoother'); // now it is a preview
session.recordRun(engine.steps); // what ran belongs to it
session.annotate(session.current, { note: 'Less noise at night' });
session.accept(); // or session.reject()

session.undo(); // to the parent
session.redo(); // back to the child that the user came from
```

A slider or a drag changes the pipeline many times before the user lets go. Show each change with `adjust`,
and make an edit of the last one:

```js
session.adjust(session.pipeline.configure('smooth', { weight: 0.7 })); // for every movement
session.commit(); // or session.revert()
```

`session.pipeline` includes the adjustment, and `session.settled` does not.

Settings that were only tried are not recorded. `session.versions` has all versions, including a preview, and
`session.history` only what was accepted. A version has

- its pipeline as `state`, and `parent`, the version that it was made from
- `label`, `note`, `who`, `when`, and `how`, which says what changed
- `annotations`, with a `picture` of the result as a data URL, or `hidden`, which hides it along with everything made from
  it. Nothing is ever deleted. An app can add its own.

`session.annotate(version, { … })` changes these as `history.annotate` does, and `undefined` removes one. One version can be `preferred`, which is
`session.preferred`. Hiding the current version goes to its parent.

### What came from what

Versions and runs are steps of one graph. So the history can say what led to something, and what it led to:

```js
const read = history.steps.find(({ how }) => how?.module === 'read');
history.trace(read); // the versions and runs that led to it, from the first to the last
history.usesOf(read); // every result that depends on it
```

Such a search is plain JavaScript: `how` of a run has its `module`, `type`, `parameters`, `start`, and an `error` if it failed.

`listRuns(history.steps)` puts this in order, as the **Log** of the panel shows it: what ran for each version, how long each
module took, how many results were reused, and what failed.

A change that fails does not become a version, but it is recorded too, with the pipeline that was tried. `startApp` and the
`Runner` do this. If you run pipelines yourself, call `session.recordFailure(label, error.failures)` for a `RunError`.

### Working apart

`history.fork({ who: 'Assistant' })` is another history that starts with everything. What happens in it changes nothing
here until it is merged:

```js
const fork = history.fork({ who: 'Assistant' });
fork.change('Less smoothing', pipeline.configure('smooth', { weight: 0.5 }).toJSON());
const suggested = history.merge(fork); // the version that is open in the fork
session.select(suggested);
```

The ID of a step is a hash of what it says, so two people can also merge the files that they changed apart. If both wrote a
note on the same version, the one that is here stays.

Merging brings the versions and the record, but not the results. An engine that is running does not learn what the other
person's engine computed, so it computes that again when someone goes to such a version. For most modules this gives the same. A
[random](#randomness) one can give something else than what the other person saw. So take the seed as a parameter if that
matters. If you save the merged history and open the file, the engine knows the whole record.

### Apps without a pipeline

`History` is in a package of its own, `@vistrails/history`. Its versions can have any JSON data as their state, and typed
arrays. An app that needs only versions, undo and a file does not need the rest of this guide:

```js
import { History } from '@vistrails/history';

const drawing = History.start([], { who: 'Ana' });
drawing.subscribe(() => draw(drawing.state));
drawing.change('Add box', [...drawing.state, { kind: 'box', x: 20, y: 20 }]);
drawing.undo();
const saved = drawing.save(); // and later, History.open(saved)
```

| | |
| --- | --- |
| `state`, `current`, `versions`, `steps` | What is there |
| `change(label, state, { how })` | A new version. `how` is optional, and says for programs what was done. |
| `go(version)`, `undo()`, `redo()` | Open another version |
| `annotate(version, { note })` | Say something about it, which can change later |
| `record({ from, to, how })` | Something else was made, such as a picture from a version |
| `trace(step)`, `usesOf(step)` | What led to it, and what it led to |
| `fork({ who })`, `merge(other)` | Work apart, and put it together |

The tutorial [Provenance with shapes](../tutorial/shapes.html) uses all of them, and [examples/shapes](../examples/shapes) is a
page to start from. `panel.show(drawing)` shows the versions, see [Showing it](#showing-it).

## Running in a worker

`@vistrails/runner` keeps the page responsive. In the worker, `serve` answers requests with an engine. The app
defines `open`, and can add requests of its own:

```js
import { serve } from '@vistrails/runner';

serve({
  open: async ({ files }, steps) => ({ engine: new Engine(await typesFor(files), { steps }), reply: undefined }),
  mean: async ({ ref }, engine) => meanOf(await engine.value(ref)),
});
```

On the page, an `EngineClient` has the record and gets the data, and a `Runner` does the steps above: it runs
each edit, then shows the preview.

```js
import { EngineClient, Runner } from '@vistrails/runner';

const client = new EngineClient(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
await client.open({ files });
const runner = new Runner(client, { nameVersion: () => 'Smoother', failed: (error) => show(error) });
runner.open(session);

await runner.edit(pipeline); // waits as a draft if something slow has to run
await runner.edit(pipeline, { isAsked: true }); // runs it anyway
runner.adjust(pipeline); // for every movement of the pointer, and then runner.commit()
const values = await client.value(result);
```

If changes come faster than they run, only the last one runs next. `client.stop()` ends the worker, and
modules that finished stay in the record. Values are copied to the page, so give a large one its own request
that returns only what the page needs, or its own output.

`startApp` can use the client as well. Open it first, and pass it as `engine`. To continue from a saved text, open it with
`client.open({ files }, openDocument(saved).steps)`.

## Showing it

`@vistrails/provenance-view` has one panel for all of this, for any app:

```js
import { ProvenancePanel } from '@vistrails/provenance-view';

const panel = new ProvenancePanel({
  describe: (version) => ({ detail: 'Weight 0.9' }),
  run: () => runDraft(),
  dataflow: { steps: engine.steps },
});
document.body.append(panel.element);
panel.show(session); // it follows the session from here on. A `History` works too
```

Everything that you give it is optional. By default, modules have the `title` of their type, a version says what
changed since the one before, and the buttons change the session directly. Set `select` or `settle` if the app has to do
more then, such as loading data.

It has the version tree, the gallery, search, details, a comparison of two versions, undo and redo, previews, and the pipeline with
the state of each module. The **Log** lists what ran and what failed. An app without a pipeline can show its `History` in the same way. Then there is no dataflow and no
preview, and the comparison lists what differs in the states. Give it `differences` if the app can say this better, and
`describe` for a few words about a version. For the gallery, annotate versions with a `picture`.

The page must load `@vistrails/provenance-view/style.css`, and either `theme.css`
from the same package or its own values for these colors. `examples/birds` is a complete small example.

## Letting people build the pipeline

`@vistrails/editor` has a list of modules on the side, a canvas to connect them, and a form for the selected one:

```js
import { PipelineEditor } from '@vistrails/editor';

const app = await startApp({
  pipeline,
  viewTypes: { 'table.chart': (element, { bars }, { color }) => drawBars(element, bars, color) },
  isEditable: true,
});
document.body.append(new PipelineEditor(app).element);
```

People can add views, so `viewTypes` says how to draw each type of view, in an element that it gets. With `isEditable`,
a module that fails stays as it is and says why, and everything that does not depend on it still runs. The page must
load `@vistrails/editor/style.css`, and the element needs a height.

The list and the form come from the module types:

```js
const sort = defineModule({
  name: 'table.sort',
  title: 'Sort',
  description: 'Orders the rows by a column.',
  category: 'Rows',
  tags: 'order',
  inputs: { table },
  outputs: { table },
  defaults: { column: '', isDescending: false },
  parameters: { column: { options: ({ table }) => Object.keys(table[0] ?? {}) } },
  run: sortRows,
});
```

`defineModule` finds out from the defaults which field a parameter needs. `parameters` adds what they cannot say, such as
limits, or choices that depend on the inputs. A parameter that is only in `parameters` has no default: the module chooses
it in its `resolve`, which gets the inputs, and the record has what was chosen. `icon` is a small picture for the list, as
an SVG path in a square of 24. `/tutorial/modules.html` shows all of this. If the engine is in a worker, the page needs these types as well.

With Shift, a click adds a module to the selection, and dragging selects an area. What is selected can be moved, copied,
removed, or made into a [group](#groups). "Make a module" turns a group into a
[composite](#modules-made-of-modules) with all its parameters, which is then in the list, and "Take apart" makes it a
group again. Ctrl+C and Ctrl+V also work between two pages, as long as both have the module
types.

The editor has its own undo for every single edit, also of views and positions. The versions only have what was accepted.
`examples/tables` is a complete example.

## Saving

`app.save()` returns all versions and the record of what they computed, as text for a file. Without `startApp`, call
`session.recordRun(engine.steps)` after each run, and use the same functions as it does:

```js
import { saveDocument } from '@vistrails/dataflow';

const text = saveDocument({ history: session.history, extra: { labels } });
```

Here, `engine` and `session` are those that the app has been using. `extra` is for what your app wants to add, such as
its `labels`. To open the file later, make new ones, with the same packages and module types:

```js
import { Engine, openDocument, Session } from '@vistrails/dataflow';

const { history, steps, extra } = openDocument(text); // throws if it is not such a file
const reopenedEngine = new Engine(types, { steps });
const reopenedSession = new Session(types, history);
```

**Look at what is in a file before you share it.** The engine leaves out what modules computed. But data that is in a parameter
is in the file, such as the text of a table, and so are all notes, names and pictures, and the summaries of your data
types. See [What a file keeps](#what-a-file-keeps).

[File format](FILE-FORMAT.md) describes the file. For a single pipeline,
`JSON.stringify(pipeline)` is enough, and `new Pipeline(types, description)` reads it.

If a new `Engine` gets saved steps, it runs nothing that is in the record.
When something needs the data of a step, the engine makes it again, and accepts only the recorded
result.

A data type can put a `summary` in the record, such as the dates in a table. A module type with
`restore` can make its outputs from these summaries, without running.

Give an engine a `cache` to keep slow results between sessions, for example in a browser database. A
damaged entry is ignored and computed again. Results that depend on a random module are not kept there, because another
engine would draw something else.

### Sending the data too

A history without its data can be read, but often not run. If the data came from outside, such as from a file or a server, pack
it:

```js
const { file, missing } = await app.pack(); // a Blob. Save it as `study.vt`
const app = await startApp({ pipeline, views, saved: file }); // also takes what `save` returned
```

A `.vt` file is a ZIP file with the same text as before, and the data next to it. This is what it can have:

| `app.pack({ data })` | Has | After opening it |
| --- | --- | --- |
| `'inputs'`, the default | What modules without inputs gave, and random ones | The rest is computed when something needs it |
| `'all'` | Every result of every version | Nothing has to run. The file can be large, and packing runs again what the engine has forgotten. |

`missing` lists what could not be packed, with a `reason`. The file is fine without it. **Look at it before you delete the
original data.** A module that has inputs and also reads from outside is only packed by default if it says
`isDeterministic: false`.

An engine uses packed data only if it has the hash in the record. Otherwise it makes the data again. If someone opens the file
without having all modules, and saves it again, the data stays in it.

To make a file smaller, or to leave out data that others should not get, prune it. This needs no modules:

```js
const small = await pruneFile(file, { keep: (step, bytes) => bytes < 1_000_000 });
const bare = await pruneFile(file); // only the history
```

The versions and the record stay complete. Data that is a parameter, and summaries, are part of them, so they stay too. What
came from outside may be gone for good, so keep the old file until you are sure.

`startApp` also opens a file whose data is not there. Its versions and notes can be seen, and what cannot run or be drawn goes to
`failed`.

Without `startApp`, use `packDocument(engine, text)` with the text of `saveDocument`, and `openFile(file)`, which returns
`{ history, steps, extra, data }`. The last one is for `new Engine(types, { steps, data })`. With an engine in a worker,
`client.pack(text)` does the same, and the worker has to open the file in its own `open`, because the data is needed there.

`openFile`, and so `startApp`, also opens `.vt` files of the original VisTrails. They have no data, and their modules are
missing unless your app has types with the same names, see [File format](FILE-FORMAT.md#files-of-the-original-vistrails). What could not be
kept is in `problems`.

Values have to be JSON data, which can have typed arrays in it. If a data type has something else, such as a `Map`, give it `pack` and
`unpack`, which turn a value into such data and back.

### What a file keeps

This is about `save`. A packed file also has the data.

| What you want back | What is in the file |
| --- | --- |
| The versions | All that were accepted, as a tree, with notes, pictures and the current one. A draft or a preview is not there. |
| The pipeline and its parameters | For every version, with the settings of its views and the definitions of its composites |
| Defaults that depend on the data | In the record, for modules that ran |
| Who made a version, and when | In each version, if the app gives `who`. Runs have their start and end. |
| Proof of what was computed | The record: the inputs of each step, and a hash and the number of elements of each output |
| The results | Not there, except a `summary` if the data type has one. The engine makes them again when something needs them. |
| The original data | Only if it is a parameter, such as the text of the tables in `examples/birds`, or if you [pack](#sending-the-data-too) it |
| Which row led to which result | Only a hash. Running the modules again gives the relations, and the hash tells whether they are the same, see [Checking a record](#checking-a-record). |
| The code | Not there. The file has the names and versions of the module types. |

So before you send a file to someone:

1. Tell them which packages it needs. `app.types` in the file has the list, with versions.
2. [Pack the data](#sending-the-data-too), unless it is in the parameters.
3. If a module is random, take its seed as a parameter, or give the module `restore`.
4. Open the file in a new session, for example in another browser, and look at the result.
5. Run `verify` there. The table [below](#checking-a-record) says what each verdict means.

### Files with unknown modules

Someone can open a file without having all of its packages, or with newer versions of them. A `Session`, and so
`startApp`, opens it anyway. A module whose type is missing keeps its name, parameters and connections, but it cannot
run, and neither can what comes after it. They are `unavailable`. The rest works, and the versions keep their notes and
pictures. When the types are there again, so are the results.

`pipeline.missingTypes` has the names of these types, and `pipeline.unavailable` those of the modules. The panel and the
editor show both. An app that draws its own `views` should also look at them: a view that is not available is not drawn,
so it keeps showing the version before. `viewTypes` are emptied.

To open a single pipeline in this way, use `Pipeline.open(available, description)`. `new Pipeline` refuses unknown types,
because in code they are mistakes.

## Randomness

Set `isDeterministic: false` on a module type that can give different results. The engine keeps its
result like any other, so it changes only when the parameters or inputs do. Its result cannot be made
again after opening a file, unless it has `restore`. Prefer to take a random seed as a parameter,
which makes the module deterministic.

## Checking a record

`verify(engine, pipeline)` runs every module again without the cache and gives a verdict on each:

| Verdict | Meaning | What to do |
| --- | --- | --- |
| `verified` | The same output values and relations again | Nothing |
| `values-only` | The same output values again. The file is from before the record had relations, so they cannot be compared. | Nothing, unless you need the rows behind a result. Then check those yourself. |
| `other-relations` | The output values are fine, but they now come from other elements | Find out what changed in the code. It needs a new version. |
| `close` | Other values, but within what the module allows for rounding | Nothing |
| `recorded` | Taken over, because the module is random, or cannot run here and its data is in the file | Trust it or not. For a random module, a seed would make it possible to check. |
| `different` | Other values | Find out what changed: the code without a new version, or data from outside. Everything after it is `unverified`. |
| `unverified` | Could not be checked: it did not run, it failed, or a module before it was not reproduced | Look at the modules before it first, then whether it ran, and whether its type is there |

JavaScript engines can round functions such as `Math.sin` differently. A module type whose results
depend on that can define `isClose`. A solver, for example, can accept a
difference that is smaller than its own stopping tolerance. After a `close` result, the check continues with the recorded one.

The verdicts are also about relations, which say what each element comes from. Suppose that a table has two equal rows, and
a module keeps the first one. If its code changes and keeps the second, the output is the same, but it comes from the other
row. The record has a hash of the relations, so the verdict is `other-relations`. The app still shows the result, because its
values are right, but `trace` and `follow` refuse it with an error, because they would give another answer than before.

To avoid this, increase the `version` of a module type whenever its relations change, even if its outputs stay the same.
Then an old file does not use the new code: its modules are [unknown](#files-with-unknown-modules), unless the app also has
the old version.
