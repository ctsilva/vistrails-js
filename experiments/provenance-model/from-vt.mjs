/**
 * Read a file of the original VisTrails. Each action becomes a step from one workflow to the next. The
 * file only has the actions, so they are performed here. Each module in the log becomes a step as well.
 */
import { execFileSync } from 'node:child_process';
import { canonical } from './model.mjs';
import { parseXml } from './xml.mjs';

/** These are kinds of modules, and share their IDs. */
const MODULES = ['module', 'group', 'abstraction'];

/** @returns {{ versions: Map<string, { step: string, workflow: object }>, problems: string[] }} */
export function readVt(provenance, file, whoOf = (name) => name) {
  const unzip = (...args) => execFileSync('unzip', args, { maxBuffer: 2 ** 30, stdio: ['ignore', 'pipe', 'ignore'] });
  const names = unzip('-Z1', file).toString().split('\n');
  const read = (name) => (names.includes(name) ? parseXml(unzip('-p', file, name).toString()) : []);
  const [vistrail] = read('vistrail');
  const all = (tag) => vistrail.children.filter((child) => child.tag === tag);

  const notes = new Map();
  const note = (version, key, value) => notes.set(version, { ...notes.get(version), [key]: value });
  for (const { attributes: a } of all('actionAnnotation')) note(a.actionId, a.key, a.value);
  for (const { attributes: a } of all('tag')) note(a.id, '__tag__', a.name);

  const start = provenance.record({ to: { workflow: provenance.keep(canonical(workflowFrom(new Map()))) } });
  provenance.labels[start] = 'Empty workflow';
  const versions = new Map([['0', { step: start, parts: new Map(), workflow: workflowFrom(new Map()) }]]);
  const problems = [];
  const actions = all('action').sort((a, b) => a.attributes.id - b.attributes.id);
  for (const { attributes, children } of actions) {
    const { id, prevId, user, date } = attributes;
    const before = versions.get(prevId);
    if (!before) {
      problems.push(`Version ${id} comes from ${prevId}, which is missing`);
      continue;
    }
    const parts = new Map(before.parts);
    for (const change of children) perform(parts, change);
    const workflow = workflowFrom(parts);
    const step = provenance.record({
      from: { workflow: `${before.step}#workflow` },
      to: { workflow: provenance.keep(canonical(workflow)) },
      how: { version: id, actions: children.map(plain) },
      who: user && whoOf(user),
      when: dateOf(date),
    });
    versions.set(id, { step, parts, workflow });
    const { __tag__: tag, __thumb__: picture } = notes.get(id) ?? {};
    provenance.labels[step] = tag || describe(children);
    if (tag) provenance.bookmarks[`${step}#workflow`] = tag;
    if (picture && names.includes('thumbs/' + picture))
      provenance.pictures[step] = 'data:image/png;base64,' + unzip('-p', file, 'thumbs/' + picture).toString('base64');
  }
  // Without tags, start at the last version
  const last = versions.get(actions.at(-1)?.attributes.id);
  if (last) provenance.bookmarks[`${last.step}#workflow`] ??= 'Last version';
  read('log')
    .flatMap(findRuns)
    .forEach((run, i) => recordRun(provenance, versions, run, i + 1, whoOf, problems));
  return { versions, problems };
}

/** Parts of a workflow by kind and ID, each with the part that it belongs to. */
function perform(parts, { tag, attributes: a, children }) {
  const key = (id) => `${kindOf(a.what)} ${id}`;
  if (tag === 'delete') parts.delete(key(a.objectId));
  if (tag === 'change') parts.delete(key(a.oldObjId));
  if (tag === 'add' || tag === 'change')
    parts.set(key(a.objectId ?? a.newObjId), { what: a.what, owner: a.parentObjId, element: children[0] });
}

const kindOf = (what) => (MODULES.includes(what) ? 'module' : what);

function workflowFrom(parts) {
  const kinds = {};
  for (const [key, part] of parts) (kinds[key.split(' ')[0]] ??= []).push({ id: key.split(' ')[1], ...part });
  const ownedBy = (kind, owner) => (kinds[kind] ?? []).filter((part) => part.owner === owner);
  const byPosition = (a, b) => a.element.attributes.pos - b.element.attributes.pos;
  const modules = {};
  for (const { id, element } of kinds.module ?? []) {
    const { name, package: from, version, namespace } = element.attributes;
    const functions = ownedBy('function', id).sort(byPosition);
    const [place] = ownedBy('location', id);
    const annotations = ownedBy('annotation', id).map(({ element: e }) => [e.attributes.key, e.attributes.value]);
    const ports = ownedBy('portSpec', id).map(({ element: e }) => plain(e));
    modules[id] = {
      name,
      package: from,
      version,
      namespace: namespace || undefined,
      functions: functions.map((part) => ({
        name: part.element.attributes.name,
        values: ownedBy('parameter', part.id)
          .sort(byPosition)
          .map((p) => p.element.attributes.val),
      })),
      location: place && [Number(place.element.attributes.x), Number(place.element.attributes.y)],
      annotations: annotations.length ? Object.fromEntries(annotations) : undefined,
      ports: ports.length ? ports : undefined,
      // A group has a workflow in it
      inside: element.children.some(({ tag }) => tag === 'workflow') ? plain(element).children : undefined,
    };
  }
  const connections = (kinds.connection ?? []).flatMap(({ id }) => {
    const ends = Object.fromEntries(
      ownedBy('port', id).map(({ element: { attributes: a } }) => [a.type, { module: a.moduleId, port: a.name }]),
    );
    return ends.source && ends.destination ? [{ from: ends.source, to: ends.destination }] : [];
  });
  return { format: 'vistrails workflow', modules, connections };
}

/** Runs are at the top of a log, or in an element for the log. */
const findRuns = (element) => (element.tag === 'workflowExec' ? [element] : element.children.flatMap(findRuns));

function recordRun(provenance, versions, { attributes: run, children }, number, whoOf, problems) {
  const version = versions.get(run.parentVersion);
  if (!version) {
    problems.push(`A run is of version ${run.parentVersion}, which is missing`);
    return;
  }
  const { workflow } = version;
  const execs = new Map(
    children.filter(({ tag }) => ['moduleExec', 'groupExec'].includes(tag)).map((e) => [e.attributes.moduleId, e]),
  );
  const steps = new Map();
  const visit = (id) => {
    if (steps.has(id)) return steps.get(id);
    const { attributes: exec, children: inside } = execs.get(id);
    const { moduleName, groupName, tsStart, cached, completed, error } = exec;
    const name = moduleName ?? groupName;
    // Those below zero were only added for the run, for example to choose a cell
    if (workflow.modules[id]?.name !== name && !groupName && id >= 0)
      problems.push(`Version ${run.parentVersion} has no module ${id} ${name}, but it ran`);
    const from = { workflow: `${version.step}#workflow` };
    const to = {};
    for (const { from: source, to: end } of workflow.connections) {
      // The log does not have the data, so there is no hash
      if (source.module === id && completed === '1') to[source.port] = null;
      if (end.module !== id || !execs.has(source.module)) continue;
      const step = visit(source.module);
      if (!(source.port in (provenance.steps.get(step).to ?? {}))) continue;
      const reference = `${step}#${source.port}`;
      from[end.port] = end.port in from ? [from[end.port], reference].flat() : reference;
    }
    // Dates have no fractions of a second, so two runs could have equal steps
    const how = { run: number, module: id, name, vistrails: run.vtVersion };
    if (cached === '1') how.cached = true;
    if (completed !== '1') how.completed = completed;
    if (error) how.error = error;
    if (inside.length) how.log = inside.map(plain);
    const step = provenance.record({ from, to, how, who: run.user && whoOf(run.user), when: dateOf(tsStart) });
    provenance.labels[step] = name + (error ? ' failed' : '');
    steps.set(id, step);
    return step;
  };
  for (const id of execs.keys()) visit(id);
  const used = new Set(workflow.connections.map(({ from }) => from.module));
  for (const [id, step] of steps)
    if (!used.has(id) && id >= 0)
      provenance.bookmarks[step] = `Run of ${run.name || run.parentVersion}: ${provenance.labels[step]}`;
}

/** VisTrails did not write the time zone. */
const dateOf = (text) => text?.replace(' ', 'T') || undefined;

function plain({ tag, attributes, children, text }) {
  const made = { [tag]: attributes };
  if (children.length) made.children = children.map(plain);
  if (text) made.text = text;
  return made;
}

function describe(changes) {
  const names = { add: 'Add', delete: 'Delete', change: 'Change' };
  const main = changes.filter(({ attributes: { what } }) =>
    [...MODULES, 'connection', 'parameter', 'function'].includes(what),
  );
  const [first] = main.length ? main : changes;
  if (!first?.attributes.what) return 'Nothing';
  const { what } = first.attributes;
  const name = MODULES.includes(what) && first.children[0]?.attributes.name;
  const more = main.filter(({ attributes }) => MODULES.includes(attributes.what)).length - 1;
  return `${names[first.tag]} ${name || what}${name && more > 0 ? ` and ${more} more` : ''}`;
}
