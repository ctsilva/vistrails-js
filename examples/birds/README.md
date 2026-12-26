# Birds

A small app with a pipeline. It joins two tables, chooses weeks, and counts birds. The sightings are invented.

A bar says that 10 birds were seen in woodland. If the season starts in week 22, it
says 8. Which observation disappeared? Can you go back, try other weeks, and keep both? And what would a colleague need to
check your answer?

<img src="../../public/pictures/birds-versions.jpg" width="480" alt="The Birds example with three versions: the start, and two seasons that were made from it">

## The answers

There are three kinds, and an app gets all of them.

**What was computed?** The pipeline says so. When the weeks change, only the last two computations run again.

```text
sightings ─┐
           ├─ join ── choose weeks ── count ── chart
species ───┘
```

**What did I try?** The versions say so. Both seasons were made from the start, and none replaced another.

```text
Up to week 30:  woodland 10, grassland 11
├── Weeks 22–30:  woodland 8, grassland 7
└── Weeks 23–30:  woodland 8
```

The woodland bar is the same in both, so a number alone does not say which version it is from. The Bobolinks of week 22 make
the difference.

**Which data is behind it?** A trace says so, from the bar back to the rows of the tables.

```text
woodland 10
├── week 19  Wood Thrush     2
├── week 23  Indigo Bunting  3
└── week 24  Wood Thrush     5
```

So two Wood Thrushes of week 19 disappeared. In the example, click **woodland** below the chart to see this list, and it
follows when you change the weeks. A colleague needs the saved file and the modules. The file has the tables, all versions, and a record that can be
[checked](../../docs/GUIDE.md#checking-a-record).

## Without the page

`npm run example` prints this:

```text
grassland: 11 birds, from
   { species: 'Bobolink', week: 18, count: 4 }
   { species: 'Bobolink', week: 22, count: 7 }
   { species: 'Bobolink', habitat: 'grassland' }

woodland: 10 birds, from
   { species: 'Wood Thrush', week: 19, count: 2 }
   { species: 'Indigo Bunting', week: 23, count: 3 }
   { species: 'Wood Thrush', week: 24, count: 5 }
   { species: 'Indigo Bunting', habitat: 'woodland' }
   { species: 'Wood Thrush', habitat: 'woodland' }

From week 22: [ { label: 'grassland', value: 7 }, { label: 'woodland', value: 8 } ]
Changing the weeks ran only table.filter/1 and table.sum/1
```

So 2 of the 10 woodland birds are Wood Thrushes of week 19, and they are gone if the season starts in week 22.
