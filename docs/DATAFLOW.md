# Dataflow and provenance

`@faceta/dataflow` is a small library without dependencies. It knows nothing about scans or
meshes, so other projects can use it for their own data. `@faceta/operations` supplies
Faceta's geometry, and `@faceta/project` builds scan projects on both.

## Three questions

| | Question | Here |
| --- | --- | --- |
| Dataflow | What should be computed? | `Dataflow`: operations, parameters and connections |
| Provenance | What was computed, and from what? | `Provenance`: the steps that ran, and content IDs of their data |
| History | How did the user get here? | `History`: a tree of versions, each with a dataflow and its results |

These are independent. A dataflow can exist without ever running, and one dataflow can run on
many data sets. Provenance can record steps that were run one by one, with no dataflow.

They also connect. Running a dataflow adds steps to a provenance record and returns a `Run`,
which says which step each node became. Each version in a `History` has a `Run`, and so points
to both what was asked for and what came out.

The two can hold different values for one parameter. If a default depends on the data, the
dataflow leaves it open and the step has the value that was used.

## Terms

- **Data** is any value that never changes. Its `DataType` gives it a content ID, which is a
  hash, and says how many elements it has. Element 12 of a set is simply the one at position 12.
- **An operation** is a function from inputs and parameters to outputs. It has a name, a
  version, typed ports, and a `resolve` function that checks the parameters and fills in defaults.
- **A node** is an operation in a dataflow, and **a step** is one execution in the provenance.
- **A relation** says which input elements became which output elements. It is optional.
  Without it, a result can still be traced to steps, but not to elements.

Faceta has four types: `cloud` (points), `mesh` (vertices and faces), `poses` (scans) and
`report` (no elements).

## Example

```js
import { Dataflow, follow, Provenance, trace } from '@faceta/dataflow';
import { mesh, simplifyMesh, smoothMesh } from '@faceta/operations';

// What to compute
const flow = new Dataflow([smoothMesh, simplifyMesh])
  .source('surface', mesh)
  .add('smooth', smoothMesh, { mesh: { source: 'surface' } }, { iterations: 5 })
  .add('small', simplifyMesh, { mesh: { node: 'smooth', output: 'mesh' } }, { ratio: 0.1 });

// What was computed
const provenance = new Provenance();
const surface = await provenance.import(mesh, bunny, 'bunny.off');
const run = await flow.run(provenance, { surface });

// Which vertices of bunny.off became vertex 100?
const small = { step: run.steps.small, output: 'mesh' };
trace(provenance, small, 'vertices', [100]);

// Which vertices of the result came from vertices 5 and 6?
follow(provenance, { from: surface, set: 'vertices', elements: [5, 6] }, { to: small, set: 'vertices' });

// Change a setting. Smoothing does not run again.
const smaller = flow.change('small', { ratio: 0.01 });
await smaller.run(provenance, { surface }, { previous: run });
```

To compute only what is needed, such as what is on screen, name the nodes in `targets`.

[examples/birds.mjs](../examples/birds.mjs) does the same for tables: it joins and filters bird
sightings, counts them for a bar chart, and traces a bar back to its rows. It defines its own
data types and operations. Run it with `npm run example`, or open `/birds/` on the development
server to see it with the panels described below.

## Working with a history

A `Session` is what an app holds while someone works. It has the document that will be saved,
of which the history is a part, and calls your listeners after every change.

```js
const session = new Session({ history: history.toJSON(), names: {} });
session.subscribe(() => draw(session.document, session.current));

session.propose(computed); // a document with one more version, shown as a preview
session.annotate(session.current.id, 'Fewer gaps with the larger radius');
session.accept(); // or session.reject()

session.undo(); // to the parent
session.redo(); // back to the child that the user came from
```

There is one version per accepted result. Settings that were only tried are not recorded. To
compute a preview, run the dataflow on `provenance.fork()`. If it is rejected, drop the fork, and
the record never had those steps.

Besides its run, a version can have:

- an `action`, which is what the user asked for, as JSON data of your own design
- a note, a name, and a `picture` of the result as a data URL
- `isHidden`, which hides it along with everything made from it. Nothing is ever deleted.

One version can be marked as preferred. Each has a `uuid` that no other version has, in this history
or any other, so that histories could be merged later.

## Showing a history

`@faceta/provenance-view` has two views for any app:

```js
import { ProvenancePanel, StepGraph } from '@faceta/provenance-view';

const panel = new ProvenancePanel({
  describe: (version) => ({ detail: 'radius 5', action: 'Smoothed with radius 5' }),
  select: (id) => session.select(id),
  settle: (isAccepted) => (isAccepted ? session.accept() : session.reject()),
});
document.body.append(panel.element);
panel.show(session); // it follows the session from here on

const graph = new StepGraph(container, { title, lines, select });
graph.draw(provenance.steps, Object.values(session.current.run.steps));
```

The panel has the tree, the gallery, search, details, undo and redo, and previews. The page must link
`@faceta/provenance-view/style.css` and define the color variables listed there. `app/birds/` is a
complete small example.

Actions, collapsing trees, galleries, search and hiding follow the
[VisTrails](https://www.vistrails.org/) SDK, which added provenance to existing desktop programs.
Unlike VisTrails, a history here has one version per accepted result, not one per change.

## Saving

`JSON.stringify` works on the steps of a provenance record, on a dataflow, on a run and on a
history. None of them contains data. `Provenance.open` checks saved steps and starts without
data. Supply what you saved with `provide`. `restore` computes the rest again, and accepts only
the recorded result. A dataflow does this by itself when it needs earlier data.

Give a `Provenance` a `ResultCache` to keep results between sessions, for example in a browser
database. The cache decides which operations are worth keeping. A damaged entry is ignored and
computed again. Replay never uses the cache.

## Randomness

Equal deterministic computations run once, although each use gets its own step. Set
`isDeterministic: false` on an operation that can give different results. Replay cannot repeat
it, so it takes the saved output and continues from there. Later steps are identified by the
data that they actually received, so they can still be verified. With `previous`, a random node
keeps its result until its parameters or inputs change.

Prefer to take a random seed as a parameter, which makes the operation deterministic.

## Replay

`JSON.stringify(provenance.steps)` is the whole record. It holds content IDs, not data, so save
the data separately. `replay` computes the steps again and gives a verdict on each:

| Verdict | Meaning |
| --- | --- |
| `verified` | The same result again |
| `close` | Another result, but within the tolerance of the operation |
| `recorded` | Supplied from saved data: imports and random steps |
| `different` | Another result |
| `unverified` | Could not be checked: something is missing, or an earlier step was not reproduced |
| `skipped` | None of the `targets` needs it |

JavaScript engines can round functions such as `Math.sin` differently. An operation whose
results depend on that can define `isClose`. ICP accepts poses that differ by less than its
own stopping tolerance. After a `close` step, replay continues with the saved result.
