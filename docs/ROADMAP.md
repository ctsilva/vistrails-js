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
   - your own modules, with the editor
   - provenance, with the shapes example of the VisTrails SDK (`examples/shapes` there): people add, move and delete
     boxes and triangles, and each of these actions is a version. It has no dataflow to explain first.
   - a complete app
   - maps with Autark

## The editor

It has the list of modules on the side and the search by tags of [VisFlow](https://github.com/yubowenok/visflow), and the
look of VisTrails. It is optional: in many apps the interface builds the pipeline, and users never need to see it. What is
missing:

- groups of modules, because a pipeline can have hundreds
- selecting, moving and copying several modules at once
- views of another size
- a way to add modules by touch other than tapping them in the list

## Known gaps

- Changes of views, such as zooming or colors, can only be undone in the editor.
- Ports are fixed. A view of any number of inputs has to declare them all.
- The dataflow diagram looks as in VisTrails, but is hard to read with hundreds of modules. Groups would help.
- The engine runs one module at a time to its end. One that shows partial results, as
  [ProgressiVis](https://github.com/progressivis/progressivis) does, could run the same pipelines.

## Later

- Read and write `.vt` files
- Merge histories. Versions have unique IDs for this.
- Playback of a history
