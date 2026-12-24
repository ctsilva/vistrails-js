# Dataflow and provenance

`@faceta/dataflow` is a small library without dependencies. It knows nothing about scans or meshes,
so other projects can use it for their own data. `@faceta/modules` supplies Faceta's geometry, and
`@faceta/project` builds scan projects on both.

## Four parts

| Question | Here |
| --- | --- |
| What should be computed? | `Pipeline`: modules, their parameters and connections |
| How does it run? | `Engine`: runs what has not run yet, and keeps the results |
| What was computed, and from what? | `Step`: the record of one module that ran |
| How did the user get here? | `History`: a tree of versions, each with its whole pipeline |

A `Session` joins them for an app. There is always one current pipeline. The user changes it, it
runs, and the result becomes a version if the user accepts it.

This is the model of [VisTrails](https://www.vistrails.org/): a pipeline is a specification, and the
engine always gets all of it. Unlike VisTrails, a history has one version per accepted result, not
one per change. What the user did is the difference between the pipelines of a version and its parent.

## Terms

- **A module type** is a function from inputs and parameters to outputs. It has a name, a version,
  typed ports, and a `resolve` function that checks the parameters and fills in defaults.
- **A module** is a module type in a pipeline. It has a name of its own, which it keeps from version
  to version.
- **A view** is a module without outputs. The app draws its inputs. It never has to run, so changing
  one, such as a color, makes no new version.
- **Data** is any value that never changes. Its `DataType` gives it a content ID, which is a hash,
  and says how many elements it has. Element 12 of a set is simply the one at position 12.
- **A signature** is a hash of a module's type, parameters and the signatures before it. Equal
  signatures mean equal results, so nothing with a known signature runs again.
- **A relation** says which input elements became which output elements. It is optional. Without it, a
  result can still be traced to modules, but not to elements.

A pipeline and the record can have different values for one parameter. If a default depends on the
data, the pipeline leaves it open, and the step has the value that was used.

## Example

```js
import { Engine, follow, Pipeline, trace } from '@faceta/dataflow';
import { mesh, simplifySurface, smoothSurface } from '@faceta/modules';

const readBunny = {
  name: 'bunny.read',
  version: 1,
  inputs: {},
  outputs: { mesh },
  resolve: (parameters) => parameters,
  run: () => ({ outputs: { mesh: bunny } }),
};
const types = [readBunny, smoothSurface, simplifySurface];

// What to compute
const pipeline = new Pipeline(types)
  .add('read', readBunny)
  .add('smooth', smoothSurface, { iterations: 5 })
  .add('simplify', simplifySurface, { ratio: 0.1 })
  .connect('read.mesh', 'smooth.mesh')
  .connect('smooth.mesh', 'simplify.mesh');

// Compute it
const engine = new Engine(types);
await engine.run(pipeline);
const result = { step: pipeline.signatures.get('simplify'), output: 'mesh' };
const small = await engine.value(result);

// Which vertices of the bunny became vertex 100?
await trace(engine, result, 'vertices', [100]);

// Which vertices of the result came from vertices 5 and 6?
const source = { step: pipeline.signatures.get('read'), output: 'mesh' };
await follow(engine, { from: source, set: 'vertices', elements: [5, 6] }, { to: result, set: 'vertices' });

// Change a setting. Smoothing does not run again.
await engine.run(pipeline.configure('simplify', { ratio: 0.01 }));
```

Pipelines never change. `add`, `configure`, `connect` and `remove` return a new one. It can be
incomplete: modules without all their inputs just do not run. `statusOf(pipeline, engine.steps)` says
which modules are `done`, `outdated` or `incomplete`. To compute only some modules, name them in
`targets`.

[examples/birds.mjs](../examples/birds.mjs) does the same for tables: it joins and filters bird
sightings, counts them for a bar chart, and traces a bar back to its rows. Run it with
`npm run example`, or open `/birds/` on the development server to see it with the panel described
below.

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

A `Session` holds the document that will be saved, of which the history is a part, and calls your
listeners after every change.

```js
const history = History.start(pipeline.toJSON(), 'First');
const session = new Session(types, { history: history.toJSON() });
session.subscribe(() => draw(session));

session.edit(session.pipeline.configure('smooth', { iterations: 9 })); // a draft
await engine.run(session.pipeline);
session.propose('Smoother'); // now it is a preview
session.annotate(session.current.id, 'Fewer bumps on the back');
session.accept(); // or session.reject()

session.undo(); // to the parent
session.redo(); // back to the child that the user came from
```

A slider or a drag changes the pipeline many times before the user lets go. Show each change with `adjust`,
and make an edit of the last one:

```js
session.adjust(session.pipeline.configure('smooth', { iterations: 7 })); // for every movement
session.commit(); // or session.revert()
```

`session.pipeline` includes the adjustment, and `session.settled` does not.

Settings that were only tried are not recorded. Besides its pipeline, a version can have:

- a note, a name, and a `picture` of the result as a data URL
- `isHidden`, which hides it along with everything made from it. Nothing is ever deleted.

One version can be marked as preferred. Each has a `uuid` that no other version has, in this history
or any other, so that histories could be merged later.

## Running in a worker

`@faceta/runner` keeps the page responsive. In the worker, `serve` answers requests with an engine. The app
defines `open`, and can add requests of its own:

```js
import { serve } from '@faceta/runner';

serve({
  open: async ({ files }, steps) => ({ engine: new Engine(await typesFor(files), { steps }), reply: undefined }),
  normals: async ({ ref }, engine) => vertexNormals(await engine.value(ref)),
});
```

On the page, an `EngineClient` has the record and gets the data, and a `Runner` does the steps above: it runs
each edit, then shows the preview.

```js
import { EngineClient, Runner } from '@faceta/runner';

const client = new EngineClient(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
await client.open({ files });
const runner = new Runner(client, { nameVersion: () => 'Smoother', failed: (error) => show(error) });
runner.open(session);

await runner.edit(pipeline); // waits as a draft if something slow has to run
await runner.edit(pipeline, { isAsked: true }); // runs it anyway
runner.adjust(pipeline); // for every movement of the pointer, and then runner.commit()
const mesh = await client.value(result);
```

If changes come faster than they run, only the last one runs next. `client.stop()` ends the worker, and
modules that finished stay in the record. Values are copied to the page, so give a large one its own request
that returns only what the page needs, or its own output.

## Showing it

`@faceta/provenance-view` has one panel for all of this, for any app:

```js
import { ProvenancePanel } from '@faceta/provenance-view';

const panel = new ProvenancePanel({
  describe: (version) => ({ detail: '9 iterations', action: 'Smoothed the bunny' }),
  select: (id) => session.select(id),
  settle: (isAccepted) => (isAccepted ? session.accept() : session.reject()),
  run: () => runDraft(),
  dataflow: { steps: engine.steps, title, lines, select: showModule },
});
document.body.append(panel.element);
panel.show(session); // it follows the session from here on
```

It has the version tree, the gallery, search, details, undo and redo, previews, and the pipeline with
the state of each module. The page must link `@faceta/provenance-view/style.css` and define the color
variables listed there. `app/birds/` is a complete small example.

## Saving

`JSON.stringify` works on a pipeline, a history and `[...engine.steps.values()]`. None of them
contains bulk data. Give saved steps to a new `Engine`, and it runs nothing that is in the record.
When something needs the data of a step, the engine makes it again, and accepts only the recorded
result.

A data type can put a `summary` in the record, such as the poses of the scans. A module type with
`restore` can make its outputs from these summaries, without running.

Give an engine a `cache` to keep slow results between sessions, for example in a browser database. A
damaged entry is ignored and computed again.

## Randomness

Set `isDeterministic: false` on a module type that can give different results. The engine keeps its
result like any other, so it changes only when the parameters or inputs do. Its result cannot be made
again after opening a file, unless it has `restore`. Prefer to take a random seed as a parameter,
which makes the module deterministic.

## Checking a record

`verify(engine, pipeline)` runs every module again without the cache and gives a verdict on each:

| Verdict | Meaning |
| --- | --- |
| `verified` | The same result again |
| `close` | Another result, but within what the module allows for rounding |
| `recorded` | Taken from the record, because the module is random |
| `different` | Another result |
| `unverified` | Could not be checked: it did not run, it failed, or a module before it was not reproduced |

JavaScript engines can round functions such as `Math.sin` differently. A module type whose results
depend on that can define `isClose`. ICP accepts poses that differ by less than its own stopping
tolerance. After a `close` result, the check continues with the recorded one.
