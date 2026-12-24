/**
 * @module Tables
 * Modules for tables that people can connect in the editor. Most come from the birds example, and only get what an
 * editor needs: a description, a group for the list, and what is known about each parameter.
 */
import { defineModule, NO_ELEMENT } from '@vistrails/dataflow';
import { chart, filter, join, readTable, sum, table } from '../birds/birds.mjs';

const columnsOf = (rows) => Object.keys(rows[0] ?? {});
const tableColumns = (inputs) => columnsOf(inputs.table);

const read = {
  ...readTable,
  description: 'Reads a table from text with commas. The first line has the names of the columns.',
  category: 'Data',
  tags: 'csv file open load',
  parameters: { text: { label: 'Text', kind: 'file' } },
};

const joinTables = {
  ...join,
  description: 'Adds the columns of the right table to the rows of the left one.',
  category: 'Rows',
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
  tags: 'select range',
  parameters: { column: { options: tableColumns }, min: { kind: 'number' }, max: { kind: 'number' } },
};

const sort = defineModule({
  name: 'table.sort',
  title: 'Sort',
  description: 'Orders the rows by a column.',
  category: 'Rows',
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
  tags: 'count aggregate total',
  parameters: { group: { options: tableColumns }, column: { options: tableColumns } },
};

const barChart = {
  ...chart,
  title: 'Bar chart',
  description: 'Draws a bar for each group.',
  category: 'Views',
  tags: 'plot histogram',
  parameters: { color: { kind: 'color', default: '#106780' } },
};

const showTable = defineModule({
  name: 'table.show',
  title: 'Table',
  description: 'Shows the first rows.',
  category: 'Views',
  tags: 'list data',
  inputs: { table },
  defaults: { rows: 20 },
  parameters: { rows: { min: 5, max: 100, step: 5 } },
});

export const tableModules = [read, joinTables, filterRows, sort, sumGroups, showTable, barChart];
