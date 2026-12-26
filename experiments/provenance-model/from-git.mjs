/**
 * Read the history of all files with an ending, such as `.ipynb`, from a Git repository.
 *
 * Each change of a file is a step of its own. With one step for a commit, nobody could tell which file
 * before it led to which one after it.
 */
import { execFileSync } from 'node:child_process';

/** @returns {{ files: Map<string, Map<string, string>> }} for each commit, a reference for each file */
export function readGit(provenance, repository, ending, whoOf = (name) => name) {
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', maxBuffer: 2 ** 30 });
  const list = (text) => text.split('\0').filter(Boolean);
  const log = git(
    ...['log', '--reverse', '--topo-order', '--full-history', '--simplify-merges', '--parents'],
    ...['--format=%H%x1f%P%x1f%an%x1f%aI%x1f%s', '--', '*' + ending],
  );
  /** For each commit, its files with their Git name and the step that made them. */
  const commits = new Map();
  for (const line of log.split('\n').filter(Boolean)) {
    const [commit, parentText, author, when, subject] = line.split('\x1f');
    const parents = parentText.split(' ').filter(Boolean);
    const before = parents.map((parent) => commits.get(parent));
    const files = new Map();
    const record = (change, from, to) => {
      const step = provenance.record({ from, to, how: { git: change, commit }, who: whoOf(author), when });
      provenance.labels[step] = subject;
      return step;
    };

    const renamed = new Map();
    for (const parent of parents) {
      const fields = list(git('diff-tree', '-r', '-M', '-z', '--diff-filter=R', '--name-status', parent, commit));
      for (let i = 0; i < fields.length; i += 3) renamed.set(fields[i + 2], fields[i + 1]);
    }
    for (const entry of list(git('ls-tree', '-r', '-z', commit))) {
      const [info, path] = entry.split('\t');
      if (!path.endsWith(ending)) continue;
      const blob = info.split(' ')[2];
      const same = before.find((parent) => parent.get(path)?.blob === blob);
      if (same) {
        files.set(path, same.get(path));
        continue;
      }
      const from = {};
      let change = 'added';
      for (const parent of before) {
        const old = parent.has(path) ? path : renamed.get(path);
        const reference = parent.get(old)?.reference;
        if (!reference || Object.values(from).flat().includes(reference)) continue;
        const isFirst = !Object.keys(from).length;
        // Both sides of a merge can have the same path
        from[old] = old in from ? [from[old], reference].flat() : reference;
        change = !isFirst ? 'merged' : old === path ? 'changed' : 'renamed';
      }
      const to = { [path]: provenance.keep(git('cat-file', 'blob', blob)) };
      files.set(path, { blob, reference: `${record(change, from, to)}#${path}` });
    }
    const gone = new Map(before.flatMap((parent) => [...parent]));
    for (const [path, { reference }] of gone)
      if (!files.has(path) && ![...renamed.values()].includes(path)) record('deleted', { [path]: reference }, {});
    commits.set(commit, files);
  }
  const files = new Map(
    [...commits].map(([commit, entries]) => [commit, new Map([...entries].map(([p, e]) => [p, e.reference]))]),
  );
  for (const [path, reference] of [...files.values()].at(-1) ?? []) provenance.bookmarks[reference] = path;
  return { files };
}
