# Changelog

The packages have no releases yet, so everything is in one list, with the newest first.

## Not released

### Fixed

- A persistent `cache` no longer has results that depend on a random module. Another engine could take one that was made
  from other data.
- `EngineClient` forgets values and requests when a project is opened or stopped. Before, a new project could get values
  and steps of the one before. Requests that are still waiting are now rejected with `Cancelled`.
- `toJSON()` of a pipeline or history is a copy, so changing it does not change the original.
- Relations have to fit the data also when a result is made again or comes from a cache, not only when a module first runs.
- `openDocument` refuses files with repeated steps or invalid outputs.

### Added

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
