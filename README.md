# vistrails-js

Dataflow and provenance for web apps, after [VisTrails](https://www.vistrails.org/).

An app built on it describes its work as a **pipeline** of modules. An engine runs what changed, records what
each module did and who asked for it, and keeps the versions that the user accepted as a tree. So an app gets caching, undo, a history
with notes, and an answer to "where does this come from?" without writing them.

## A question to start with

In the [Birds example](examples/birds), a bar says that 10 birds were seen in woodland. If the season starts in week 22, it
says 8. Which observation disappeared? Can you go back, try other weeks, and keep both? And what would a colleague need to
check your answer?

<img src="public/pictures/birds-versions.jpg" width="480" alt="The Birds example with three versions: the start, and two seasons that were made from it">

There are three kinds of answers, and an app gets all of them.

**What was computed?** The pipeline says so. When the weeks change, only the last two computations run again.

```text
sightings ─┐
           ├─ join ── choose weeks ── count ── chart
species ───┘
```

**What did I try?** The versions say so. Both seasons were made from the start, and none replaced another.

```text
Up to week 30:  woodland 10, grassland 11
├── Weeks 22–30:  woodland 8, grassland 7
└── Weeks 23–30:  woodland 8
```

The woodland bar is the same in both, so a number alone does not say which version it is from. The Bobolinks of week 22 make
the difference.

**Which data is behind it?** A trace says so, from the bar back to the rows of the tables.

```text
woodland 10
├── week 19  Wood Thrush     2
├── week 23  Indigo Bunting  3
└── week 24  Wood Thrush     5
```

So two Wood Thrushes of week 19 disappeared. In the example, click **woodland** below the chart to see this list, and it
follows when you change the weeks. A colleague needs the saved file and the modules. The file has the tables, all versions, and a record that can be
[checked](docs/GUIDE.md#checking-a-record).

## Packages

| Package | Does |
| --- | --- |
| `@vistrails/app` | The short way: `startApp` connects all the others, and `bind` connects a form |
| `@vistrails/dataflow` | Pipelines, the engine, the record of what ran, tracing and sessions. Depends only on `@vistrails/history`. Works in browsers, workers and Node. |
| `@vistrails/history` | Versions of anything, and what came from what. For apps without a pipeline, this is all they need. No dependencies |
| `@vistrails/runner` | Runs pipelines in a Web Worker, and decides when: quick changes at once, slow ones when asked |
| `@vistrails/provenance-view` | A panel with the version tree, gallery, search, notes and comparisons, for any history. With a pipeline, also previews and the dataflow |
| `@vistrails/editor` | Optional: lets people build the pipeline themselves, from a list of modules |

They work on any kind of data, and in plain JavaScript or TypeScript. No framework is needed.

This is an early version. The API still changes, and the packages are not on npm.

## Start

It needs Node 24 or later.

```sh
npm install
npm run example   # which sightings are behind each bar?
npm run dev       # then open the address that it prints
```

`npm run example` prints this:

```text
grassland: 11 birds, from
   { species: 'Bobolink', week: 18, count: 4 }
   { species: 'Bobolink', week: 22, count: 7 }
   { species: 'Bobolink', habitat: 'grassland' }

woodland: 10 birds, from
   { species: 'Wood Thrush', week: 19, count: 2 }
   { species: 'Indigo Bunting', week: 23, count: 3 }
   { species: 'Wood Thrush', week: 24, count: 5 }
   { species: 'Indigo Bunting', habitat: 'woodland' }
   { species: 'Wood Thrush', habitat: 'woodland' }

From week 22: [ { label: 'grassland', value: 7 }, { label: 'woodland', value: 8 } ]
Changing the weeks ran only table.filter/1 and table.sum/1
```

So 2 of the 10 woodland birds are Wood Thrushes of week 19, and they are gone if the season starts in week 22.

The page of `npm run dev` has all tutorials and examples. In the tutorials, you can change the code and run it:

- **Just enough JavaScript**: what the other tutorials use, for people who know another language
- **Your first app**: modules, a pipeline, a form and versions, step by step
- **An app that you have**: adds versions, files and tracing to an app that works, step by step
- **Provenance with shapes**: a drawing app that remembers everything, without a pipeline
- **Your own modules**: modules for images, and the editor in which people connect them
- **Maps with Autark**: a map linked with a chart, and the data behind each number

Also:

- [File format](docs/FILE-FORMAT.md): what `app.save()` writes
- [Guide](docs/GUIDE.md): the concepts, with an example that runs
- [User's guide](docs/USERS-GUIDE.md): for people who use an app, without programming
- [Cookbook](docs/COOKBOOK.md): why didn't my module run, and other questions
- [examples/temperatures.mjs](examples/temperatures.mjs): the shortest complete pipeline
- [examples/birds](examples/birds): a small app with the provenance panel
- [examples/tables](examples/tables): the editor, with modules for tables
- [examples/shapes](examples/shapes): a drawing app with versions and no pipeline, whose files can be merged
- [Changelog](CHANGELOG.md): what is new
- [Roadmap](docs/ROADMAP.md): what is next, and known gaps

## Use it in an app

The folder [starter](starter) is a complete project for [Vite](https://vite.dev), with the app of the first tutorial.
Copy it to a place next to this repository, whose folder has to be called `vistrails-js`:

```sh
npm install && npm run build:libs   # in vistrails-js
cp -r starter ../my-app
cd ../my-app
npm install
npm run dev
```

To add the packages to a project that you have, put it next to this repository too, and take those that you need:

```json
"dependencies": {
  "@vistrails/app": "file:../vistrails-js/packages/app",
  "@vistrails/dataflow": "file:../vistrails-js/packages/dataflow",
  "@vistrails/history": "file:../vistrails-js/packages/history",
  "@vistrails/runner": "file:../vistrails-js/packages/runner",
  "@vistrails/provenance-view": "file:../vistrails-js/packages/provenance-view"
}
```

Either run `npm run build:libs` here after each change, or use the sources directly, with the condition
`vistrails-source`: in Vite as `resolve.conditions`, in TypeScript as `customConditions`, and in Node as
`--conditions=vistrails-source`.

An app that computes nothing needs only `@vistrails/history`, and the panel if it should show the versions:

```js
import { History } from '@vistrails/history';

const history = History.start([], { who: 'Ana' }); // any JSON data
history.subscribe(() => draw(history.state));
history.change('Add box', [...history.state, box]); // a new version
history.undo();
const file = history.save();

const panel = new ProvenancePanel(); // from @vistrails/provenance-view
panel.show(history);
document.body.append(panel.element);
```

## Apps

- **Faceta** aligns range scans and reconstructs surfaces. This code started there.
- **birdvis-js** is BirdVis, for the occurrence of bird species, in the browser. It has pipelines of up to 500 modules.

## Compared with VisTrails

- A pipeline is a specification, the engine always gets all of it, and results are found by signature, as there.
- The dataflow is drawn as there, with ports and the same colors for modules that have to run or cannot.
- A history has one version per accepted result, not one per action, unless the app asks for that.
- Users change a pipeline through the interface of an app. The editor is optional.
- It does not read or write `.vt` files.

## Development

```sh
npm test               # unit tests
npm run test:browser   # needs `npx playwright install chromium` once
npm run typecheck
npm run lint           # `npm run format` fixes the formatting
npm run build          # the packages, and the examples in dist/
```

The code follows the conventions of [Autark](https://autarkjs.org/): each file starts with a `@module` comment, a
class holds anything with state, constants have names and units, and comments say why.

## License

MIT. See [LICENSE](LICENSE). The data of the maps tutorial comes from New York City. See
[its description](public/tutorial/data/README.md).
