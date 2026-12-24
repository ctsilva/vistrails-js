# Roadmap

The aim is that someone can add provenance to an app in an afternoon. The packages come from two real apps, but
nobody else has used them yet.

## In order

1. **A repository of its own.** Done.
2. **A first tutorial page.** Done: `tutorial/first-app.html`.
3. **A simpler start**, from what was hard to explain there. Done: `startApp`, `defineModule` and defaults for the panel.
   The app of the tutorial went from 182 to 102 lines, and most of the rest is its own work.
4. **More tutorials**, as pages with cells that can be edited and run, like those of Autark: a first pipeline, your own
   modules, provenance, a complete app, and maps with Autark.
5. **A dataflow editor**, as an optional package, and a tutorial for it.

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
