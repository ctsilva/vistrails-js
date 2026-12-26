# Proposal: modules with code that people write

Status: a draft to decide on. Nothing is built or tried.

## The problem

> How many species are there in each habitat?

The Birds example cannot answer this. It has modules to filter and to add up, but none to count species. Someone has to
write a module type, add it to the app, and build the app again. A person who only uses the app cannot do that, even if
the answer is three lines of JavaScript.

VisTrails had `PythonSource` for this: a module like any other, but its code belongs to the workflow, and the user writes it.

## What others do

| | Where code goes | What it looks like | Worth taking |
| --- | --- | --- | --- |
| **VisTrails** | `PythonSource`, an exception among fixed modules | A script with named ports | Code and ports are part of the workflow |
| **VisTrailsJL** | `JuliaSource`, and notebooks | A script with `get_input` and `set_output` | Code can define a type for others to use |
| **VisFlow** | The Script Editor node | `(input, content, state) => table` | A plain function from tables to a table |
| **Curio** | Almost every node | A script or a chart specification | Saving a node as a package node |

Here, fixed modules stay the normal case. They have forms, descriptions and row lineage that someone tested. A source module
is for what is missing.

## What the user does

1. In the editor, add **Code** from the list, and connect a table to it.
2. Write a function, and click **Run**:

   ```js
   ({ table }, { from }) =>
     Object.entries(Object.groupBy(table, (row) => row.habitat)).map(([habitat, rows]) =>
       from(rows, { habitat, species: new Set(rows.map((row) => row.species)).size }),
     );
   ```

3. The result appears as a preview, as after any other change. **Accept** makes it a version.
4. If the code fails, the message appears at the module, and the rest of the pipeline stays as it is.

`from(rows, row)` says which rows a new row was made from. It is optional, see [below](#which-rows-a-result-came-from).

## How it fits what is there

**The code is a parameter.** This is the main idea, and most of the rest follows from it:

- Signatures include parameters. So a change of the code repeats this module and those after it, and nothing else.
- Every version has the code that it ran with, and so does the file.
- Going back to a version brings back its code, and its results if they are still kept.
- `changesFrom` already finds modules with other parameters, so versions with other code can be compared.

This also avoids a weakness of fixed modules, where someone can change the code and forget to increase the version.

## What has to be new

### 1. Inputs that belong to a module

Now the ports belong to a type, so all modules of a type have the same ones. A source module needs its own, such as `left`
and `right`. Their names would be another parameter, `inputs: ['left', 'right']`, and `pipeline.typeOf(name)` would give a
type made for this module, as it already does for composites. As in VisFlow, a connected input cannot be removed.

There is one output. The engine finds a type by its name alone, and one fixed output means that this can stay so.

### 2. Which rows a result came from

A trace stops at a module that declares no relations. That would be a pity for code that only filters or sorts. In
JavaScript, `filter`, `slice`, `concat` and `sort` keep the row objects. So the module can look at each row of the
result:

- **It is a row of an input**: the relation is known, and the user writes nothing.
- **It was made with `from(rows, row)`**: the user said it.
- **Neither**: nobody knows.

If any row is of the third kind, the module declares no relations at all. The trace then ends there, and says that this is
not the source. A trace that silently leaves out rows would be worse.

Two limits have to be in the documentation:

- This says which rows a result is _made of_, not all that it depends on. If the code keeps the rows above the average, every
  row had a part in that.
- It trusts `from`. `verify` finds out if the relations change, but not if they were wrong from the start.

For this, and to protect results that other modules share, the rows that the code gets are frozen. Code that tries to change
one fails with a message.

### 3. A field for code

- A new `kind` of parameter, `code`. By default it is a plain text field, so the editor gets no new dependency. An app can
  give a better one, such as CodeMirror, which the tutorials already use.
- The code runs when the user asks, not at every key.
- The comparison of two versions shows which lines differ.

## Safety

**This is the main risk.** Until now, a file has only data, and opening one from a stranger is harmless. With source modules, a
file has programs.

A worker is not a protection. It keeps the page responsive, but code in it can use the network as the page does, and read what
the app stores in the browser.

### Ask first

Opening a file must not run its code. The library can already do most of this, because a pipeline opens without some of its
types:

1. The app opens a file with code **without** the type of source modules. These modules, and those after them, are then
   `unavailable`. The versions, notes, pictures and the rest of the pipeline work.
2. A message says: _This file has code in 2 modules. Run it only if you trust where it comes from._ The user can read the
   code first.
3. **Allow** opens the file again, with the type.

So this does not depend on a check that someone could forget: an engine without the type has no way to run the code.
The engine in a worker needs the same decision.

The same question has to come up when someone pastes modules with code. The answer is remembered in the browser and never in the
file, because otherwise the file could give the answer.

### What this does not do

After **Allow**, the code can do what the page can. For a local tool that may be enough. An app with accounts or private data
should not offer source modules until the code runs in an isolated frame, without network. That is possible, but a project of its
own.

Apps have to ask for source modules explicitly. An app that does not is as safe as today. Its content security policy also has to
allow code from text (`unsafe-eval`), which many sites forbid for good reasons.

### Code that never ends

A loop without an end blocks whatever runs it. In the page, this freezes the app. In a worker, `client.stop()` ends it, but results
that are not in a cache are lost and have to be computed again. So apps should offer source modules only with an engine in a worker.
Tutorials can do without.

## Code that gives another result each time

The library cannot see if code uses random numbers, the time or the network. VisTrails never reused results of `PythonSource`,
which is safe but slow.

I suggest treating it like any other module: **it counts as repeatable unless the user says that it is not**. Then `verify` really
computes it again, and says `different` if the user was wrong. If all code counted as random, `verify` could only ever say
`recorded`.

The cost: if the user was wrong, a result that was forgotten or comes from a file cannot be made again, and the library gives an error.
The message should say that the code may use random numbers or the time, and how to mark it.

Now `isDeterministic` belongs to a type. Here it would depend on a parameter, so the engine has to ask for it with the parameters of
the step.

## Not in the first version

- **Drawing.** VisFlow lets a script draw in its node. Here a view is never run by an engine and draws in the page, where no worker
  can contain it. So it should be a type of its own, with stricter rules.
- **Memory between runs**, as in VisFlow's stateful scripts. A result would depend on what ran before, which breaks signatures. What
  should be remembered has to be a parameter.
- **Other data than tables**, such as meshes or maps, and more than one output.
- **Parameters of its own**, such as a slider for the first week. For now, people change the number in the code.
- **Importing libraries.** Their versions would have to be part of the record.
- **Python.** It can run in the browser, but takes many megabytes.

## Later: from code to a module

Code that turns out to be useful should become a module with a name, as **Save as package node** does in Curio. A composite with
one source module inside may be all that this takes: it has a name, a description and chosen ports, and pipelines carry
its definition. This has to be tried. It would also need parameters of its own to be really useful.

A [notebook view](https://github.com/urban-toolkit/curio/blob/main/docs/USAGE.md#notebook-view) as in Curio is another proposal, but
depends on this one: fixed modules would show a form in their cell, and source modules their code.

## Steps

Each one can be committed alone.

1. **A trial** in `examples/tables`: a type with a fixed set of optional inputs, and its code as a text parameter. This needs no
   change in the library, and shows if the idea is useful
2. **Row lineage** from the row objects and `from`, with unit tests that trace through a filter, a sort, a join and a sum
3. **Asking before a file runs code**, with a test that opening one runs nothing. Nothing with source modules should be published
   before this
4. **Inputs with names**, for each module
5. **The field for code**, and the comparison by lines
6. **Marking code as not repeatable**, and the message when a result cannot be made again
7. A section in the guide, in the user's guide and in the cookbook, and the file format

## To decide

1. **Is asking enough for now?** I suggest yes, if apps have to ask for source modules explicitly and the guide says clearly who
   should not. The alternative is to wait for the isolated frame.
2. **Does code count as repeatable by default?** I suggest yes, because then `verify` can find mistakes.
3. **Where does it go?** I suggest a package of its own, such as `@vistrails/source`, so that an app without it has no way to run
   code from a file. The named inputs would still be in `dataflow`.
4. **Which app is the real case?** `examples/tables` is enough to build it. I do not know of a need in Faceta or birdvis-js, and
   without one, the trial in step 1 should decide if the rest is worth it.
