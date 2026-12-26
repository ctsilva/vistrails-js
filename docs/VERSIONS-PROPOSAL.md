# Proposal: who made a version, and versions without a dataflow

Status: a draft to decide on. Nothing is built or tried.

A later draft, the [proposal for a model](MODEL-PROPOSAL.md), says what a version is in general. Decide on that one first, because it
would change what is stored here.

This has two parts. **The stamp** is small, useful at once, and does not depend on the rest. **The split** changes the boundaries
of the packages, and needs a trial first.

## Where this comes from

The [VisTrails SDK](https://github.com/VisTrails/sdk) gave version trees to desktop apps that had no dataflow. The session and the
layout of the tree here follow it. Two of its ideas were left out:

- Every version got a stamp with the user and the date.
- An app needed no workflow to have versions.

# Part 1: the stamp

## The problem

> Who made this version, and was it a person or an assistant?

A version has a date, a name, a note and a picture, but not who made it. This matters when a file goes from one person to another, and
when an assistant proposes changes, as the [roadmap](ROADMAP.md) plans for upgrades.

## What it is

A version gets an optional `stamp`, with names and texts:

```json
{
  "id": 3,
  "label": "Weeks 22–30",
  "created": "2026-12-26T10:05:00.000Z",
  "stamp": { "user": "Ana", "app": "Birds 1.2" }
}
```

As in the SDK, the app says once who is working, and every new version gets a copy:

```js
startApp({ pipeline, views, stamp: { user: 'Ana' } });
```

| Name | Meaning |
| --- | --- |
| `user` | The person who was working |
| `agent` | The assistant that made the change, if there was one |
| `app` | The app, with its version |

These three have a fixed meaning, so that the panel can show them. An app can add others. The date stays in `created`.

## Rules

- **A stamp never changes.** Renaming a version or writing a note leaves it alone, and so does a change of colors, which makes no
  version. So it says who made the version, not who wrote the note.
- **Opening a file keeps the stamps in it.** Only new versions get that of the person who works now.
- **An assistant does not take the place of the user.** If any change since the last version came from an assistant, the new one has
  both `agent` and `user`, because a person accepted it.
- **A stamp changes no result.** It is not in a signature, so two people who do the same share the steps.

## What it does not say

A stamp is only what the app wrote. Anyone can change a file, so it proves nothing. That would need accounts or signatures. The
guide has to say this.

## Privacy

Names travel with a file, and people forget that they are there.

- The library writes no name by itself. In particular, it does not ask the browser or the system.
- `saveDocument` can leave out names from the stamps, such as `user`, for a copy to share.
- The guide says that the dates also tell when someone worked.

## What changes

- `Version` gets `stamp`, and `History.add` and `History.start` take one.
- `Session` holds that of the person who works now, and `propose` uses it. An edit can add to it, for an assistant. The session has to
  remember this until the version is made, because a draft can wait for a slow module.
- The panel shows it next to the date, and the search finds it.
- The file format stays at version 1. Its description already says that programs ignore names that they do not know. Old files
  open, without stamps.

# Part 2: versions without a dataflow

## The problem

> I have a drawing app. I only want versions.

[JupyterGIS](https://github.com/geojupyter/jupytergis) is a real app of this kind: its document is a map as JSON data, and it has undo but no
versions that we could find.

Now a version is always a pipeline. The [shapes tutorial](../tutorial/shapes.html) puts the whole drawing in a parameter of one module.
That works, but a person who only wants versions first has to learn about modules, ports and engines.

There is a second reason. The history should not depend on how things run, so that an engine can become more complex without
touching it. If both are in one package, only discipline keeps them apart.

## What would move

A new package, `@vistrails/versions`, has everything that needs no pipeline. `@vistrails/dataflow` uses it.

| Part | Needs pipelines now? | Goes to |
| --- | --- | --- |
| `History` | Only as the type of what it holds | `versions` |
| `Session` | Yes: it opens them, and asks what changed | `versions`, with three questions for the app |
| Tree, gallery and search of the panel | No | A panel for versions |
| Dataflow tab, list of differences, names of changes | Yes | Stays in `provenance-view`, which adds them to that panel |
| `Runner`, `Engine`, steps, `trace`, `verify` | Yes | Stay where they are |

## What a session has to ask

The session uses a pipeline for three things. An app without a dataflow would have to answer the same:

1. **How do I open and save it?** From the JSON data in a version to what the app works with, and back.
2. **Is it the same?** Then nothing happened.
3. **Does it only look different?** Then the version is changed in place, as with colors now. An app can always say no.

For pipelines, `Pipeline.open`, `changesFrom` and `computesLike` already give the answers. A drawing app can compare its JSON data,
and needs nothing else.

Drafts and previews are for changes that have to run first. An app without an engine would use one call that makes a version at once, as
`app.perform` does.

## States, actions, or either?

This is the main question. The SDK stored actions. MeshLab2 stores the action and the state. We store states.

| | States | Actions |
| --- | --- | --- |
| **Opening a version** | Always possible | Needs the code of every action before it |
| **Mistakes** | A version is what it was | A wrong inverse, or changed code, gives another state |
| **Comparing two versions** | Any two | Any two, after performing the actions of both |
| **What the user did** | Has to be guessed from the difference | Is there |
| **Size** | Grows with the document | Grows with the changes |

**I suggest states, with an optional note of the action.** The state is what counts. The action is only a description:

```json
{
  "label": "Move triangle",
  "state": { "shapes": [] },
  "action": { "name": "move", "parameters": { "shape": 3, "dx": 40, "dy": 0 } }
}
```

- The library never performs an action, so no code can make an old version wrong.
- Search, the panel and an exported script can use it.
- It says what a difference cannot, such as _smooth with strength 0.4_ instead of _20,000 vertices moved_.
- Pipelines could use it too, for edits of several modules at once.

"Either" sounds flexible, but every tool would have to handle both, and a file could be impossible to open without the app.

### Large documents

A state has to be small enough to repeat. A mesh is not. The app would keep it elsewhere, by its content ID, and put only the ID
in the state. The shapes tutorial already suggests this for large scenes. The library could help to store such data and to delete
what no version uses, but that is not part of this proposal.

Files with many versions of a large state could store only what differs between them. That is a matter of the file, and does not change what a
version is, so it can come later.

## Names in the file

A version has its pipeline in `pipeline`. For any other state, the name would be `state`. I suggest that dataflow files keep
`pipeline`, and that `dataflow` translates when it reads and writes. Then no file changes. The other way is one name everywhere and version 2 of
the format, with a reader for both.

## Who has to change

- Faceta and birdvis-js use `History` and `Session` directly. If `dataflow` exports both as before, already set up for pipelines, they
  should not have to change. The trial has to show this.
- `startApp`, the tutorials and the examples stay the same.
- The shapes tutorial becomes shorter, and is the test: it should not mention modules any more.

## Not in this proposal

- **Telling other tools about versions**, such as [GeoJupyter Trail](COMPARISON.md#provenance-by-observing), which logs what happens in a
  project. The unique ID of a version and its stamp are what such a log needs
- **Merging histories** and working on one together. Versions have unique IDs for this, and stamps will help
- **Who changed a note, and when**
- **Data of the app that people can change later** on each version, like the annotations of the SDK
- **Performing or inverting actions**
- **Times and failures of runs.** They belong to a [log of runs](COMPARISON.md#what-vistrails-js-could-take-from-the-others), next to
  the engine

# Steps

Each one can be committed alone.

1. **The stamp** in `History`, `Session` and the file format, with unit tests: old files open, stamps survive saving, and renaming does not
   change them
2. **The stamp in the panel and in `startApp`**, and leaving names out when saving
3. **The stamp of an assistant**, with a test that it survives a draft that waits
4. **A trial of the split** on a branch: `Session` with the three questions, and the shapes tutorial on top of it. Then run the tests of
   Faceta and birdvis-js. If the session gets harder to understand, stop here
5. **The package**, and the panel in two parts
6. **The note of an action**, first in the shapes tutorial

# To decide

1. **Is a person's name enough**, or do you want an e-mail address or another ID? I suggest that the app decides, and that the guide
   recommends a name only.
2. **States with a note of the action?** I suggest yes. The alternative is real actions, as in the SDK, which save space but need code to open
   a file.
3. **Is the split worth it without an app that asks for it?** None has asked. MeshLab2 has the right shape, but is written in C++. JupyterGIS is
   the best candidate: it is written in TypeScript, and its state is JSON data that refers to large files. But several people edit it at once, so
   it is open who makes a version, and what a preview means for the others. Nobody has talked to its developers about this. For the split also speaks that nothing is published, so moving code is cheap now. I would do steps 1 to 3 in any case, and decide after the
   trial in step 4.
