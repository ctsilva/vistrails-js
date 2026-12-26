/**
 * What the `#|` lines in a notebook of VisTrailsJL say: its modules, and how they are connected.
 * It follows julia/src/notebook/parser.jl. The page uses it as well, so it must not import anything.
 */

/** @returns The workflow in the text of a notebook, or `undefined` if there is none. */
export function workflowOf(text) {
  let cells;
  try {
    cells = JSON.parse(text).cells;
  } catch {
    return undefined;
  }
  const modules = {};
  let name;
  for (const { cell_type, source } of cells ?? []) {
    if (cell_type !== 'code') continue;
    const { directives, code } = readCell([source].flat().join(''));
    name ??= directives.workflow;
    const id = directives['module-id'];
    if (id !== undefined)
      modules[id] = {
        type: directives['module-type'],
        parameters: directives.params ?? {},
        inputs: directives.inputs ?? {},
        code: code.trim(),
      };
  }
  return Object.keys(modules).length ? { name, modules } : undefined;
}

/** `key: value`, or a key with lines of ` - name: value` or `   name: value` below it. */
function readCell(source) {
  const directives = {};
  const code = [];
  let open;
  for (const line of source.split('\n')) {
    const content = /^\s*#\|\s?(.*)$/.exec(line)?.[1];
    if (content === undefined) {
      code.push(line);
      open = undefined;
      continue;
    }
    const [, indent, dash, key, value] = /^(\s*)(- )?\s*([^:]+?)\s*(?::\s*(.*?))?\s*$/.exec(content) ?? [];
    if (key === undefined) continue;
    if (open && (indent || dash)) open[key] = value ?? true;
    else if (value === '') open = directives[key] = {};
    else {
      directives[key] = value ?? true;
      open = undefined;
    }
  }
  return { directives, code: code.join('\n') };
}

/** What differs between two workflows, in words. Modules are the same if they have the same ID. */
export function compareWorkflows(before, after) {
  const words = [];
  for (const id of new Set([...Object.keys(before.modules), ...Object.keys(after.modules)])) {
    const [old, now] = [before.modules[id], after.modules[id]];
    if (!old) words.push(`${id} added (${now.type})`);
    else if (!now) words.push(`${id} removed (${old.type})`);
    else {
      if (old.type !== now.type) words.push(`${id}: type ${old.type} → ${now.type}`);
      if (old.code !== now.code) words.push(`${id}: code changed`);
      for (const [part, title] of [
        ['parameters', 'parameter'],
        ['inputs', 'input'],
      ])
        for (const key of new Set([...Object.keys(old[part]), ...Object.keys(now[part])]))
          if (old[part][key] !== now[part][key])
            words.push(`${id}: ${title} ${key} ${old[part][key] ?? 'not set'} → ${now[part][key] ?? 'not set'}`);
    }
  }
  return words;
}
