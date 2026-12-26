/**
 * @module Tables
 * Modules for tables that people can connect in the editor. Most come from the birds example, and only get what an
 * editor needs: a description, a group for the list, and what is known about each parameter.
 */
import { createPackage, defineModule, NO_ELEMENT } from '@vistrails/dataflow';
import { chart, filter, join, readTable, sum, table } from '../birds/birds.mjs';

const columnsOf = (rows) => Object.keys(rows[0] ?? {});
const tableColumns = (inputs) => columnsOf(inputs.table);

const read = {
  ...readTable,
  description: 'Reads a table from text with commas. The first line has the names of the columns.',
  icon: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  category: 'Data',
  tags: 'csv file open load',
  parameters: { text: { label: 'Text', kind: 'file' } },
};

/** Its data is not in the pipeline, so a file has it only if it was packed. */
const readWeb = defineModule({
  name: 'table.web',
  title: 'Table from the web',
  description: 'Reads a table with commas from a web address. The server has to allow this.',
  icon: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
  category: 'Data',
  tags: 'csv url download internet',
  outputs: { table },
  defaults: { address: '' },
  parameters: { address: { label: 'Address' } },
  async run(_, { address }) {
    if (!address) throw Error('Enter the address of a table');
    const response = await fetch(address).catch(() => undefined);
    if (!response?.ok) throw Error(`There is no table at ${address}`);
    return readTable.run({}, { text: await response.text() });
  },
});

const joinTables = {
  ...join,
  description: 'Adds the columns of the right table to the rows of the left one.',
  category: 'Rows',
  icon: 'M9 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12M15 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12',
  tags: 'merge combine',
  parameters: {
    column: { options: ({ left, right }) => columnsOf(left).filter((column) => columnsOf(right).includes(column)) },
  },
};

const filterRows = {
  ...filter,
  title: 'Filter',
  description: 'Keeps the rows whose value lies in a range.',
  category: 'Rows',
  icon: 'M4 5h16l-6 8v7l-4-2v-5z',
  tags: 'select range',
  parameters: { column: { options: tableColumns }, min: { kind: 'number' }, max: { kind: 'number' } },
};

const sort = defineModule({
  name: 'table.sort',
  title: 'Sort',
  description: 'Orders the rows by a column.',
  category: 'Rows',
  icon: 'M7 4v16M4 17l3 3 3-3M13 6h7M13 11h5M13 16h3',
  tags: 'order',
  inputs: { table },
  outputs: { table },
  defaults: { column: '', isDescending: false },
  parameters: { column: { options: tableColumns }, isDescending: { label: 'descending' } },
  run({ table: rows }, { column, isDescending }) {
    if (!columnsOf(rows).includes(column)) throw Error('Choose a column to sort by');
    const sign = isDescending ? -1 : 1;
    const compare = (a, b) => (a === b ? 0 : a < b ? -sign : sign);
    const order = rows.map((_, i) => i).sort((a, b) => compare(rows[a][column], rows[b][column]));
    const targets = new Uint32Array(rows.length).fill(NO_ELEMENT);
    order.forEach((from, to) => (targets[from] = to));
    const relation = { input: 'table', from: 'rows', output: 'table', to: 'rows', map: { kind: 'table', targets } };
    return { outputs: { table: order.map((i) => rows[i]) }, relations: [relation] };
  },
});

const sumGroups = {
  ...sum,
  title: 'Sum',
  description: 'Adds up a column for each group.',
  category: 'Rows',
  icon: 'M18 7V4H6l6 8-6 8h12v-3',
  tags: 'count aggregate total',
  parameters: { group: { options: tableColumns }, column: { options: tableColumns } },
};

const barChart = {
  ...chart,
  title: 'Bar chart',
  description: 'Draws a bar for each group.',
  category: 'Views',
  icon: 'M4 20h16M6 20v-7h3v7M11 20V5h3v15M16 20v-10h3v10',
  tags: 'plot histogram',
  parameters: { color: { kind: 'color', default: '#106780' } },
};

const showTable = defineModule({
  name: 'table.show',
  title: 'Table',
  description: 'Shows the first rows.',
  category: 'Views',
  icon: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14',
  tags: 'list data',
  inputs: { table },
  defaults: { rows: 20 },
  parameters: { rows: { min: 5, max: 100, step: 5 } },
});

export const tables = createPackage({
  name: 'table',
  title: 'Tables',
  description: 'Reads, changes and shows tables.',
  modules: [read, readWeb, joinTables, filterRows, sort, sumGroups, showTable, barChart],
});
