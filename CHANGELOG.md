# Changelog

The packages have no releases yet, so everything is in one list, with the newest first.

## Not released

### Changed

- **One history for versions and runs**, in a package of its own, `@vistrails/history`. Everything that happens is a step,
  from something to something. An app without a pipeline can use this package alone. `docs/MODEL-PROPOSAL.md` explains it.
  - `new Session(types, history)` takes a `History`. `session.history` and `session.versions` replace
    `session.acceptedDocument` and `session.document`. A session no longer holds other data of the app, so `session.update` is gone.
  - Versions are objects, and no longer numbers: `session.select(version)`, `version.parent.label`. `state` replaces `pipeline`,
    `when` replaces `created`, and `annotations` has the `picture` and `hidden`. The ID is a hash and replaces `uuid`.
  - `History` changes, and its methods no longer return a new one. `History.start(state, { label, who })` starts one.
  - `session.recordRun(engine.steps)` records what ran. `startApp` does this by itself. `saveDocument` no longer takes `steps`.
  - `session.annotate(version, { label, note, picture, hidden, preferred })` replaces `rename`, `setPicture`, `hide`, `reveal`
    and `togglePreferred`, and is like `history.annotate`, which keeps the same rules.
  - The type `Step` of `@vistrails/dataflow` is now `ModuleRun`, because `@vistrails/history` has steps of its own.
- **Version 2 of the file format.** `openDocument` reads version 1. Older programs refuse the new files.
- Apps that install the packages from a folder also need `@vistrails/history`.

### Fixed

- `startApp` opens a file even if its data is out of reach. Before, one missing source kept the whole history from opening.
- An `arrangement` in a file, or from a merge, that computes something else than its version is no longer used. Before, a
  version could show results that were not its own.
- A view that draws asynchronously is drawn once at a time. Before, an old drawing that took long could replace a newer one.
- The function that `app.bind` returns also stops the form from changing the app. Before, it only stopped the other direction.
- Previews that were rejected or replaced no longer stay in memory.
- In the tutorials, "Run all up to here" stops at the first cell that fails, and cells say if their output is from older
  code.
- A persistent `cache` no longer has results that depend on a random module. Another engine could take one that was made
  from other data.
- `EngineClient` forgets values and requests when a project is opened or stopped. Before, a new project could get values
  and steps of the one before. Requests that are still waiting are now rejected with `Cancelled`.
- `toJSON()` of a pipeline or history is a copy, so changing it does not change the original.
- Relations have to fit the data also when a result is made again or comes from a cache, not only when a module first runs.
- `openDocument` refuses files with repeated steps or invalid outputs.

### Added

- **Files with their data**: `app.pack()` makes a `.vt` file, which works for people who do not have the data. `openFile` reads it,
  and `pruneFile` removes data from it.
- **The tutorials and examples are online**, at https://ctsilva.github.io/vistrails-js/.
- **The tutorials have pictures** of modules, pipelines, versions and relations. They are drawn from the code of the cells.
- **Files of the original VisTrails open**, with their versions, tags, notes, pictures and logs.
- The tree always shows versions that a person named, as VisTrails does with tags.
- The settings in the editor stay on the right in smaller windows. Before, they went below.
- **The Tables example can save and open files**, with or without data, and read tables from the web.
- **A log in the panel**: what ran for each version, how long it took, and what failed. `listRuns` gives it to other programs.
- **Changes that failed are recorded**, with what was tried and why it failed. Before, they left no trace.
- **Running a module for each item of a list**: `defineEach` and `itemsOf`.
- **The version tree looks as in VisTrails**: blue ellipses for your versions, orange ones for those of others, and a golden
  border for the current one.
- **The panel shows any history**, also without a pipeline: `panel.show(history)`.
- **Who** made a version, with the option `who` of `startApp`, and **when** each module started and ended.
- **Failures** are in the record, with their message.
- **What came from what**, across versions and runs: `history.trace` and `history.usesOf`.
- **Histories that were made apart** can be put together: `history.fork` and `history.merge`.
- The shapes tutorial and `examples/shapes` show an app without a pipeline, with `@vistrails/history` and the panel.

- **Checking relations**: the record has a hash of them, so `verify` notices if a result now comes from other rows. There are
  two new verdicts, `other-relations` and `values-only`, which is for older files. `trace` and `follow` refuse relations that
  are not the recorded ones.
- **Comparing two versions** in the panel, with their pictures and what differs in how they were made: `listDifferences`.
- **Zooming** in the panel, and names of versions that can be changed on the tree.
- **Modules made of modules**: `defineComposite`, `pipeline.compose` and `pipeline.expand`. The editor makes a composite
  from a group.
- **Groups** of modules, in the pipeline, the panel and the editor: `pipeline.group`.
- **A file format** for all apps, with a version number: `saveDocument`, `openDocument` and
  [its description](docs/FILE-FORMAT.md). Texts from `app.save()` before that are refused.
- **Files with unknown modules** open, for example if a package is missing: `Pipeline.open`. Only these modules and those
  after them cannot run.
- **Packages of modules**: `createPackage`. The editor lists modules by package, and its option `types` is now
  `available`.
- **A dataflow editor**, as an optional package: `@vistrails/editor`, with `examples/tables`.
- **A simpler start**: `startApp`, `defineModule`, and defaults for the panel. The app of the first tutorial went from 182
  to 102 lines.
- **Tutorials** with cells that can be edited and run: the first app, an app that exists, shapes, modules, maps, and
  the JavaScript that they use.
- **A user's guide** for people who use an app: [docs/USERS-GUIDE.md](docs/USERS-GUIDE.md).
- **Projects to copy**: `starter`, and `projects` with an app before and after it got provenance.
- **A repository of its own.** The code started in Faceta.
