# vistrails-js

Dataflow and provenance for web apps, after [VisTrails](https://www.vistrails.org/).

An app built on it describes its work as a **pipeline** of modules. An engine runs what changed, records what
each module did, and keeps the versions that the user accepted as a tree. So an app gets caching, undo, a history
with notes, and an answer to "where does this come from?" without writing them.

| Package | Does |
| --- | --- |
| `@vistrails/app` | The short way: `startApp` connects all the others, and `bind` connects a form |
| `@vistrails/dataflow` | Pipelines, the engine, the record of what ran, tracing, versions and sessions. No dependencies. Works in browsers, workers and Node. |
| `@vistrails/runner` | Runs pipelines in a Web Worker, and decides when: quick changes at once, slow ones when asked |
| `@vistrails/provenance-view` | A panel with the version tree, gallery, search, notes, previews and the dataflow |
| `@vistrails/editor` | Optional: lets people build the pipeline themselves, from a list of modules |

They work on any kind of data, and in plain JavaScript or TypeScript. No framework is needed.

This is an early version. The API still changes, and the packages are not on npm.

## Start

It needs Node 24 or later.

```sh
npm install
npm run example   # which sightings are behind each bar?
npm run dev       # then open /tutorial/first-app.html or /examples/birds/
```

- **Tutorial**: `/tutorial/first-app.html` on the development server builds a small app, step by step, in cells that
  you can change and run
- **Provenance**: `/tutorial/shapes.html` builds a drawing app in which every action becomes a version.
- **Your own modules**: `/tutorial/modules.html` writes modules for images, and puts them in the editor.
- **Maps with Autark**: `/tutorial/maps.html` links a map with a chart, and finds the data behind each number.
- [Guide](docs/GUIDE.md): the concepts, with an example that runs
- [examples/temperatures.mjs](examples/temperatures.mjs): the shortest complete pipeline
- [examples/birds](examples/birds): a small app with the provenance panel
- [examples/tables](examples/tables): the editor, with modules for tables
- [Roadmap](docs/ROADMAP.md)

## Use it in an app

Put your project next to this one, and add the packages that you need:

```json
"dependencies": {
  "@vistrails/app": "file:../vistrails-js/packages/app",
  "@vistrails/dataflow": "file:../vistrails-js/packages/dataflow",
  "@vistrails/runner": "file:../vistrails-js/packages/runner",
  "@vistrails/provenance-view": "file:../vistrails-js/packages/provenance-view"
}
```

Either run `npm run build:libs` here after each change, or use the sources directly, with the condition
`vistrails-source`: in Vite as `resolve.conditions`, in TypeScript as `customConditions`, and in Node as
`--conditions=vistrails-source`.

## Apps

- **Faceta** aligns range scans and reconstructs surfaces. This code started there.
- **birdvis-js** is BirdVis, for the occurrence of bird species, in the browser. It has pipelines of up to 500 modules.

## Compared with VisTrails

- A pipeline is a specification, the engine always gets all of it, and results are found by signature, as there.
- The dataflow is drawn as there, with ports and the same colors for modules that have to run or cannot.
- A history has one version per accepted result, not one per action.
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

MIT. See [LICENSE](LICENSE).
