# Cookbook

Questions that come up when you build an app, with a way to find the answer. The [guide](GUIDE.md) explains the concepts.

The code uses the pipeline of [examples/birds](../examples/birds), which joins two tables, chooses weeks, and counts birds
for a chart. To try an answer, put this into a file `try.mjs` in the folder of this repository, and the code of the answer
below it:

```js
import {
  defineEach,
  defineModule,
  Engine,
  History,
  itemsOf,
  openFile,
  packDocument,
  Pipeline,
  pruneFile,
  recordRun,
  saveDocument,
  Session,
  statusOf,
  trace,
} from '@vistrails/dataflow';
import { Cancelled } from '@vistrails/runner';
import {
  birdModules,
  birdsPerHabitat,
  chart,
  filter,
  join,
  readTable,
  sum,
  table,
} from './examples/birds/birds.mjs';

const engine = new Engine(birdModules);
await engine.run(birdsPerHabitat);
```

Then run it:

```sh
node --conditions=vistrails-source try.mjs
```

A test does the same with every answer. In an app made with `startApp`, use `app.engine` and `app.pipeline` instead.

- [Why didn't my module run?](#why-didnt-my-module-run)
- [Why did everything run again?](#why-did-everything-run-again)
- [Why didn't a color make a version?](#why-didnt-a-color-make-a-version)
- [Why did my trace stop early?](#why-did-my-trace-stop-early)
- [What came from this data?](#what-came-from-this-data)
- [How do I run a module for each of several files?](#how-do-i-run-a-module-for-each-of-several-files)
- [How do I send someone the data too?](#how-do-i-send-someone-the-data-too)
- [Which method changes the pipeline?](#which-method-changes-the-pipeline)
- [A group or a composite?](#a-group-or-a-composite)
- [When does a module type need a new version?](#when-does-a-module-type-need-a-new-version)
- [What if data is large, or random?](#what-if-data-is-large-or-random)
- [What if a package is missing?](#what-if-a-package-is-missing)
- [What does `Cancelled` mean?](#what-does-cancelled-mean)

## Why didn't my module run?

An engine leaves out modules that cannot run, without an error. Ask for their status:

```js
const incomplete = birdsPerHabitat.remove('species');
await engine.run(incomplete);
const statuses = statusOf(incomplete, engine.steps);
console.log(statuses.get('sightings')); // 'done'
console.log(statuses.get('join')); // 'incomplete'
```

| Status | What to do |
| --- | --- |
| `incomplete` | Connect the inputs that are missing, here or in a module before it. |
| `unavailable` | Its type is missing, or that of a module before it. See [below](#what-if-a-package-is-missing). |
| `outdated` | It could run but did not. Either it failed, or something slow waits for the user. |
| `done` | It ran, or there was a result already. |

If modules fail, `engine.run` runs everything that does not depend on them, and then throws a `RunError` that says which:

```js
const wrong = birdsPerHabitat.configure('join', { column: undefined });
await engine.run(wrong).catch(({ failures: [{ module, message }] }) => {
  console.log(module); // 'join'
  console.log(message); // 'Choose a column to join by'
});
```

In an app, a change that needs a module with `isSlow` stays a draft: `app.session.isDraft` is true. The panel then has a
button to run it, and `app.runner.edit(app.session.settled, { isAsked: true })` does the same.

## Why did everything run again?

A module runs again if its signature changed, which is made of its type, its parameters and everything before it. So look
for the first one that differs:

```js
const changed = birdsPerHabitat.configure('species', { text: 'species,habitat\nBobolink,meadow' });
const isNew = ({ name }) => changed.signatures.get(name) !== birdsPerHabitat.signatures.get(name);
console.log(changed.modules.filter(isNew).map(({ name }) => name)); // ['species', 'join', 'season', 'count', 'chart']
console.log(changed.changesFrom(birdsPerHabitat).changed); // ['species']
```

Common reasons are a parameter that is different every time, such as the current date, and a parameter early in the
pipeline that only matters late. Move that one to the module that needs it.

If the signatures are the same, the engine may have forgotten the result to save memory, and made it again. This only
happens with `maxBytes`. Give it more, or set `isSlow` on types whose results should stay longer.

## Why didn't a color make a version?

A version is a result that someone decided to keep. A color belongs to a view, and changing a view computes nothing:

```js
const red = birdsPerHabitat.configure('chart', { color: '#aa3300' });
const later = birdsPerHabitat.configure('season', { column: 'week', min: 22, max: 30 });
console.log(red.computesLike(birdsPerHabitat)); // true
console.log(later.computesLike(birdsPerHabitat)); // false
```

The color is not lost. It changes how the current version is shown, and it is saved with it. To undo such changes one by
one, use the [editor](GUIDE.md#letting-people-build-the-pipeline). If each one should be a version, as in a drawing, the
color has to be a parameter of a module with outputs, and `app.perform` keeps every action.

## Why did my trace stop early?

A trace goes on as long as modules say which input elements became which output elements. This filter does not:

```js
const silent = { ...filter, version: 2, run: (...given) => ({ outputs: filter.run(...given).outputs }) };
const types = [...birdModules, silent];
const description = birdsPerHabitat.toJSON();
description.modules.find(({ name }) => name === 'season').type = 'table.filter/2';
const pipeline = new Pipeline(types, description);
const other = new Engine(types);
await other.run(pipeline);

const [origin] = await trace(other, pipeline.output('count.bars'), 'bars', [1]);
console.log(origin.isSource); // false
console.log(other.steps.get(origin.ref.step).type); // 'table.filter/2'
```

`isSource` is false if the trace ended at a module that has inputs. The second line says at which one. Return `relations`
from its `run`, and increase its version. The [first tutorial](../tutorial/first-app.html#trace) has this as an exercise,
with a solution.

In the other direction, `follow` returns `isComplete`. If it is false, a module on the way did not say what became of the
elements, so there can be more results than it found.

## What came from this data?

A trace follows elements in one pipeline. The history knows about modules, but across all versions. For example, if the table of
species was wrong, this finds what it led to. An app made with `startApp` has the first three lines already, and calls it
`app.session.history`:

```js
const history = History.start(birdsPerHabitat.toJSON(), { who: 'Ana' });
const session = new Session(birdModules, history);
session.recordRun(engine.steps);

const runOf = (name) => history.steps.find(({ how }) => how?.module === name);
const modules = (steps) => steps.flatMap(({ how }) => how?.module ?? []);
console.log(modules(history.usesOf(runOf('species')))); // ['join','season','count']
console.log(modules(history.trace(runOf('join')))); // ['sightings','species','join']
```

## How do I run a module for each of several files?

Let one module give a list, and make the next ones with `defineEach`. Here are the sightings of two years:

```js
const readYears = defineModule({
  name: 'read-years',
  outputs: { tables: itemsOf(table) },
  defaults: { years: [] },
  run: (_, { years }) => ({ outputs: { tables: years } }),
});
const filterEach = defineEach(filter);
const years = [
  [{ week: 18 }, { week: 25 }],
  [{ week: 23 }, { week: 40 }],
];
const pipeline = new Pipeline([readYears, filterEach])
  .add('read', readYears, { years })
  .add('season', filterEach, { column: 'week', min: 20, max: 30 })
  .connect('read.tables', 'season.table');
const eachYear = new Engine(pipeline.types);
await eachYear.run(pipeline);

const seasons = pipeline.output('season.table');
console.log(await eachYear.value(seasons)); // [[{ week: 25 }], [{ week: 23 }]]
const [origin] = await trace(eachYear, seasons, 'rows', [1]);
console.log(origin.elements); // [2]
const [year] = await trace(eachYear, seasons, 'table[]', [1]);
console.log(year.elements); // [1]
```

Rows are counted through all tables, so row 2 is the first one of the second year. See [Once for each item](GUIDE.md#once-for-each-item).

## How do I send someone the data too?

Pack it into a `.vt` file. With `startApp`, this is `const { file, missing } = await app.pack()`. Without it:

```js
const history = History.start(birdsPerHabitat.toJSON());
recordRun(history, history.current, birdsPerHabitat, engine.steps);
const { file, missing } = await packDocument(engine, saveDocument({ history }), { data: 'all' });
console.log(missing.length); // 0

const { data, steps } = await openFile(file);
console.log(steps.filter((step) => data.has(step)).length); // 5
const theirs = new Engine(birdModules, { steps, data }); // it has all results

const smaller = await pruneFile(file, { keep: ({ type }) => type.startsWith('table.read') });
const pruned = await openFile(smaller);
console.log(pruned.steps.filter((step) => pruned.data.has(step)).length); // 2
```

See [Sending the data too](GUIDE.md#sending-the-data-too).

## Which method changes the pipeline?

| What the user does | Method | Result |
| --- | --- | --- |
| Moves a slider or drags something | `app.adjust` for every movement, `app.commit` at the end | Follows the pointer, then a preview |
| Makes one change, such as a choice in a list | `app.change` | A preview to accept or reject |
| Acts, and expects that to stay | `app.perform` | A version at once |
| Adds or connects modules | `app.edit` with a new pipeline | A preview |

`app.bind` does the first two for a form.

## A group or a composite?

Use a **group** if a part of one pipeline should look like one box. It changes nothing else, and people can open it.

Use a **composite** if the same part is needed in several places, or should have parameters of its own. It is a module type
with a name and a version, and it can be in a package.

You can start with a group. `pipeline.compose` makes a composite from it later, and `pipeline.expand` does the opposite.

## When does a module type need a new version?

Increase `version` if the same inputs and parameters can now give

- another output,
- other defaults, since these are parameters too, or
- other relations, even with the same outputs.

A new title, description or icon needs none, and neither does faster code with the same results.

If you forget it, a saved record no longer fits the code. The engine notices when it needs the data:

```js
const changedSum = { ...sum, run: () => ({ outputs: { bars: [] } }) };
const types = [readTable, join, filter, changedSum, chart];
const reopened = new Engine(types, { steps: engine.steps.values() });
await reopened.value(birdsPerHabitat.output('count.bars')).catch(({ message }) => {
  console.log(message); // 'table.sum gave another result than the recorded one'
});
```

If only the relations are different, the value is still there, but `trace` and `follow` fail in the same way. See
[Checking a record](GUIDE.md#checking-a-record). What a new version means for old
files is in [File format](FILE-FORMAT.md#compatibility).

## What if data is large, or random?

- **Large files**: use the name and hash of the file as parameters, not its content. The app then has to find the file again
  when someone opens a project, and the hash tells whether it is the same.
- **Large results**: set `maxBytes`, so that the engine forgets what was not used for long. See
  [Limiting memory](GUIDE.md#limiting-memory).
- **Slow results**: run the engine [in a worker](GUIDE.md#running-in-a-worker), and give it a `cache` to keep them between
  sessions. The page should only ask for the data that it draws.
- **Random results**: take the seed as a parameter. Then the module is deterministic, and everything can be made again. If
  that is not possible, set `isDeterministic: false`. Such a result is not in a file, unless its data type has a `summary`
  and the module can `restore` it. A `cache` does not keep it, nor anything that depends on it.

## What if a package is missing?

A pipeline opens without some of its types, and says what cannot run:

```js
const opened = Pipeline.open([readTable, filter, sum, chart], birdsPerHabitat.toJSON());
console.log(opened.missingTypes); // ['table.join/1']
console.log([...opened.unavailable]); // ['join', 'season', 'count', 'chart']
```

Everything else runs, and nothing is lost when the file is saved again. Open it with the right package, and the results are
back. If your app has another version of the type, see [File format](FILE-FORMAT.md#compatibility).

`new Pipeline` throws an error instead, because in code a missing type is a mistake.

## What does `Cancelled` mean?

An `EngineClient` rejects requests with `Cancelled` if `stop` was called, or another project was opened, before the answer
came. Nothing is wrong, so do not show it as an error:

```js
const show = (error) => {
  if (!(error instanceof Cancelled)) console.error(error);
};
```

The record keeps the modules that finished before `stop`.
