/**
 * @module Original
 * Opens a `.vt` file of the original VisTrails: its versions, tags, notes and pictures, and the log of what ran.
 *
 * The modules are Python code that is not in the file. So they are of unknown types, unless an app has types with the same
 * names, such as `basic.String/1`.
 */
import { History } from '@vistrails/history';
import type { PipelineDescription } from './description.ts';
import type { SavedDocument } from './document.ts';
import {
  moduleName,
  MODULE_KINDS,
  perform,
  pipelineFrom,
  type Parts,
  type WorkflowOptions,
} from './original-workflow.ts';
import { parseXml, unescape, type Element } from './original-xml.ts';
import { Pipeline } from './pipeline.ts';
import { decode, toBase64 } from './platform.ts';
import { PIPELINE, type HowLogged, type PipelineHistory, type Version } from './record.ts';
import type { ZipReader } from './zip.ts';

/** What VisTrails calls the history, and the log. */
const VISTRAIL = 'vistrail';
const LOG = 'log';
const FIRST = '0';
const NO_TYPES = [] as const;

export interface OpenedOriginal extends SavedDocument {
  /** What could not be kept. */
  problems: string[];
}

interface Known {
  version: Version;
  parts: Parts;
}

/** @throws If the file is damaged. */
export async function openOriginal(zip: ZipReader, { who }: { who?: string } = {}): Promise<OpenedOriginal> {
  const found = new Set<string>();
  const [vistrail] = await readXml(zip, VISTRAIL);
  const options: WorkflowOptions = {
    findSubworkflow: await readSubworkflows(zip),
    report: (problem) => void found.add(problem),
  };
  const history: PipelineHistory = History.start<PipelineDescription>({ modules: [], connections: [] }, { when: null });
  const versions = readVersions(history, vistrail, options);
  if (zip.has(LOG)) {
    try {
      recordLog(history, versions, await readXml(zip, LOG), options);
    } catch (error) {
      options.report(`The log is damaged: ${(error as Error).message}`);
    }
  }
  await annotate(history, versions, vistrail, zip);
  history.who = who;
  return { history, steps: [], problems: [...found] };
}

const readXml = async (zip: ZipReader, name: string) => parseXml(decode(await zip.read(name)));

/** Each has a file of its own, which is a whole history. The module says which version of it is used. */
async function readSubworkflows(zip: ZipReader): Promise<WorkflowOptions['findSubworkflow']> {
  const files = new Map<string, Element>();
  for (const name of zip.names) {
    const [, of] = /(?:^|\/)abstraction_(.*)\.xml$/.exec(name) ?? [];
    if (of) files.set(of, (await readXml(zip, name))[0]);
  }
  const made = new Map<string, Parts | undefined>();
  return ({ attributes: { name, namespace, internalVersion } }) => {
    const file = files.get(`${name}(${namespace})`) ?? files.get(name);
    if (!file) return undefined;
    const key = `${name} ${namespace} ${internalVersion}`;
    if (!made.has(key)) made.set(key, replay(file).get(internalVersion));
    return made.get(key);
  };
}

const childrenOf = ({ children }: Element, wanted: string) => children.filter(({ tag }) => tag === wanted);

/** The actions of people, each after the one that it continues. */
const actionsIn = (vistrail: Element) =>
  childrenOf(vistrail, 'action').sort((a, b) => Number(a.attributes.id) - Number(b.attributes.id));

function replay(vistrail: Element): Map<string, Parts> {
  const all = new Map<string, Parts>([[FIRST, new Map()]]);
  for (const { attributes, children } of actionsIn(vistrail)) {
    const before = all.get(attributes.prevId);
    if (before) all.set(attributes.id, perform(before, children));
  }
  return all;
}

function readVersions(history: PipelineHistory, vistrail: Element, options: WorkflowOptions): Map<string, Known> {
  const versions = new Map<string, Known>([[FIRST, { version: history.current, parts: new Map() }]]);
  for (const { attributes, children } of actionsIn(vistrail)) {
    const { id, prevId, user, date } = attributes;
    const before = versions.get(prevId);
    if (!before) {
      options.report(`Version ${id} comes from version ${prevId}, which is missing`);
      continue;
    }
    const parts = perform(before.parts, children);
    const version = history.record({
      from: { state: before.version },
      to: { state: checked(pipelineFrom(parts, options), id, options) },
      how: { vistrail: Number(id) },
      who: user || undefined,
      when: dateOf(date),
      label: describe(children),
    });
    versions.set(id, { version, parts });
  }
  return versions;
}

/** A version that breaks our rules, such as one with a loop, keeps its modules. */
function checked(pipeline: PipelineDescription, id: string, { report }: WorkflowOptions): PipelineDescription {
  try {
    // Saving needs the modules inside composites too.
    void Pipeline.open(NO_TYPES, pipeline).expanded;
    return pipeline;
  } catch (error) {
    report(`Version ${id} is shown without its connections: ${(error as Error).message}`);
    return { modules: pipeline.modules, connections: [] };
  }
}

/** VisTrails did not write the time zone, so this is the time that people saw on their clock. */
const dateOf = (text = '') => (Number.isNaN(Date.parse(text.replace(' ', 'T'))) ? null : text.replace(' ', 'T'));

/** What someone did, such as `Add HTTPFile`. */
function describe(changes: readonly Element[]): string {
  const verbs: Record<string, string> = { add: 'Add', delete: 'Remove', change: 'Change' };
  const isKind = (kinds: readonly string[]) => changes.filter(({ attributes }) => kinds.includes(attributes.what));
  const modules = isKind(MODULE_KINDS);
  const [module] = modules;
  if (module) {
    const more = modules.length > 1 ? ` and ${modules.length - 1} more` : '';
    const name = module.children[0]?.attributes.name;
    if (name) return `${verbs[module.tag]} ${name}${more}`;
    return modules.length > 1 ? `Remove ${modules.length} modules` : 'Remove a module';
  }
  const [connection] = isKind(['connection']);
  if (connection) return connection.tag === 'delete' ? 'Disconnect' : 'Connect';
  const [change] = isKind(['function']).filter(({ tag }) => tag !== 'delete');
  if (change?.children[0]) return `Set ${change.children[0].attributes.name}`;
  if (isKind(['function', 'parameter']).length) return 'Change parameters';
  if (isKind(['location']).length) return 'Move';
  return 'Change';
}

/** Runs are at the top of a log, or inside another element. */
const runsIn = (element: Element): Element[] =>
  element.tag === 'workflowExec' ? [element] : element.children.flatMap(runsIn);

function recordLog(
  history: PipelineHistory,
  versions: ReadonlyMap<string, Known>,
  log: readonly Element[],
  { report }: WorkflowOptions,
): void {
  for (const { attributes: run, children } of log.flatMap(runsIn)) {
    const known = versions.get(run.parentVersion);
    if (!known) {
      report(`A run is of version ${run.parentVersion}, which is missing`);
      continue;
    }
    const modules = children.filter(({ tag }) => tag === 'moduleExec' || tag === 'groupExec');
    const how: HowLogged = {
      log: modules.map(({ attributes: exec }) => {
        const { moduleId, moduleName: name, groupName, cached, error, tsStart, tsEnd } = exec;
        return {
          module: moduleName({ tag: '', attributes: { name: name ?? groupName }, children: [] }, moduleId),
          title: name ?? groupName,
          ...(cached === '1' && { isReused: true }),
          ...(dateOf(tsStart) && { start: dateOf(tsStart)! }),
          ...(dateOf(tsEnd) && { end: dateOf(tsEnd)! }),
          ...(error && { error }),
        };
      }),
    };
    history.record({
      from: { [PIPELINE]: known.version },
      how,
      who: run.user || undefined,
      when: dateOf(run.tsEnd) ?? dateOf(run.tsStart),
      label: 'Run',
    });
  }
}

/** Tags, notes, pictures and hidden branches. */
async function annotate(
  history: PipelineHistory,
  versions: ReadonlyMap<string, Known>,
  vistrail: Element,
  zip: ZipReader,
): Promise<void> {
  const last = [...versions.values()].at(-1)!.version;
  history.go(last);
  // Older files have tags in elements of their own.
  for (const { attributes } of childrenOf(vistrail, 'tag')) name(history, versions.get(attributes.id), attributes.name);
  for (const { attributes } of childrenOf(vistrail, 'actionAnnotation')) {
    const { actionId, key, value } = attributes;
    const known = versions.get(actionId);
    if (!known) continue;
    const { version } = known;
    if (key === '__tag__') name(history, known, value);
    if (key === '__notes__') history.annotate(version, { note: textOf(value) });
    if (key === '__prune__' && value === 'True' && version.parent) history.annotate(version, { hidden: true });
    const file = `thumbs/${value}`;
    if (key === '__thumb__' && zip.has(file)) history.annotate(version, { picture: pictureOf(await zip.read(file)) });
  }
}

function name(history: PipelineHistory, known: Known | undefined, label: string): void {
  if (known && label.trim()) history.annotate(known.version, { label, isNamed: true });
}

/** Notes are HTML of an old editor. Only their text counts. */
function textOf(html: string): string {
  if (!/<\w/.test(html)) return html;
  const text = html
    .replace(/<(style|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return unescape(text)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pictureOf(png: Uint8Array): string {
  let bytes = '';
  for (const byte of png) bytes += String.fromCharCode(byte);
  return `data:image/png;base64,${toBase64(bytes)}`;
}
