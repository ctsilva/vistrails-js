# Roadmap

The aim is that someone can add provenance to an app in an afternoon. The packages come from two real apps, but
nobody else has used them yet.

## In order

1. **A repository of its own.** Done.
2. **A first tutorial page.** Done: `tutorial/first-app.html`, with the API as it was.
3. **A simpler start**, from what was hard to explain there. See the next section.
4. **More tutorials**, as pages with cells that can be edited and run, like those of Autark: a first pipeline, your own
   modules, provenance, a complete app, and maps with Autark.
5. **A dataflow editor**, as an optional package, and a tutorial for it.

## What the tutorial showed

The app of the tutorial has about 180 lines, and too many of them connect our own parts:

- **There is no single start.** An app makes an engine, a history, a session, a runner and a panel, and connects each to
  the others. One function should do that, for an engine in the page or in a worker. The parts stay available.
- **An `Engine` does not fit a `Runner`.** `run` has to return whether it ran, as that of `EngineClient` does.
- **Getting a result takes too much**: `engine.value({ step: pipeline.signatures.get('warm'), output: 'months' })`. It could
  be `engine.valueOf(pipeline, 'warm.months')`, as in `connect`.
- **Every app writes `inputsOf`** to draw a view, and has to check first whether the results are there. A view could have a
  `draw` function that is called when they are.
- **Names are given twice.** Titles of modules and descriptions of versions could come from the module types.
- **The panel asks for obvious things.** `select`, `settle` and `run` do the same in simple apps, so they should have
  defaults.
- **Simple data types are boilerplate.** A list of numbers or a table should come with the package.

## The editor

Two editors are models for it:

- [VisFlow](https://github.com/yubowenok/visflow) lists all module types on the side, with a picture, and finds them by
  tags such as "plot". Its views are part of the diagram.
- UrbanTrace has a toolbox in categories, from which operations are dragged onto the canvas.

Most of what it needs exists: ports have types, wrong connections are refused, a pipeline can be incomplete, and each
module has a status. What is missing:

- a position for each module, that changes nothing about the results
- a title, category, description and tags in module types, for the list on the side
- a description of the parameters, from which forms can be made
- zooming, and groups of modules, because a pipeline can have hundreds

It should need no framework, as the other packages, and must stay optional: in many apps the interface builds the
pipeline, and users never need to see it. A small app for tables made with it would be a good third test.

## Known gaps

- Changes of views, such as zooming or colors, cannot be undone.
- Ports are fixed. A view of any number of inputs has to declare them all.
- The dataflow diagram looks as in VisTrails, but is hard to read with hundreds of modules. Groups would help.
- The engine runs one module at a time to its end. One that shows partial results, as
  [ProgressiVis](https://github.com/progressivis/progressivis) does, could run the same pipelines.

## Later

- Read and write `.vt` files
- Merge histories. Versions have unique IDs for this.
- Playback of a history
