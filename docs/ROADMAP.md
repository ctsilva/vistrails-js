# Roadmap

The aim is that someone can add provenance to an app in an afternoon. The packages come from two real apps, but
nobody else has used them yet.

## In order

1. **A repository of its own.** Done.
2. **A first tutorial page.** Done: `tutorial/first-app.html`.
3. **A simpler start**, from what was hard to explain there. Done: `startApp`, `defineModule` and defaults for the panel.
   The app of the tutorial went from 182 to 102 lines, and most of the rest is its own work.
4. **A dataflow editor**, as an optional package. A first version is done: `@vistrails/editor`, with `examples/tables`.
5. **More tutorials**, as pages with cells that can be edited and run, like those of Autark:
   - your own modules, with the editor. Done: `tutorial/modules.html`.
   - provenance, with the shapes example of the VisTrails SDK. Done: `tutorial/shapes.html`.
   - a complete app
   - maps with Autark. Done: `tutorial/maps.html`.

6. **Packages of modules**, as in VisTrails. Done: `createPackage`, and the editor's list shows them.
7. **Opening files with unknown modules**, for example if a package is missing. Done: `Pipeline.open`. The versions, notes
   and pictures are there, and only these modules and those after them cannot run.

8. **A file format** for all apps, with a version number. Done: `saveDocument`, `openDocument` and
   [its description](FILE-FORMAT.md). Faceta and birdvis-js still have formats of their own.
9. **Groups** of modules, in the pipeline, the panel and the editor. Done: `pipeline.group`.
10. **Modules made of modules**, as the subworkflows of VisTrails. Done: `defineComposite`, and the editor makes one from a
    group. The species panels of birdvis-js use it.
11. **Running a module once for each item of a list.**
12. **Comparing two versions**, and exploring parameters in a grid of results.
13. **A user's guide**, for people who use an app, build one, or write packages.

## Upgrades

VisTrails packages had code that changed old modules into new ones. It was hard to write, and often wrong. Here, an
upgrade is a change to a pipeline that anyone can propose, for example an assistant based on a language model. The library
checks it: the pipeline has to be valid, and its results can be compared with the record. A person decides, and the
upgrade becomes a new version, so the old one stays.

## The editor

It has the list of modules on the side and the search by tags of [VisFlow](https://github.com/yubowenok/visflow), and the
look of VisTrails. It is optional: in many apps the interface builds the pipeline, and users never need to see it. What is
missing:

- adding a module to a group that exists, other than by grouping again
- views of another size
- choosing which parameters and ports a new composite has. It gets all of them
- opening a composite in place, as the panel does
- a way to add modules by touch other than tapping them in the list

## Known gaps

- Changes of views, such as zooming or colors, can only be undone in the editor.
- Ports are fixed. A view of any number of inputs has to declare them all.
- The dataflow diagram looks as in VisTrails. Groups make hundreds of modules readable, but only if
  someone made them. Many connections between groups are still hard to follow.
- The engine runs one module at a time to its end. One that shows partial results, as
  [ProgressiVis](https://github.com/progressivis/progressivis) does, could run the same pipelines.

## Later

- Read and write `.vt` files. The version tree can carry over, but the modules only run with packages that match.
- Merge histories. Versions have unique IDs for this.
- Playback of a history
