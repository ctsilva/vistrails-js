# Proposal: one small model for provenance

Status: a draft to decide on. The examples were mapped by hand from real files and formats. Two trials, with the notebooks of VisTrailsJL
in Git and with files of VisTrails, are in `experiments/provenance-model`.

Many apps now keep some provenance, and each in its own way. This is a model that they could share. It describes what
happened. How an app runs, edits or draws is its own business.

# The model

There are two ideas.

**Data** is anything that an app can save: a table, a mesh, a map, a workflow, a notebook. Its name is the hash of its content.

**A step** says that something led to something else:

```json
{
  "from": { "map": "sha256:91c0…#map" },
  "to": { "map": "sha256:e07b…" },
  "how": { "move": { "shape": 3, "dx": 40 } },
  "who": "Ana",
  "when": "2026-12-26T10:05:00Z"
}
```

| Name | Meaning |
| --- | --- |
| `to` | What came out. Each result has a name and the hash of its data, or `null` if nobody knows the hash |
| `from` | What went in. Each has a name, and points to a result of an earlier step: the hash of the step, `#`, and the name there. A list, if several have the same name |
| `how` | What was done, in the words of the app |
| `who`, `when` | Who did it, and the date in ISO 8601 |

Everything is optional, but a step needs `from` or `to`. A program ignores names that it does not know.

**The name of a step is its own hash**, of its JSON text written in one fixed way. So a step cannot change without getting
another name, and there can be no loops.

**Steps are JSON that people can read.** A program can store them in a faster or smaller way. The hash is always that of the JSON
text, so this changes no names.

**A history is a set of steps**, one per line in a file. To add to it, append a line. To merge two, put them together: equal steps
are the same step.

**Names, notes and pictures are not part of steps**, because people change them. They are kept beside, for each step.
The data can be kept beside as well, by its hash, or left out if it is too large or can be computed again.

That is all.

## What follows from it

| | Is |
| --- | --- |
| A version | A step from the last state of the app to the next |
| A branch | Two steps from the same one |
| A merge | A step from two versions |
| Going back | Opening the data of an older step. Nothing is recorded until something changes |
| A run of a module | A step from its inputs to its outputs |
| A run of a workflow | A step from a version of the workflow, and data, to results |
| A run that failed, or a file that was read | A step without `to` |
| A file that changed, but nobody knows why | A step without `how` |
| Where a result comes from | The walk back along `from` |

The version tree and the origin of a result are **the same graph**. VisTrails and vistrails-js keep them apart, as a history and a log.

# Three examples

Hashes are shortened.

## 1. VisTrails

`gcd.vt` is an example of the original VisTrails, from 2013. It has 134 actions by one user, and a branch after action 71:

```xml
<action date="2013-10-14 15:21:42" id="72" prevId="71" session="2" user="Remi">
  <add id="190" objectId="25" what="connection" …>…</add>
  <add id="191" objectId="50" what="port" …>…</add>
  <add id="192" objectId="51" what="port" …>…</add>
</action>
```

```json
{
  "from": { "workflow": "(step of action 71)#workflow" },
  "to": { "workflow": "(hash after replay)" },
  "how": { "add": ["…", "…", "…"] },
  "who": "Remi",
  "when": "2013-10-14T15:21:42"
}
```

- **Fits:** each action is a step, and action 74 starts from the same one. `how` keeps the whole action, so nothing of it is lost.
- **Work:** the workflow after each action is not in the file. A converter has to replay the actions once.
- **Missing:** this file has no log of runs, but others do, see [below](#what-the-second-trial-showed). The date has no time zone.

## 2. vistrails-js

The example of the [file format](FILE-FORMAT.md#example) has two versions, and three steps of modules. The second version is:

```json
{
  "from": { "pipeline": "sha256:2405b722…#pipeline" },
  "to": { "pipeline": "sha256:a3b01955…" },
  "when": "2026-12-24T10:05:00.000Z"
}
```

This is how it counted the warm days:

```json
{
  "from": { "days": "sha256:603b28b4…#days" },
  "to": { "days": "sha256:5895fb08…" },
  "how": { "type": "days.above/1", "parameters": { "limit": 15 } }
}
```

- **Fits:** versions and runs have the same form. `from` is what a step in our file already has, the step before and its output.
- **Work:** our file does not say which steps belong to a version. A program finds out from the pipeline. A converter would do this, and
  write one more step for each version, from the pipeline to its results.
- **Missing:** who made a version, and when a module ran.
- **Left out:** the hash of the relations between rows. It can go in `how`, but only vistrails-js would understand it.

## 3. GeoJupyter Trail

The [prototype](https://github.com/geojupyter/prototype-trail) writes one line for each event. This follows its code. We had no real log.

```json
{ "cls": "AddAssetEvent", "id": "f9b7…", "timestamp": "…", "src_path": "/data/new.csv", "st_size": 17, "st_mtime": 1791341306.0, "entry": "77aa…", … }
{ "cls": "WatchdogEvent", "id": "b1bf…", "timestamp": "…", "src_path": "/data/new.csv", "event_type": "modified", "entry": "77aa…", … }
```

```json
{ "to": { "/data/new.csv": null }, "how": { "event": "added", "size": 17 }, "when": "…" }
{ "from": { "/data/new.csv": "(first step)#/data/new.csv" }, "to": { "/data/new.csv": null }, "how": { "event": "modified" }, "when": "…" }
```

- **Fits:** the ID that Trail gives a file becomes the chain of its steps, which goes on if the file gets another name. An event for reading
  has no `to`, and neither has one for deleting.
- **Work:** `how` here only says what was observed. The model has no word for the difference, so a viewer shows what the app wrote.
- **Missing:** the hash of the content, so nobody can tell if two files are equal, or get an old one back. Checkpoints group
  events, and would go beside, as a note on several steps.

## Git, and notebooks in it

A Git repository already has half of this. A commit is a step: its parents are `from`, its files are `to`, and it has an author and a
date. A merge has two parents. So a converter for Git gives version trees to everything that people keep there.

The notebooks of VisTrailsJL go further, because `#| inputs` says how the cells are connected:

```julia
#| module-id: print
#| module-type: basic:StandardOutput
#| inputs:
#|   - value: number.value
```

- **From Git:** who changed the notebook, when, and from which version. No code in VisTrailsJL has to change.
- **From the directives:** the workflow in each version. So two commits can be compared as workflows, by `module-id`, and not only as text.
  Commit `5c7ede5b4` shows why. In the text of `test_workflow.ipynb`, 13 lines became 3, mostly because the file was
  written in another way. In the workflow, two modules changed their type, from `test.basic` to `testpkg`, and nothing else.
- **Missing:** what was tried between two commits, and the runs. A notebook can have results in it, but nothing says that they belong to the
  code beside them. VisTrailsJL runs these workflows itself, so it could write a step for each run.

An ordinary notebook has the first part, but not the second.

## Can it answer the questions?

| | VisTrails file | vistrails-js file | Trail log |
| --- | --- | --- | --- |
| **Who made this?** | Yes | Not recorded | Only for a checkpoint, if given |
| **What came before it?** | Yes | Yes | Yes, for each file |
| **What differs?** | After replay, by a program that knows workflows | By a program that knows pipelines | Only that something does |
| **What data went in?** | Not in this file | Yes | Which files were read, but not for what |
| **Can it be run again?** | With VisTrails | With the app | No |

The gaps are in what was recorded, not in the model.

# What the examples changed

The first idea was a list of hashes in `from`, and that every step has a `to`. Three things did not fit:

- **Inputs need names.** Otherwise, nobody knows which one was subtracted from the other.
- **`from` points to a step, not to data.** Two steps can give the same data, and then its hash does not say which one was used.
  Files without a hash could not be followed at all.
- **`to` can be missing**, when something was only read, was deleted, or failed.

None of them needed a third idea.

# Where it is weak

- **The model does not say what format data has.** It starts with JSON, and the app knows what it means. A viewer that does not know the app
  shows the tree and the JSON data.
- **The same table can have two hashes** if two apps save it in different ways. Then nobody sees that it is the same. For files, the hash
  should be that of the bytes.
- **Nobody can check that a step is true.** A hash only shows that it was not changed later.
- **Details inside data**, such as which row became which point, stay with the app.
- **Many small events**, such as moves of a map, make many steps. The app has to join them before it records anything.

# Compatible with what?

1. **Reading**: a converter for each format. Nobody else has to change. This comes first.
2. **Writing**: an app also exports steps. [PROV](https://www.w3.org/TR/prov-o/) can be made from them, since a step is close to its
   activity, data to its entity and `who` to its agent.
3. **Replacing**: an app uses a library with this model for its own history.

For vistrails-js, the model could be what the package in the [proposal for versions](VERSIONS-PROPOSAL.md) stores. Its stamp becomes `who`. That would be a
new version of the file format, so it should wait until the model has been tried.

# What the first trial showed

`experiments/provenance-model` turns the Git history of the VisTrailsJL notebooks into steps, runs the workflows in them, and shows both on one
page. It has 31 steps from Git and 72 from 11 runs. It needs Node, Git and Julia:

```sh
node experiments/provenance-model/build.mjs ~/src/vistrailsjl --runs
```

**One graph is enough.** The page cannot tell a run from a version, and does not have to. Walking back from a notebook gives its versions only,
because no version comes from a run. Walking back from a result gives the modules that ran, and then the versions of the notebook and of the
package that they came from.

**It explained a real problem.** The first workflow, `test_workflow.ipynb`, fails in its old version and gives 12 in the next. The cause is a
package called `test.basic`, which hides the built-in `basic`. The differences between the two versions show just that name. The commit
message says the same.

It also changed some details:

- **A step has to be as small as what people ask about.** One step for a whole commit does not say which file led to which. So each file has a
  step, and `how` has the commit.
- **A run also comes from the code of its modules.** So `from` has the notebook and the package, next to the data.
- **People need a place to start.** Next to labels, there have to be names for some results, like the branches of Git.
- **In a merge, both sides have the same name.** So a name in `from` can have a list.

What it did not show: the history of these notebooks is short and has no branches or merges. Those were only tested with a small
repository made for that. All runs were made now, with today's VisTrailsJL, and not when the notebooks were written.

# What the second trial showed

The same page shows files of the original VisTrails, with their branches, tags, pictures and runs:

```sh
node experiments/provenance-model/build.mjs ~/src/vistrailsjl/examples/mta-yankees.vt
node experiments/provenance-model/check-vt.mjs ~/src/vistrailsjl/examples
```

All 124 examples can be converted. They have 7,300 versions by several people, and 77 have a log, with 7,293 runs of modules. The
log is a test of the converter: every module that ran is in the workflow of the version that it ran in.

**No third idea was needed.** The two files of VisTrails, the tree and the log, became one graph.

- **The list in `from` is needed here too**, because several connections can go to one input.
- **Two equal runs in the same second were one step.** Merging equal steps is right when histories are put together, and wrong
  here. So whoever records has to write something that tells runs apart. The trial puts the number of the run in `how`.
- **All files start with the same step**, the empty workflow. Putting two files together gives one tree.
- **A cached module does not say which run its result came from.** The log only says that it was cached.

**It found two problems in VisTrailsJL**, by comparing four files. A changed parameter loses its value, because `replay_change!` only puts back
locations. Of all changes in the examples, 4,196 are of that kind. Also, groups are left out.

## The file

A `.vt` file is a ZIP file with the tree, the log, pictures and mashups. Packages could add files of their own, with
`saveVistrailFileHook`. In the examples, only the one for web services does. The persistence package had data with a hash of the content,
in a store outside the file.

So a file for this model could be the same: a ZIP file with the steps, the labels, and as much of the data as one wants, each piece
under its hash. A small file and a complete one then differ only in which data is there.

# What the API showed

`@vistrails/history` has an API with this model. `examples/shapes` is the shapes example of the VisTrails SDK on top of it. The app
knows only its state, and calls `change`, `undo`, `go` and `save`. It needs no modules. With `record`, it can also say that a
picture came from a version. The page of the other trials opens its files.

## Large states

A state can have typed arrays. Each is kept once, by its hash, so versions share those that did not change, as in MeshLab2. An array
is also cut into blocks of 4 KB, and shares those that are the same in the version before. This is only a way to store:
the hash is that of the whole array, and there are no chains of differences to follow.

`experiments/history/measure.mjs` has a mesh with a million vertices, which takes 40 MB:

| | Added to the history |
| --- | --- |
| New colors | 4 MB |
| Move everything | 12 MB |
| 50 strokes of a brush, whole arrays | 600 MB |
| 50 strokes, blocks | 3.6 MB |
| 50 strokes, blocks, vertices in random order | 39 MB |
| 50 strokes, only a list of the changed numbers | 0.1 MB |

- **Blocks are enough if neighbors are near each other in the arrays.** Otherwise a list of changes would be much smaller. It
  could be added for single blocks, without changing any name.
- **The hash is the slow part.** In JavaScript, it takes about 0.2 seconds for 12 MB, and it is needed for every stroke. The browser
  has a fast one, but does not give the result at once. If the name of an array were the hash of the hashes of its blocks, only
  the changed blocks would need one. Then the size of a block would be a part of the model.
- **Arrays cannot be protected from changes** by the app. `save` finds out, but only then.

## vistrails-js on the same API

The packages now use this model. The state is the pipeline. Each module that ran is a `record`, from the version and the
results that it used, to its own results. [File format](FILE-FORMAT.md) has all names.

- **It fits.** Versions share runs, and nothing runs again when a saved history opens.
- **The result of a module is a description of its data**: its type, hash, number of elements and summary. So files stay small, and
  an engine in a worker can keep the data. When something needs it, the engine makes it again and checks the hash.
- **`how` is free for a dataflow**, because pipelines can be compared. The app does not have to say what changed.
- **A run belongs to the version that it first ran for.** A later version can use the same result. So there is one more step for each
  version that runs, with all its results in `from`, and in `how` the names of the modules that `ran`. This is like the execution
  log of VisTrails. A program that knows only the model can use it, and does not need signatures.
- **A preview is a fork.** To accept it, the session merges it. To reject it, the session forgets it. Two people can use the same
  calls to put their work together.
- **How a version is shown is an annotation**, because a version cannot change. This is for colors and the places of modules.
- **Files of version 1 open**, and become the same steps every time. They do not say who made a version, or when a module ran.

What is still open:

- **Random results** cannot be made again, so a file has only their description. It could keep the data of these. This is
  also what a file with its data inside would need.
- **If two people annotate the same step**, `merge` keeps what was here. Nobody is told.
- **A failure is only recorded for a version.** A change that fails before anyone accepts it leaves no trace.
- **The panel shows no runs yet**, and has no way to merge two files.

# How to try the rest

1. Converters for vistrails-js and Trail, as small scripts and not as packages.
2. The same page for all of them. Only the comparison of two states may know the app.
3. Then **a source that we did not think of here**, such as a log of Curio or an ordinary notebook. If that needs a third idea, the
   model is wrong.

# Decided

- **Names of people:** where they must not be seen, `who` has a hash instead. It should include a secret, because the hash of a
  name alone can be found by trying names. This has to be chosen from the start, since changing `who` later changes the steps.
- **Format:** JSON that is easy to read. Optimize later.

# To decide

1. **One graph for versions and runs?** After the trial I suggest yes, as long as the other sources do not show a problem.
2. **What is it called?** I suggest not to name it before it works.
