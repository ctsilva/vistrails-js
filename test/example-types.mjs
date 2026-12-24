/** The modules of the example in `docs/FILE-FORMAT.md`. */
import { defineModule, listOf } from '@vistrails/dataflow';

const days = listOf('days');
export const read = defineModule({
  name: 'days.read',
  outputs: { days },
  defaults: { values: [] },
  run: (_, { values }) => ({ outputs: { days: values } }),
});
export const above = defineModule({
  name: 'days.above',
  inputs: { days },
  outputs: { days },
  defaults: { limit: 0 },
  run: ({ days: values }, { limit }) => ({ outputs: { days: values.filter((value) => value > limit) } }),
});
export const types = [read, above];
