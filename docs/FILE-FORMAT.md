# File format

A file has all versions of a pipeline and the record of what they computed. It plays the part of a `.vt` file in
VisTrails. `saveDocument` writes it, `openDocument` reads it, and `app.save()` and the option `saved` of `startApp` use
them. This page describes version 1 for people who want to read or write such files with other programs.

It is JSON text in UTF-8. We suggest names that end in `.vt.json`.

## The parts

| Name | Meaning |
| --- | --- |
| `format` | Always `vistrails-js` |
| `version` | The version of the format, which is 1 |
| `types` | The module types that any version uses, as name and version. The start of a name is the package. This is only for a quick look, and `openDocument` ignores it. |
| `history` | The versions, see below |
| `steps` | What the versions computed, see below |
| `extra` | Optional. Anything that the app adds, as JSON data |

A program should ignore names that it does not know. If `version` is larger than what it knows, it should not open the
file.

## The history

`versions` is a tree. The `id` of a version is its position in the list. `parent` is the `id` of the version that it was
made from, which always comes before it, or `null` for the first. `uuid` tells it apart from the versions of all other
files. `label` is its name, and `created` is a date in ISO 8601. A version can also have:

- `note`: text that someone wrote
- `picture`: a small image, as a data URL
- `isHidden`: `true` if it is hidden, along with everything made from it

`current` is the `id` of the version that was open, and `preferred`, if it is there, that of the best one.

Every version has its whole `pipeline`, unlike in VisTrails, where it has the actions that lead to it. What was done is
the difference from the parent. In a pipeline,

- a module has a `name` that is unique in the pipeline, a `type`, and `parameters`. Parameters that the module chooses
  by itself are left out. `position` is where an editor shows it, in pixels.
- a connection goes `from` an output `to` an input. An input has at most one, and there are no cycles.
- `groups`, which is optional, has the parts that a diagram can show as one box. A group has a `name`, which no module or
  other group has, and `members`, which are names of modules and other groups. Nothing is in two groups. `title` and
  `isOpen` are optional. Groups change no result, so a program can ignore them. If all groups were single boxes, there
  would still be no cycles.
- `definitions`, which is optional, says what the composites are made of. These are modules made of modules, see below.

### Composites

`definitions` is an object. Each name in it is the type of a composite, such as `shapes.outline/1`, and the value has

- `name` and `version`, which are those in the type. `title`, `description`, `category`, `tags` and `icon` are optional.
- `pipeline`: the modules inside, as described above. It can have composites and definitions of its own.
- `inputs`: for each input, a list with the inputs inside that get the data, written as `module.port`
- `outputs`: for each output, the one inside that it comes from
- `parameters`: for each parameter, a list with those inside that it sets, written as `module.parameter`

To run a pipeline, a program puts the modules from inside in the place of the composite. A parameter of the composite
replaces the one inside, if the composite has it. Composites have no steps, but the modules inside do, and `types` in the
file has only these.

## The steps

A step is one run of a module. Versions share the steps that they have in common, and each comes after those that it uses.
The data is not in the file, because it can be computed again.

- `signature` identifies the step, and no two steps have the same. It is the hash of an object with the `type` of the module, its `parameters` as they are
  in the pipeline, and `inputs`: for each connected input, a list with the signature of the module before it and the name
  of the output. So a program can find the step of every module without running anything.
- `parameters` are those that were used, with all defaults.
- `inputs` says which output of which step came in.
- `outputs` describes the data: its `type`, an `id`, which is a hash of the content, and the number of `elements` in each
  set, which is a whole number from zero. A `summary` can have a small part of the data.

- `relations` is a hash of which elements of an input became which elements of an output. A step whose module says nothing
  about that has one too, that of an empty list. Files from before this was added do not have it.

The relations themselves are not in the file. A program finds out by running the module again, and the hash tells whether
they are the same as when the file was made.

Views, which are modules without outputs, and settings have no steps. A module that did not run has none either.

A hash is `sha256:` and the SHA-256 of JSON text without spaces, with the names in every object in the order of their
UTF-16 codes, and numbers and strings written as JavaScript does. For data, that object has the `type` and the
`content`, which are the `parts` of the data type. A typed array in them is replaced by
`{ "array": "Float32Array", "sha256": "…" }`, with the hash of its bytes in little-endian order.

For relations, it is the hash of a list. For each input and output with a relation, it has an object with the names `input`,
`from`, `output`, `to` and `pairs`, sorted by the first four in this order. `from` and `to` are the sets of elements, and
`pairs` is the SHA-256, without `sha256:`, of all pairs of an input element and an output element. Each pair is there once,
as two unsigned integers of 32 bits in little-endian order. They are sorted by the input element, and then by the output
element.

## Example

Two versions, which count days as warm above 20 and above 15 degrees. `test/document.test.mjs` opens this example.

```json
{
  "format": "vistrails-js",
  "version": 1,
  "types": ["days.above/1", "days.read/1"],
  "history": {
    "versions": [
      {
        "id": 0,
        "uuid": "00000000-0000-4000-8000-000000000001",
        "parent": null,
        "label": "Start",
        "created": "2026-12-24T10:00:00.000Z",
        "pipeline": {
          "modules": [
            { "name": "read", "type": "days.read/1", "parameters": { "values": [12, 19, 24] } },
            { "name": "warm", "type": "days.above/1", "parameters": { "limit": 20 } }
          ],
          "connections": [
            { "from": { "module": "read", "port": "days" }, "to": { "module": "warm", "port": "days" } }
          ]
        }
      },
      {
        "id": 1,
        "uuid": "00000000-0000-4000-8000-000000000002",
        "parent": 0,
        "label": "Warm: limit 15",
        "created": "2026-12-24T10:05:00.000Z",
        "pipeline": {
          "modules": [
            { "name": "read", "type": "days.read/1", "parameters": { "values": [12, 19, 24] } },
            { "name": "warm", "type": "days.above/1", "parameters": { "limit": 15 } }
          ],
          "connections": [
            { "from": { "module": "read", "port": "days" }, "to": { "module": "warm", "port": "days" } }
          ]
        },
        "note": "More days count as warm"
      }
    ],
    "current": 1
  },
  "steps": [
    {
      "signature": "sha256:7bdf238c295c3fe63f2ce696c526eef8c230a6cd59e77ef98e711acd2ef6411d",
      "type": "days.read/1",
      "parameters": { "values": [12, 19, 24] },
      "inputs": {},
      "outputs": {
        "days": {
          "type": "days",
          "id": "sha256:bce15f66ae7040b070f5698895cac3230add94e66a7b51714c1920f0241badc1",
          "elements": { "days": 3 }
        }
      },
      "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
    },
    {
      "signature": "sha256:b58849e131c2bd25599dec3ff149bcfd9d7f43489cc584fb66619a22d82b644e",
      "type": "days.above/1",
      "parameters": { "limit": 20 },
      "inputs": {
        "days": {
          "step": "sha256:7bdf238c295c3fe63f2ce696c526eef8c230a6cd59e77ef98e711acd2ef6411d",
          "output": "days"
        }
      },
      "outputs": {
        "days": {
          "type": "days",
          "id": "sha256:40ca82ca49b0ae3e3191e0b94f59252370066655b1e8729c017a198b74fc3838",
          "elements": { "days": 1 }
        }
      },
      "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
    },
    {
      "signature": "sha256:00aa8582f09a4ef73f275b44117466d41516ea45836bdb4425c34a9736fe3740",
      "type": "days.above/1",
      "parameters": { "limit": 15 },
      "inputs": {
        "days": {
          "step": "sha256:7bdf238c295c3fe63f2ce696c526eef8c230a6cd59e77ef98e711acd2ef6411d",
          "output": "days"
        }
      },
      "outputs": {
        "days": {
          "type": "days",
          "id": "sha256:5895fb08c0550b20523204c99072ebf2f876c3ad7bd13eb921002ba22c766c90",
          "elements": { "days": 2 }
        }
      },
      "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
    }
  ]
}
```

## Compatibility

Two kinds of versions matter, and they change for different reasons.

**The format** has the number in `version`. It only increases if older programs could misunderstand a file. New names can
appear without that. `openDocument` refuses files with a larger number than it knows.

**Each module type** has a version of its own, which is the number after the `/`. It increases when the same inputs could
give another result or other relations. A file never adapts to a new version: `days.above/1` and `days.above/2` are
different types, with different signatures.

Suppose that `days.above` now also counts the days that are exactly at the limit, so it became version 2. An app that only
has the new version still opens the file above. The history, notes and pictures are there, but the module `warm` is of a
type that is missing, so it cannot run. The record still says what it did.

To keep the old results, keep the old type. Both can be in one app:

```js
const above2 = {
  ...above,
  version: 2,
  run: ({ days }, { limit }) => ({ outputs: { days: days.filter((value) => value >= limit) } }),
};
const types = [read, above, above2];
const { history, steps } = openDocument(text);
const engine = new Engine(types, { steps });
const session = new Session(types, { history });
```

Now everything works as before, with version 1. To go on with version 2, change the type in the pipeline. This is an edit
like any other, so the user can accept or reject it, and the old version stays in the history:

```js
const description = session.pipeline.toJSON();
for (const module of description.modules) if (module.type === 'days.above/1') module.type = 'days.above/2';
session.edit(new Pipeline(types, description));
await engine.run(session.pipeline);
session.propose('Count days at the limit too');
```

If the parameters of the new version are different, change them in the same step.
