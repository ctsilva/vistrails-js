# vistrails-js

Provenance for web apps, after [VisTrails](https://www.vistrails.org/).

An app built on it remembers how everything in it was made. People can go back to any version, continue from there in another
direction, and ask where a result came from. The app gets this without writing it.

**[Try the tutorials and examples](https://ctsilva.github.io/vistrails-js/)** in your browser.

## What provenance is

For a painting, provenance is the record of where it came from and whose hands it passed through. A result on a computer has such
a history too: the data that it started from, each step that led to it, and the people who chose those steps. It lets others
understand a result, check it, and make it again.

Scientists kept it in laboratory notebooks. On a computer, people try so many things so quickly that nobody writes them all
down. Then simple questions become hard to answer:

- Who made this, and when? Who changed it since?
- What was done to get it, with which data and which settings?
- Do these two results come from the same data?
- One of the inputs was wrong. Which results depend on it?
- What else was tried, and why was it given up?

So the software should keep the record while people work. There are several kinds of it:

| Kind | Says | Here |
| --- | --- | --- |
| Prospective | the recipe: what should be done | the pipeline, or any other state of an app |
| Retrospective | the log: what ran, when, for whom, and whether it failed | runs |
| Evolution | how the recipe itself changed, with everything that was tried | versions, in a tree |
| Causality | what depends on what | the links between all of these |
| Notes by people | why | labels and notes |

VisTrails was built around the third one. Exploring data means going back and forth, so the way to a result is worth as much as
the result. This project brings that to web apps, whether they compute something or not.

These questions and kinds follow a survey, which is a good introduction: J. Freire, D. Koop, E. Santos and C. T. Silva,
[Provenance for Computational Tasks: A Survey](https://doi.org/10.1109/MCSE.2008.79), _Computing in Science & Engineering_ 10(3),
2008.

## The model

All of this fits in one idea: **a step says that something led to something else.** Here Ana draws, and Ben tries something different:

```js
import { History } from '@vistrails/history';

const drawing = History.start([], { who: 'Ana' });
drawing.change('Add box', ['box']);
drawing.change('Add circle', ['box', 'circle']);

drawing.undo();
drawing.change('Add triangle', ['box', 'triangle'], { who: 'Ben' });

const picture = drawing.record({
  label: 'Picture',
  from: { drawing: drawing.current },
  to: { file: 'drawing.png' },
});

console.log(drawing.versions.length); // 4
console.log(drawing.trace(picture).map(({ label }) => label)); // ['Start', 'Add box', 'Add triangle', 'Picture']
```

Nothing was lost. Ana's circle is on a branch of its own, and the picture knows what it was made from:

```text
Start ── Add box ─┬─ Add circle
                  └─ Add triangle ── Picture
```

The same kind of step describes everything that happens in an app:

| What happened | From | To |
| --- | --- | --- |
| Someone changed something | the version before | a new version |
| Someone went back and tried something else | the same version again | another version, so there is a branch |
| A module ran | a version, and the results that it used | its results |
| A change failed | a version | what was tried, and why it failed |
| A picture or a file was made | a version | the picture |

Each step can say **how** it was done, in the words of the app, **who** did it, and **when**. An assistant is a "who" like any
other.

A step cannot be changed, because its name is a hash of what it says. So histories that people made apart can be put together, and
the same step is there only once. Names and notes are kept beside the steps, and can change.

This is a small app that uses nothing else, the [Shapes example](examples/shapes). Ben's versions are orange, and the last
line is where the picture came from:

<img src="public/pictures/shapes-example.jpg" width="720" alt="A drawing with three shapes. Next to it is a tree of versions with two branches, one of them by Ben, and below it the versions that led to the picture.">

## If your app computes something

Then describe the work as a **pipeline** of modules, such as "read, smooth, count". This adds four things:

- **It runs only what changed.** Going back to an earlier version runs nothing again.
- **It records each run**: which module, with which parameters, on which data, how long it took, and why it failed.
- **It traces single elements.** Click a bar, and see the rows of the table behind it.
- **It can pack the data.** A `.vt` file has the workflow, its history and the data, so it also works for
  someone who has the app but not the data.

The runs are steps in the same history. The [Birds example](examples/birds) shows what this is good for: it finds out which
observation disappeared from a chart.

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

The page of `npm run dev` has all tutorials and examples. It is also [online](https://ctsilva.github.io/vistrails-js/). In the tutorials, you can change the code and run it:

- **Just enough JavaScript**: what the other tutorials use, for people who know another language
- **Your first app**: modules, a pipeline, a form and versions, step by step
- **An app that you have**: adds versions, files and tracing to an app that works, step by step
- **Provenance with shapes**: a drawing app that remembers everything, without a pipeline. It explains the model above
- **Your own modules**: modules for images, and the editor in which people connect them
- **Maps with Autark**: a map linked with a chart, and the data behind each number

Also:

- [File format](docs/FILE-FORMAT.md): what `app.save()` and `app.pack()` write
- [Guide](docs/GUIDE.md): the concepts, with an example that runs
- [User's guide](docs/USERS-GUIDE.md): for people who use an app, without programming
- [Cookbook](docs/COOKBOOK.md): why didn't my module run, and other questions
- [examples/temperatures.mjs](examples/temperatures.mjs): the shortest complete pipeline
- [examples/birds](examples/birds): a small app with a pipeline and the panel, and a question that it answers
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
- It opens the `.vt` files of VisTrails, with their versions, notes, pictures and logs. Their modules are Python code, so they only run
  if the app has modules with the same names. Its own `.vt` files can also have the data. VisTrails cannot open those.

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
