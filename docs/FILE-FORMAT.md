# File format

A file has all versions of a pipeline and the record of what they computed. It plays the part of a `.vt` file in
VisTrails. `saveDocument` writes it, `openDocument` reads it, and `app.save()` and the option `saved` of `startApp` use
them. This page describes version 2 for people who want to read or write such files with other programs.
`openDocument` also reads [version 1](FILE-FORMAT-1.md).

It is JSON text in UTF-8. We suggest names that end in `.vt.json`. With its data, it is a [ZIP file](#with-the-data) that ends
in `.vt`.

## Two layers

Everything that happened is a _step_, from something to something: a new version, or the run of a module. This layer knows
nothing about pipelines, and `@vistrails/history` alone can open the file. What the steps are about, such as a
pipeline, is the second layer. [The proposal](MODEL-PROPOSAL.md) explains why.

| Name | Meaning |
| --- | --- |
| `format` | Always `provenance/1` |
| `steps` | What happened. Each step comes after those that it uses. |
| `data` | What the steps used and made, by its hash |
| `arrays` | Optional. The typed arrays in the data |
| `labels` | Names for steps, by the ID of the step |
| `annotations` | Anything else that someone said about a step, by its ID |
| `current` | The ID of the version that was open |
| `app` | The program that wrote it: `name` is `vistrails-js`, and `version` is that of this format, which is 2. `types` has the module types that any version uses, for a quick look. |
| `extra` | Optional. Anything that the app adds, as JSON data |

A program should ignore names that it does not know. If the `version` in `app` is larger than what it knows, it should not
open the file.

## Steps

The ID of a step is the hash of the step. So it is not in the step itself, nobody can change a step without
everybody noticing, and two files can be put together. A step has

- `from`: what it used, by name. Each is the ID of an earlier step, `#`, and the name of one of its results. It can also be a
  list of these.
- `to`: what it made, by name. Each is the hash of something in `data`.
- `how`: what was done, as JSON data
- `who`: a name, or whatever stands for a person
- `when`: when it was done, in ISO 8601. It has no time zone if nobody knows it.

All are optional, but there is a `from` or a `to`. If nobody knows when something was done, there is no `when`.

A hash is `sha256:` and the SHA-256 of JSON text without spaces, with the names in every object in the order of their
UTF-16 codes, and numbers and strings written as JavaScript does.

### Annotations

These can change at any time, and an app can add its own. Known names are

- `note`: text that someone wrote
- `picture`: a small image, as a data URL. Other addresses are refused, because they could tell who opens a file.
- `hidden`: `true` if a version is hidden, along with everything made from it
- `preferred`: `true` for the best version
- `isNamed`: `true` if a person chose the label. The tree always shows such a version.
- `arrangement`: a pipeline that computes the same as that of the version, but is shown in another way. Someone moved a module, or
  chose another color. A program that has the module types checks this, and shows the version as it is recorded if the
  arrangement would compute anything else.

### Arrays

In `data`, `{ "array": "Float32Array", "sha256": "…" }` stands for a typed array, with the hash of its bytes in little-endian
order. `arrays` has a list `arrays` with each of them, and its `blocks`, which are positions in the list `blocks`. The bytes of an array are
those of its blocks, one after the other. Blocks are base64, and arrays can share them.

`how` can have such arrays as well. A pipeline has them only in parameters.

### Numbers

In `data` and `how`, `{ "number": "Infinity" }` stands for a number that JSON does not have. The others are `-Infinity`
and `NaN`.

## Versions

A step is a version if it has `state` in `to`. This is the whole pipeline, unlike in VisTrails, where a version has the
actions that lead to it. `state` in `from` is the version that it was made from. Only the first has none, and in files that were put together, there can be several of these. If the app knows what changed,
`how` has the names of modules that were `added`, `changed`, `removed`, `moved` or `regrouped`. In a pipeline,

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

## Runs

A module that ran is a step. Versions share the runs that they have in common. In `from`, `#pipeline` is the version that it first
ran for, and the other names are its inputs. In `to`, each output is a description of the data:

- `type`: the name of the data type
- `id`: a hash of an object with the `type` and the `content`, which are the `parts` of the data type
- `elements`: how many there are in each set, as whole numbers from zero
- `summary`, which is optional: a small part of the data

The data itself is not in the file, because it can be computed again. `how` has

- `module`: its name in the pipeline. One inside a composite is called `composite/module`.
- `type`, and `parameters`, which are those that were used, with all defaults
- `signature`: the hash of an object with the `type` of the module, its `parameters` as they are in the pipeline, and
  `inputs`: for each connected input, a list with the signature of the module before it and the name of the output. So a
  program can find the run of every module without running anything.
- `relations`: a hash of which elements of an input became which elements of an output, see below
- `start`: when it started. `when` is the end. It can be before the version, because a preview runs before anyone accepts it.
- `error`: why it failed. Then there is no `to`.

Views, which are modules without outputs, and settings have no runs.

After its modules, each run of a version has one more step, without `to`. In `from`, it has the version as `#pipeline`, and for each
module a list of its results. `how` has the names of the modules that `ran`, and of those that `failed`. The other
results are from earlier runs. So a program can tell which results a version has without knowing about signatures.

### Changes that failed

A change that failed is no version. It is a step from the version that someone changed, as `#pipeline`, to an `attempt`, which
is the pipeline that was tried. `how` says what was changed, as for a version, and has a list of `failures`. Each has the `module`, its
`title`, its `signature`, and the `message`. The same failure is only there once for each version.

### Relations

The relations themselves are not in the file. A program finds out by running the module again, and the hash tells whether
they are the same as when the file was made. A run whose module says nothing about that has the hash of an empty list. Old files do not have it.

It is the hash of a list. For each input and output with a relation, it has an object with the names `input`,
`from`, `output`, `to` and `pairs`, sorted by the first four in this order. `from` and `to` are the sets of elements, and
`pairs` is the SHA-256, without `sha256:`, of all pairs of an input element and an output element. Each pair is there once,
as two unsigned integers of 32 bits in little-endian order. They are sorted by the input element, and then by the output
element.

## With the data

The data itself can be next to the history, in a ZIP file that ends in `.vt`:

| Entry | Has |
| --- | --- |
| `history.json` | All of the above |
| `data/<id>.json` | An output, as JSON data. `<id>` is the `id` in its description, without `sha256:`. |
| `arrays/<hash>.<type>` | The bytes of a typed array, little-endian, such as `arrays/91c0….Float32Array`. In the JSON data, `{ "array": "Float32Array", "sha256": "91c0…" }` stands for it. |
| `relations/<signature>.json` | Which elements became which, if a module said something about that. It is a list of objects with `input`, `from`, `output`, `to` and `map`. |

Everything but `history.json` is optional, so anyone can remove entries, and the file is still valid. Numbers that JSON does not have are
written as [above](#numbers). A program should compare what it reads with the hashes in the record. The ZIP file has
no encryption, and is smaller than 4 GB.

### Files of the original VisTrails

The original VisTrails also has ZIP files that end in `.vt`. Theirs have an entry `vistrail` and no `history.json`. `openFile` reads them, and
saving makes a file of the kind above. VisTrails cannot open that one. This is what becomes of what they have:

| There | Here |
| --- | --- |
| An action | A version. Its `how` has the number of the version as `vistrail`. |
| A tag, notes, a thumbnail | `label` and `isNamed`, `note`, `picture` |
| A pruned branch | `hidden` |
| A module, such as `HTTPFile` of the package `org.vistrails.vistrails.http` | A module `HTTPFile 12` of the type `http.HTTPFile/1`, where 12 is its ID there |
| Functions of a module | Its `parameters`. A function with several values, or several calls, has a list. |
| Several connections to one input | The inputs `value`, `value 2` and so on |
| A group, or a subworkflow | A composite |
| A run in the log | A step from the version, without `to`. `how` has a `log`, which is a list with the `module`, its `title`, `start`, `end`, an `error`, and `isReused` if its result was there already. |

Their log has no data and no hashes, so an engine cannot use it. Dates have no time zone there, and get none here. The rest is not kept,
such as bookmarks, parameter explorations and mashups.

## Example

Two versions, which count days as warm above 20 and above 15 degrees. `test/document.test.mjs` opens this example.

```json
{
 "format": "provenance/1",
 "steps": [
  {
   "to": {
    "state": "sha256:3b4c5846856619f73136d3e1dd123490dc11f0c4892a9c82c5886ec630ba8942"
   },
   "who": "Ana",
   "when": "2026-12-24T10:00:00.000Z"
  },
  {
   "from": {
    "#pipeline": "sha256:e79e90e538f66ece31e072c48f262d4e72840f85b81e89ecf2dec0ac057ed67d#state"
   },
   "to": {
    "days": "sha256:4de657497e217ce0c7760d313a00fae5725852ca068031f1e3aefca3370a1038"
   },
   "how": {
    "module": "read",
    "type": "days.read/1",
    "parameters": {
     "values": [
      12,
      19,
      24
     ]
    },
    "signature": "sha256:7bdf238c295c3fe63f2ce696c526eef8c230a6cd59e77ef98e711acd2ef6411d",
    "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    "start": "2026-12-24T10:00:02.000Z"
   },
   "who": "Ana",
   "when": "2026-12-24T10:00:02.000Z"
  },
  {
   "from": {
    "#pipeline": "sha256:e79e90e538f66ece31e072c48f262d4e72840f85b81e89ecf2dec0ac057ed67d#state",
    "days": "sha256:984c17207bdd1a9d3aef12c4c1466f11805d27053a7e08a49be382e3325482c4#days"
   },
   "to": {
    "days": "sha256:3cfb8b6e67ef051f37f5252d0fb4bb92ce8c52572a1ae8c3e20299ff8d126216"
   },
   "how": {
    "module": "warm",
    "type": "days.above/1",
    "parameters": {
     "limit": 20
    },
    "signature": "sha256:b58849e131c2bd25599dec3ff149bcfd9d7f43489cc584fb66619a22d82b644e",
    "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    "start": "2026-12-24T10:00:02.000Z"
   },
   "who": "Ana",
   "when": "2026-12-24T10:00:02.000Z"
  },
  {
   "from": {
    "#pipeline": "sha256:e79e90e538f66ece31e072c48f262d4e72840f85b81e89ecf2dec0ac057ed67d#state",
    "read": [
     "sha256:984c17207bdd1a9d3aef12c4c1466f11805d27053a7e08a49be382e3325482c4#days"
    ],
    "warm": [
     "sha256:637aa704bf1052dfac3cd46da008924b7ed752f97a6a4e7f0b9aa9ccf454db8d#days"
    ]
   },
   "how": {
    "ran": [
     "read",
     "warm"
    ]
   },
   "who": "Ana",
   "when": "2026-12-24T10:00:02.000Z"
  },
  {
   "from": {
    "state": "sha256:e79e90e538f66ece31e072c48f262d4e72840f85b81e89ecf2dec0ac057ed67d#state"
   },
   "to": {
    "state": "sha256:a3b01955e43dd46bc727e2b4b75db91fc96027b139c482d1cd2f5eb2730b2857"
   },
   "how": {
    "changed": [
     "warm"
    ]
   },
   "who": "Ana",
   "when": "2026-12-24T10:05:03.000Z"
  },
  {
   "from": {
    "#pipeline": "sha256:d8ce1bd5f83943ec28d6b483d3913e8e3023c7c765e0e8cbdde2cc2585d2e826#state",
    "days": "sha256:984c17207bdd1a9d3aef12c4c1466f11805d27053a7e08a49be382e3325482c4#days"
   },
   "to": {
    "days": "sha256:8aa5af0fa115d0c9b207f69ba7fe312485f31a8376655181424278460471afd1"
   },
   "how": {
    "module": "warm",
    "type": "days.above/1",
    "parameters": {
     "limit": 15
    },
    "signature": "sha256:00aa8582f09a4ef73f275b44117466d41516ea45836bdb4425c34a9736fe3740",
    "relations": "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    "start": "2026-12-24T10:05:02.000Z"
   },
   "who": "Ana",
   "when": "2026-12-24T10:05:02.000Z"
  },
  {
   "from": {
    "#pipeline": "sha256:d8ce1bd5f83943ec28d6b483d3913e8e3023c7c765e0e8cbdde2cc2585d2e826#state",
    "read": [
     "sha256:984c17207bdd1a9d3aef12c4c1466f11805d27053a7e08a49be382e3325482c4#days"
    ],
    "warm": [
     "sha256:83006105f1b25a249a16aa26c435a973e110994339114eeb37906d6482a43d2e#days"
    ]
   },
   "how": {
    "ran": [
     "warm"
    ]
   },
   "who": "Ana",
   "when": "2026-12-24T10:05:03.000Z"
  }
 ],
 "data": {
  "sha256:3b4c5846856619f73136d3e1dd123490dc11f0c4892a9c82c5886ec630ba8942": {
   "modules": [
    {
     "name": "read",
     "type": "days.read/1",
     "parameters": {
      "values": [
       12,
       19,
       24
      ]
     }
    },
    {
     "name": "warm",
     "type": "days.above/1",
     "parameters": {
      "limit": 20
     }
    }
   ],
   "connections": [
    {
     "from": {
      "module": "read",
      "port": "days"
     },
     "to": {
      "module": "warm",
      "port": "days"
     }
    }
   ]
  },
  "sha256:4de657497e217ce0c7760d313a00fae5725852ca068031f1e3aefca3370a1038": {
   "type": "days",
   "id": "sha256:bce15f66ae7040b070f5698895cac3230add94e66a7b51714c1920f0241badc1",
   "elements": {
    "days": 3
   }
  },
  "sha256:3cfb8b6e67ef051f37f5252d0fb4bb92ce8c52572a1ae8c3e20299ff8d126216": {
   "type": "days",
   "id": "sha256:40ca82ca49b0ae3e3191e0b94f59252370066655b1e8729c017a198b74fc3838",
   "elements": {
    "days": 1
   }
  },
  "sha256:a3b01955e43dd46bc727e2b4b75db91fc96027b139c482d1cd2f5eb2730b2857": {
   "modules": [
    {
     "name": "read",
     "type": "days.read/1",
     "parameters": {
      "values": [
       12,
       19,
       24
      ]
     }
    },
    {
     "name": "warm",
     "type": "days.above/1",
     "parameters": {
      "limit": 15
     }
    }
   ],
   "connections": [
    {
     "from": {
      "module": "read",
      "port": "days"
     },
     "to": {
      "module": "warm",
      "port": "days"
     }
    }
   ]
  },
  "sha256:8aa5af0fa115d0c9b207f69ba7fe312485f31a8376655181424278460471afd1": {
   "type": "days",
   "id": "sha256:5895fb08c0550b20523204c99072ebf2f876c3ad7bd13eb921002ba22c766c90",
   "elements": {
    "days": 2
   }
  }
 },
 "labels": {
  "sha256:e79e90e538f66ece31e072c48f262d4e72840f85b81e89ecf2dec0ac057ed67d": "Start",
  "sha256:984c17207bdd1a9d3aef12c4c1466f11805d27053a7e08a49be382e3325482c4": "read",
  "sha256:637aa704bf1052dfac3cd46da008924b7ed752f97a6a4e7f0b9aa9ccf454db8d": "warm",
  "sha256:95a239db082fa1c9d11096652a992dabc08a8f6c6010feb536fd8834d19e999c": "Run",
  "sha256:d8ce1bd5f83943ec28d6b483d3913e8e3023c7c765e0e8cbdde2cc2585d2e826": "Warm: limit 15",
  "sha256:83006105f1b25a249a16aa26c435a973e110994339114eeb37906d6482a43d2e": "warm",
  "sha256:1c4fb0eab92011b33cc95b9c27d7ce68d883f46c9ba42ac406bc183b371149f0": "Run"
 },
 "annotations": {
  "sha256:d8ce1bd5f83943ec28d6b483d3913e8e3023c7c765e0e8cbdde2cc2585d2e826": {
   "note": "More days count as warm"
  }
 },
 "current": "sha256:d8ce1bd5f83943ec28d6b483d3913e8e3023c7c765e0e8cbdde2cc2585d2e826",
 "app": {
  "name": "vistrails-js",
  "version": 2,
  "types": [
   "days.above/1",
   "days.read/1"
  ]
 }
}
```

## Compatibility

Three kinds of versions matter, and they change for different reasons.

**The two layers** have the numbers in `format` and in `app`. They only increase if older programs could misunderstand a
file. New names can appear without that. `openDocument` refuses files with a larger number than it knows.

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
const session = new Session(types, history);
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
