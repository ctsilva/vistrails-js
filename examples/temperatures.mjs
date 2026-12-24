import { Engine, follow, Pipeline, trace } from '@vistrails/dataflow';

// What flows: lists of numbers. The parts identify a list, and its elements can be traced.
const numbers = {
  name: 'numbers',
  parts: (values) => ({ values }),
  elements: (values) => ({ numbers: values.length }),
};

// Three kinds of modules
const read = {
  name: 'read',
  version: 1,
  inputs: {},
  outputs: { values: numbers },
  resolve: ({ values }) => ({ values }),
  run: (_, { values }) => ({ outputs: { values } }),
};
const smooth = {
  name: 'smooth',
  version: 1,
  inputs: { values: { type: numbers } },
  outputs: { values: numbers },
  resolve: ({ weight = 0.5 }) => ({ weight }),
  run({ values }, { weight }) {
    const mix = (value, before) => (1 - weight) * value + weight * before;
    return { outputs: { values: values.map((value, i) => mix(value, values[i - 1] ?? value)) } };
  },
};
const above = {
  name: 'above',
  version: 1,
  inputs: { values: { type: numbers } },
  outputs: { values: numbers },
  resolve: ({ limit = 0 }) => ({ limit }),
  run({ values }, { limit }) {
    const kept = values.flatMap((value, i) => (value > limit ? [i] : []));
    // Says which input became which output, so that results can be traced.
    const pairs = Uint32Array.from(kept.flatMap((i, place) => [i, place]));
    const relation = {
      input: 'values',
      from: 'numbers',
      output: 'values',
      to: 'numbers',
      map: { kind: 'pairs', pairs },
    };
    return { outputs: { values: kept.map((i) => values[i]) }, relations: [relation] };
  },
};
const types = [read, smooth, above];

// What to compute
const pipeline = new Pipeline(types)
  .add('days', read, { values: [12, 20, 28, 24, 10] })
  .add('smooth', smooth, { weight: 0.5 })
  .add('warm', above, { limit: 20 })
  .connect('days.values', 'smooth.values')
  .connect('smooth.values', 'warm.values');

// Compute it
const engine = new Engine(types);
await engine.run(pipeline);
const result = { step: pipeline.signatures.get('warm'), output: 'values' };
console.log(await engine.value(result)); // [24, 26]

// Which smoothed day became the second result?
const [origin] = await trace(engine, result, 'numbers', [1]);
console.log(origin.elements); // [3]

// What became of the smoothed days 0 and 2?
const source = { step: pipeline.signatures.get('smooth'), output: 'values' };
const found = await follow(engine, { from: source, set: 'numbers', elements: [0, 2] }, { to: result, set: 'numbers' });
console.log(found.elements); // [0]

// Change a setting. Only the last module runs again.
const ran = [];
await engine.run(pipeline.configure('warm', { limit: 15 }), { finished: ({ type }) => ran.push(type) });
console.log(ran); // ['above/1']
