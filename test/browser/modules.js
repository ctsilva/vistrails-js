/** Numbers that are scaled, and a view that writes them down. The page and the worker both use them. */
import { defineModule, listOf } from '@vistrails/dataflow';

const numbers = listOf('numbers');
export const read = defineModule({
  name: 'read',
  outputs: { out: numbers },
  defaults: { values: [1, 2] },
  run: (_, { values }) => ({ outputs: { out: values } }),
});
export const scale = defineModule({
  name: 'scale',
  title: 'Scale',
  inputs: { in: numbers },
  outputs: { out: numbers },
  defaults: { by: 1, isRounded: false, mode: 'a' },
  async run({ in: values }, { by }) {
    if (by < 0) throw Error('Too small');
    // Lets a later change overtake this one.
    if (by === 5) await new Promise((resolve) => setTimeout(resolve, 60));
    return { outputs: { out: values.map((value) => value * by) } };
  },
});
export const text = defineModule({ name: 'text', inputs: { in: numbers }, defaults: { unit: 'm' } });
