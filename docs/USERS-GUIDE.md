# User's guide

This is for people who use an app that was made with vistrails-js. You need no programming. If you want to make such an app,
read the [guide](GUIDE.md) instead.

These apps remember what you tried. You can go back to every result that you kept, and go on from there in another
direction, and nothing that you kept is replaced. All of this is in the panel called **Versions**.

- [Exercise: two answers to one question](#exercise-two-answers-to-one-question)
- [The buttons of the panel](#the-buttons-of-the-panel)
- [Computations that take long](#computations-that-take-long)
- [Files](#files)
- [Building the computation yourself](#building-the-computation-yourself)
- [If something is not as you expect](#if-something-is-not-as-you-expect)

## Exercise: two answers to one question

This takes about ten minutes, in the Birds example. Someone has to start it for you, or you do it as in the
[README](../README.md#start) and choose **Birds** on the first page. It shows how many birds were seen in each habitat, and at the
start it says grassland 11 and woodland 10.

Click **woodland** below the chart. The list shows the three observations that make up the 10 birds. It stays there, and
follows what you do next.

### 1. Try something, and reject it

Type 19 in **From week**, and press Tab. The chart changes to woodland 10 and grassland 7. At the bottom of the panel, a bar
says that this is a **preview**:

<img src="pictures/preview.png" width="600" alt="The Birds example. The chart shows woodland 10 and grassland 7, and below it are the three observations in woodland. At the bottom of the panel, it says Preview, Choose weeks: min 19, with the buttons Reject and Accept.">

A preview is a result that you have not decided about. Until you do, you cannot go to other versions. If you change the weeks
again, the new preview takes the place of this one.

Click **Reject**. The chart is as before, and the field says 18 again, which is the first week in the table.

### 2. Accept a result

Type 22, and press Tab. Now it is grassland 7 and woodland 8. The list says why: the 2 Wood Thrushes of week 19 are gone.
Click **Accept**.

The tree has a second version below **Start**. The one with the golden border is the one that you see in the chart.
Your versions are blue, and those that somebody else made are orange. The newer a version is, the stronger its color.

### 3. Say what it is

The app called the version "Choose weeks: min 22". Below the tree, click that name, and type `Without spring` instead. In the
field below it, write a note: `The two Wood Thrushes of week 19 are missing`.

There is no button to confirm this. The version now says "note" in the tree. When you are at another version, point at this one to read its note.

### 4. Go back

Click **Undo**. The chart says 11 and 10 again, but "Without spring" is still in the tree. Undo only goes to the version
above. **Redo** goes down again, to where you came from.

You can also click any version in the tree.

### 5. Keep a second answer

Click **Start** in the tree. Type 23, press Tab, and accept. Now there are two branches:

<img src="pictures/branches.png" width="424" alt="The tree. Two versions are below Start: Without spring, with a note, and Choose weeks: min 23.">

Woodland has 8 birds in both. The difference is grassland, which has none from week 23 on. Click **grassland** below the
chart, and then the two versions, to see it.

A new version always goes below the one that you were looking at. So to try an alternative, first go back to where it should start.

### 6. Change the color

Click **Color**, and choose another one. There is no preview, and no new version, because the numbers are the same. The color
belongs to the version that you see: "Without spring" still has the old one.

Undo does not take back a color. Choose the old one again.

### 7. Find a version again

Type `thrushes` in **Search versions**. The versions without this word become pale:

<img src="pictures/search.png" width="424" alt="The tree during a search. Only Without spring is not pale.">

The search looks at names, notes, dates and what was changed. If you type several words, it finds the versions that have all
of them.

Empty the field, and click **Gallery**. It shows the pictures of all versions, with the newest first:

<img src="pictures/gallery.png" width="424" alt="The gallery, with a picture of the chart for each of the three versions.">

### 8. Compare the two answers

Click **Tree**, and then the version from week 23. Below its note, click **Compare**. The panel shows it on the right, and the version
that it was made from on the left. Now click "Without spring" in the tree to compare with that one instead:

<img src="pictures/compare.png" width="424" alt="Two pictures side by side, Without spring and Choose weeks: min 23. Below them is what differs: Choose weeks, min 22 → 23, and Chart, color.">

Below the pictures is everything that differs in how they were made: the weeks, and the color from step 6.

While you compare, a click on a version only puts it on the left. The app still shows the one on the right. **Swap** exchanges
them, and **Done** ends the comparison.

**You are done if** the panel says "Versions · 3", and you can say what differs between the two answers.

## The buttons of the panel

| | What it does |
| --- | --- |
| **Versions** | Opens and closes the panel. The number says how many versions there are, without a preview. |
| **Undo**, **Redo** | Go to the version above, and down again to where you were last. They delete nothing. |
| **Tree** | All versions, and which was made from which. Click the current one to change its name. |
| **Gallery** | Their pictures, with the newest first |
| **Dataflow** | How the result was computed, see below |
| **Log** | What ran for each version, how long it took, and what failed, with the newest first. Click a name to go to that version. |
| **−**, **+**, **Fit** | Make the tree or the dataflow smaller or larger, or show all of it. A pinch, or the wheel with Ctrl or Cmd, does the same around the pointer. |
| **Accept**, **Reject** | Keep a preview as a version, or forget it |
| **☆ Prefer** | Marks the best version with a star. Only one can have it. |
| **Compare** | Shows what differs from another version, with both pictures. Click a version to choose the other one. |
| **Hide** | Hides a version and everything below it. Nothing is deleted. To see hidden versions, tick **Hidden** next to the search, and to bring one back, select it and click **Show again**. |

Some apps also have these:

| | What it does |
| --- | --- |
| **Before** | During a preview, shows the version before it, to compare |
| **Recompute** | In **Dataflow**, runs everything again, and checks that the results are still the same |

**A box with + on a line of the tree** stands for three or more versions in a row that have no branches, notes or star. Click it to
see them, and click − to hide them again.

**Dataflow** shows the steps of the computation, from the data at the top to the chart at the bottom. Each box is a
**module**. Click one to see its settings. This is where you find out later what exactly was done:

<img src="pictures/dataflow.png" width="424" alt="The dataflow of the Birds example. The module Choose weeks is selected, and its settings are below: column week, max 30, min 22.">

## Computations that take long

If a change needs a computation that takes long, it does not start by itself. The panel says that something changed:

<img src="pictures/needs-to-run.png" width="422" alt="The bar at the bottom of the panel says Changed, Needs to run, with the buttons Discard and Run.">

You can change more settings first. **Run** starts the computation, and its result is a preview as usual. **Discard** takes
back all changes since the last version. Going to another version also discards them.

Results that were computed since you opened the app are usually kept, so going back to such a version is quick.

## Files

Each app decides how you save, so look for its own button, such as **Save**. Unless your app says that it saves by itself, **your
versions are gone when you close the page without saving.**

A file has every version that you accepted, with names, notes, pictures and hidden versions. It does not have a preview, or a
change that has not run. So accept what you want to keep, and then save.

Many files do not have the results, and some do not have the data. The app computes the results again. Before you send a file
to someone, ask whoever made the app if the data is in it, or has to be sent as well. Also remember that the other person can read
all your notes and see all versions, including the hidden ones, when you made them, and your name if the app knows it.

### If a module is missing

A file can need a module that the app does not have, for example because the app is older or newer than the one that you used. The
file opens anyway, and the panel says "Not everything can run, because this app does not have …". In **Dataflow**, the missing
module and all that need it are red:

<img src="pictures/missing.png" width="424" alt="A dataflow with a missing module. It and the modules below it are red, with a dashed border.">

What you still have:

- the versions, with their names, notes and pictures
- the settings of all modules, also of the missing one
- the results of the modules that are not red

The chart can be empty, or still show another version, so do not trust it here. Nothing in your file is damaged. Open it in an app
that has the module, and everything works again. The person who made the app needs to know the name in the message.

## Building the computation yourself

Some apps have an **editor**, in which you connect the modules yourself. **Tables**, on the same page as Birds, is an example:

<img src="../public/pictures/tables.jpg" width="600" alt="The Tables example: a list of modules, the canvas with connected modules, and the settings of one.">

- **Add a module**: click it in the list on the left, or drag it to its place. **Find** also knows other words for it.
- **Connect it**: drag from the small square at the bottom of a module to another module. If the data does not fit, the editor
  says so. You can also choose the source under **Inputs** on the right.
- **Disconnect it**: click the line, and press Delete.
- **Change its settings**: select it, and use the form on the right.
- **See everything**: click **Fit**. **Arrange** also puts the modules in order.

A module that says "Needs an input" has to be connected. If a module fails, the form says why. The rest still runs.

| Keys and mouse | |
| --- | --- |
| Shift and click | Select one more module |
| Shift and drag | Select an area |
| Drag the background | Move the view |
| Ctrl and mouse wheel | Zoom |
| Arrow keys | Move what is selected |
| Delete | Remove what is selected |
| Ctrl+A | Select everything |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste |
| Ctrl+G | Make a group of what is selected, which takes less space. Enter opens and closes it. |
| Ctrl+Shift+G | Take the group apart |
| Ctrl+Z, Ctrl+Shift+Z | Undo and redo an edit |

On a Mac, use ⌘ instead of Ctrl.

### Save, and send it to someone

Above the editor of **Tables** are three buttons:

- **Save** makes a file with the modules, all versions and your notes. Tables that you chose from your computer are in it too.
- **Save with data** also adds what came from outside, here with the module **Table from the web**. Use it to send your work to someone, or to
  keep it for years: addresses stop working, and the file does not need them.
- **Open** shows what is in such a file. If some data cannot be found, you still see the versions, and a message says what is missing.

**Open** also takes `.vt` files of the original VisTrails. You see the versions, notes and pictures, each workflow, and in the **Log** what
ran and what failed. The modules are red, because their code is not in the file.

A change that you have not accepted is not saved. The page tells you.

### Two kinds of undo

The editor and the panel both have **Undo**, and they do different things:

- **Undo in the editor** takes back your last edit, however small, such as moving a module or changing a color. It forgets these
  edits when you go to another version.
- **Undo in the panel** goes to the version above. It only knows what you accepted.

## If something is not as you expect

| | Why, and what to do |
| --- | --- |
| I click a version and nothing happens. | There is a preview. Accept or reject it first. |
| I click a version, and the app still shows another one. | You are comparing. Click **Done**, or **Swap** to go to it. |
| Undo is gray. | There is a preview or a change that has not run, or you are at the first version. |
| Redo is gray. | You have not been further down from here, or that version is hidden. Click the version in the tree. |
| My last result is not there. | It was probably a preview that you did not accept. Set the same values again. |
| A version is not in the tree. | It can be hidden, or stand behind a **+** on a line. Tick **Hidden**, or search for it. |
| My change made no version. | It only changed how the result looks, not the result. |
| A field went back to its old value. | The computation failed with the new one. **Log** says why. Try another value. |
| The new version is in the wrong place. | It goes below the version that you were looking at. Go to the right one, set the same values again, and hide the other. |
| It says "Needs to run". | Click **Run**, see [Computations that take long](#computations-that-take-long). |
| Modules are red. | See [If a module is missing](#if-a-module-is-missing). |
