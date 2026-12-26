/**
 * The only part that knows about apps. Each format can be read as a workflow, so that one comparison
 * is enough for all.
 */
import { workflowOf } from './notebook.mjs';

/** @returns The workflow in the data, or `undefined` if this is something else. */
export function readWorkflow(text) {
  return workflowOf(text) ?? vistrailsWorkflow(text);
}

function vistrailsWorkflow(text) {
  if (!text.includes('"format":"vistrails workflow"')) return undefined;
  const { modules, connections } = JSON.parse(text);
  const nameOf = (id) => `${modules[id]?.name} ${id}`;
  const read = {};
  for (const [id, { name, package: from, functions, annotations, inside, ports }] of Object.entries(modules)) {
    const parameters = {};
    for (const { name: key, values } of functions)
      parameters[key] = [parameters[key], values.join(', ')].filter((value) => value !== undefined).join(' | ');
    read[nameOf(id)] = {
      type: `${from}:${name}`,
      parameters,
      inputs: {},
      code: JSON.stringify([annotations, inside, ports]),
    };
  }
  for (const { from, to } of connections) {
    const inputs = read[nameOf(to.module)]?.inputs;
    if (inputs)
      inputs[to.port] = [inputs[to.port], `${nameOf(from.module)}.${from.port}`].filter(Boolean).sort().join(' and ');
  }
  return { modules: read };
}
