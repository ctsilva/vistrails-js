# Provenance in vistrails-js and related systems

Written on December 26, 2026, from the code and documentation of these commits:

| Project | Commit | What it is |
| --- | --- | --- |
| [Curio](https://github.com/urban-toolkit/curio) | `221541bf5` | A web app for urban visual analytics, in which several people edit a dataflow together |
| VisTrailsJL | `cc873d839` | VisTrails in Julia. The repository also has the original Python VisTrails |
| vistrails-js | `06cea22` | Libraries that add dataflow and provenance to web apps |
| [MeshLab2](https://github.com/cnr-isti-vclab/meshlab2) | `d29a1d2b` | A desktop app to process and edit meshes and point clouds. It has no dataflow |
| [VisFlow](https://github.com/yubowenok/visflow) | `bbfc19c` | A web app for visual data exploration with a dataflow |
| [VisTrails SDK](https://github.com/VisTrails/sdk) | `b5549d4` | Version trees for any desktop app, without a dataflow. VisTrails, Inc. developed it from 2009 to 2011 |
| [GeoJupyter Trail](https://github.com/geojupyter/prototype-trail) | `1f61fdec8` | A prototype that logs what happens to the files of a project, across Jupyter tools |
| [JupyterGIS](https://github.com/geojupyter/jupytergis) | `11900652` | A map editor in Jupyter, in which several people edit a map together |

This describes vistrails-js before `@vistrails/history`. Since then, versions and runs say who, when and what failed, histories can be
merged, and apps without a pipeline can keep versions too.

Only the unit tests of vistrails-js were run. Everything about the others comes from reading.

## In short

They record different things.

- **Curio** is best at who changed what, and when.
- **vistrails-js** is best at what a result came from, and whether it can be trusted.
- **VisTrailsJL** keeps the model of VisTrails and has the most capable engine, but cannot save a version tree yet.
- **MeshLab2** has a version tree without a workflow: its versions are states of the data.
- **VisFlow** follows selected rows through a dataflow, and logs what the user does, but has no versions.

The version tree with an action behind each step comes from VisTrails. See [Change-based provenance](#change-based-provenance).

## Side by side

The systems that are closest to vistrails-js. [MeshLab2](#meshlab2) and [VisFlow](#visflow) are below.

| | Curio | VisTrailsJL | vistrails-js |
| --- | --- | --- | --- |
| **What makes a version** | Adding or removing nodes and connections, a pause in typing, an agent's edit, a save, going back | An action from a `.vt` file, a commit, or a change of a live input | A result that the user accepts |
| **Version tree** | Yes, shared live by all editors | Yes, drawn as SVG | Yes, with notes, pictures, search and hiding |
| **Author of a version** | A person or an agent | A user name | Not recorded |
| **Record of a run** | Per node: code, times, and the _types_ of inputs and outputs | Per module: times, errors, cache hits, machine and user | Per module: resolved parameters, inputs and hashes of outputs. No times or failures |
| **Reusing results** | The latest result of each node | By signature, in memory | By signature, across versions, and optionally in a persistent cache |
| **Lineage** | From a dataset to its node and dataflow, across projects | None by row | By row or other element, backward and forward |
| **Checking a result** | No | No | `verify` computes it again and compares |
| **Comparing versions** | No. Scenarios are compared side by side in one dataflow | Not in Julia | Settings and structure, but not data |
| **How it is saved** | A log on the server that grows with each change | `save_vistrail` is not implemented. Workflows in notebooks can be saved, and versioned with git | A JSON file, with a whole pipeline for each version |

## Curio

**Strengths**

- Every version says who made it. An agent's change also says which agent, and who asked for it.
- Each node has its own tree of runs and edits, so you can go back in one node and leave the rest alone.
- The history is a list of points in the log of the shared document. A version is rebuilt from the state at the start of
  its day and the changes after that, so it needs no copy of the dataflow.
- A computed dataset knows the node and dataflow that made it, even in another project.
- Agents can read a node's history.

**Gaps**

- Changing the value of a widget makes no version, and the entry of a run does not list the values. The next version
  includes them, but trying several values leaves no trace of its own in the tree.
- Running a node again replaces its computed dataset. An old run shows its code, but not its result.
- Lineage stops at datasets. It cannot say which rows are behind a bar.

## VisTrailsJL

**Strengths**

- It reads `.vt` files and replays their actions, also without the packages that they use.
- The engines are separate from the pipeline: one that runs everything once, one with a cache, a parallel one, and a
  progressive one that shows partial results.
- The log has what a run record needs: start and end, errors, cache hits, the machine and the user.
- `VersionRecorder` turns each change of a live input into a version, so an exploration becomes a branch.

**Gaps**

- `save_vistrail` only throws an error, although the README says that it writes `.vt` files. Commits through the web
  server are lost when it stops.
- The engine always logs version `-1`, so a run does not say which version it belongs to.
- Signatures of functions depend on the running process, so the cache cannot be kept on disk.

The Python code in the same repository still has what none of the newer projects has: analogies, parameter exploration, query
by example, and export to PROV and OPM. It is the best reference when we design one of these.

## vistrails-js

**Strengths**

- A trace goes from a result to the rows behind it, and forward again for linked views.
- `verify` checks outputs and relations, and says how far each result can be trusted.
- Results belong to signatures, so going back to a version runs nothing if its results are still kept.
- Only accepted results become versions, so the tree stays readable.

**Gaps**

- It does not say who made a version, when a module ran, how long it took, or what failed.
- Every version has its whole pipeline. As the [roadmap](ROADMAP.md) says, 50 versions of 500 modules take about 3 MB.
- A signature has the version of a module type, not its code. If someone changes the code and forgets the version, this
  only shows when a result is computed again. Curio records the code itself.

## MeshLab2

Its undo history is a tree. After an undo, a new action makes a branch, and the old one stays. Each state has the action that
made it, with its parameters, and a snapshot of all layers and of the view.

| | MeshLab2 | vistrails-js |
| --- | --- | --- |
| **A version is** | The resulting data, and the action that made it | The pipeline that makes the data |
| **Going back** | Copies the state from memory | Uses results that are kept, or computes them again |
| **Changing an early step** | Go back to it, and repeat the later steps by hand or with a script | The modules after it run again |
| **After closing the app** | We found nothing that saves the tree | It is in the file |
| **Removing versions** | Branches can be deleted, and memory limits can prune them | Versions are hidden, and nothing is deleted |

**Strengths**

- From any step made by a filter, the user can go back to before it, with the filter open and its parameters filled in.
- The path to a state can be exported as a Python script, which also runs without the interface.
- States share what did not change. A step that only changes colors stores the colors, not another mesh.
- It works for direct editing, such as selecting faces, which does not fit in a pipeline.

**Gaps**

- The history lasts as long as the session. Only the exported script remains.
- There is no lineage by element. The name of a layer has a short history, such as `bunny (simplified, hull)`.

## VisFlow

**Strengths**

- What flows between most nodes is a subset of the rows of a table, with their colors and other visual properties. So a
  selection in one chart can be followed to the next one, as long as no node makes a new table.
- Every edit is an event with what is needed to undo it, and a message such as _edit script_.
- A log keeps all events, also those that were undone. It goes to the server when the diagram is saved, and can be
  replayed later to study how someone worked.

**Gaps**

- Undo is a stack, not a tree, so there are no branches to return to.
- Nodes that make a new table, such as scripts, break the link to the rows before them.
- There is no record of runs, and nothing to check a result with.

## Change-based provenance

VisTrails, which began in 2005, introduced change-based provenance for workflows: the system records the actions that turn one
version into the next, and a version is what you get by replaying them from the start. This gives history, branches, undo and
comparison from one mechanism, and says how a workflow came to be, not only what it is. See Callahan et al.,
[VisTrails: Visualization meets data management](https://doi.org/10.1145/1142473.1142574), SIGMOD 2006, and Freire et al., _Managing
Rapidly-Evolving Scientific Workflows_, IPAW 2006.

After more than 20 years, much of this has become common. The systems in this table have some form of it:

| | What changes | What is stored | Shape |
| --- | --- | --- | --- |
| **VisTrails** | The workflow | Actions | Tree |
| **VisTrails SDK** | Whatever the app changes | Actions, with room for their inverses and for checkpoints | Tree |
| **Curio** | The dataflow, with its code | A log of changes, with a state for each day | Tree |
| **MeshLab2** | The data | The action and the resulting state | Tree |
| **VisFlow** | The dataflow | Events that can be undone | Stack, and a log |
| **vistrails-js** | The pipeline | The resulting pipeline. The change is computed from two of them | Tree |

**The SDK took the version tree out of the workflow system.** It has versions, a session with undo and redo, storage, search,
playback and a gallery, but no modules and no engine. An app defines its own actions, and how to save, load and perform them. So
change-based provenance never needed a dataflow, and its shapes example is a drawing app.

**MeshLab2 is a particular instance, and closest to the SDK**: the nodes of its tree are versions, and each edge is an action with
its parameters that changes the data directly. The main difference is that every version has a state, so
it does not have to replay actions to go back. Versions share what did not change: the geometry of a mesh is stored once for all
states with the same geometry, and selection, colors and scalars are layers of their own, stored only where they differ from it. A
change of colors costs a layer, and not a copy of the mesh. Moving vertices costs a new copy of the geometry.

**vistrails-js is the least change-based of them in what it stores.** It can say what differs between two versions, but not in
which order the user did it, or what they tried on the way. That follows from having a version for each accepted result.

This table is about what the systems do. Whether one took an idea from another is a different question, and the code does not answer
it. We found no mention of VisTrails in the code or documentation of MeshLab2.

What is still rare is the rest of the picture. Among these systems, only vistrails-js traces a computed result back to the rows
behind it, and only it can check a saved result. So this is where it can add something new, more than with the version tree.

## Provenance by observing

The systems compared so far control what they record: a change goes through them. **GeoJupyter Trail** does the opposite. It watches a project from
outside, because people move between notebooks, maps and other tools. This is described in the
[initiative](https://github.com/geojupyter/initiatives/blob/main/initiatives/001-trail/index.md), which is partly a plan:

- Datasets are registered, and get an ID that stays the same when the file changes or moves.
- A log, to which lines are only added, says what happened to them and when.
- Notebook code is not analyzed. Trail notes that a file changed after a cell ran, but does not claim that the cell did it.
- Actions in JupyterGIS are to come from the signals of its model, with many small moves of a map joined into one.
- Export to RO-Crate and PROV-O is planned.

The prototype has the files, the log and checkpoints. A checkpoint groups events, with a message and an optional author. We found no
JupyterGIS events in it. A separate prototype explores those, and we did not read it.

| | Trail | vistrails-js |
| --- | --- | --- |
| **Covers** | A project with many tools | One app |
| **Knows** | That something happened, and when | What was computed, from what, and how |
| **Going back to a state** | Not a goal | Yes |
| **Identity of data** | An ID that is given once, for a file that can change | A hash of the content |

They complement each other. An app with vistrails-js could tell Trail when a version is accepted, with the version's unique ID and the
content IDs of the data. Then the log of the project would lead to a version that can be opened and checked.

**JupyterGIS itself has undo, but we found no versions in it.** Its document is a map as JSON data, shared through Yjs.

## Versions without a dataflow

The history and the session here follow the SDK, but with one difference: a version is always a pipeline. An app that only wants
versions puts its state in the parameters of a single module, as the [shapes tutorial](../tutorial/shapes.html) does. That works, and
a computation can be added later. But it has costs:

- People who only want versions have to learn about modules and pipelines first.
- Every version has the whole state, so a large document, such as a mesh, cannot simply be a parameter.
- Edits that belong together, such as the strokes of a brush, have no action that says what the user did.

The SDK suggests another cut: a package with only the tree, the session and the panel, for which a version is any JSON data or an action
that the app defines. The dataflow would be one user of it. It would also be a test of the rules below. The
[proposal for versions](VERSIONS-PROPOSAL.md) says how this could work.

## Provenance and execution

The version tree should not depend on how things run. MeshLab2 shows this from one side: its tree records which filter ran, but not how, and
a filter that is cancelled is simply rolled back. VisTrailsJL shows it from the other: four engines run the same pipelines.

In vistrails-js, the boundary is the signature and the step. The history has pipelines, and an engine gives a finished step for each
signature. Three rules keep it that way:

1. **The history never refers to an engine**, or to how a result was computed.
2. **Only complete results become steps.** A partial or interrupted one is not what the signature promises.
3. **What an engine knows about a run**, such as its duration, goes to a log of its own.

Then an engine that can be interrupted, or that shows partial results as ProgressiVis does, can take the place of the present one,
and old files stay valid.

## Different choices

These are not gaps. Each choice fits what the project is for.

**When to make a version.** Curio records everything, which suits people who edit together and need to see what others
did. The cost is a long history with many small steps. vistrails-js asks the user to accept a result, which gives a short
history of decisions, but forgets what was tried and rejected.

**Where alternatives go.** Curio's scenarios put them next to each other in one dataflow, where a chart can compare their
data. vistrails-js puts them in branches of the version tree. The dataflow stays small, but comparing the data of two
versions needs something new.

## What vistrails-js could take from the others

In this order:

1. **An author for each version**, a person or an agent. This can be a small, optional field. It helps with two things in
   the roadmap: upgrades that an assistant proposes, and merging histories.
2. **A log of runs**, with start, duration, failures and the version. It has to be separate from `Step`, because versions
   share steps by signature, and the same step can be computed several times. `WorkflowExec` in VisTrailsJL is a good
   model.
3. **A history of each module**, such as all versions in which a filter changed. `changesFrom` already finds the changes
   between two versions, so the file format stays as it is.
4. **Saving changes instead of whole pipelines**, for large pipelines. Curio's log shows that this works. It is the
   largest change, and makes files harder to read, so it should wait until an app needs it.

Two more ideas come from MeshLab2, and need no change of the file format:

- **Trying a step again** from the version tree: go to the version before it, with the form of the changed module ready.
- **Exporting a version as a script**, so that a colleague can run it without the interface of the app.

What it should not take:

- **A version for every change.** Accepting a result is what keeps the tree readable.
- **Scenarios in the dataflow.** The version tree already holds alternatives.

## To decide

1. **Where does the author's name come from?** The library has no accounts, so the app would have to give it.
2. **Is the log of runs part of the file?** It answers questions about old results, but grows with every run, and tells
   others who worked when.
3. **Does the log include runs that nobody accepted?** They show what was tried, but `saveDocument` now leaves out
   everything that no version uses.

## Note

`julia/docs/CURIO_VS_VISFLOW_COMPARISON.md` in VisTrailsJL describes an older Curio, with a SQLite database of 18 tables for
provenance. The history is now in log files next to each dataflow.
