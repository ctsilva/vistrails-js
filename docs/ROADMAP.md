# Roadmap

The aim is that someone can add provenance to an app in an afternoon. The packages come from two real apps, but
nobody else has used them yet.

What is done is in the [changelog](../CHANGELOG.md).

## Later, in no fixed order

- **Exploring parameters** in a grid of results, and comparing the data of two versions. The panel already compares their
  settings.
- **Merging in the panel.** `history.merge` works, but there is no button for it, and it does not say if two people wrote
  different notes on one version.
- **Packages on npm**, once the API is stable.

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

- In files from before the record had relations, `verify` can only compare the output values.
- Every version has its whole pipeline, so files of large pipelines grow quickly. With 50 versions of 500 modules, a file
  has about 3 MB without any results, and saving takes about 0.2 seconds.
- With `defineEach`, all items run again if one changes.
- An app that is running does not get the results of a history that it merges. It computes them again, and a random module
  can then give something else than what the other person saw.
- If two people wrote different notes on one version, merging keeps the one that is here, and does not say so.
- The packages are not on npm, so an app has to be next to this repository.
- Changes of views, such as zooming or colors, can only be undone in the editor.
- Ports are fixed. A view of any number of inputs has to declare them all.
- The dataflow diagram looks as in VisTrails. Groups make hundreds of modules readable, but only if
  someone made them. Many connections between groups are still hard to follow.
- The engine runs one module at a time to its end. One that shows partial results, as
  [ProgressiVis](https://github.com/progressivis/progressivis) does, could run the same pipelines.

## Later

- Read and write `.vt` files. The version tree can carry over, but the modules only run with packages that match.
- Show in the panel who else works on something, and what they suggest
- Playback of a history
