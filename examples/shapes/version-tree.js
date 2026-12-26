/** The versions of a history as a tree. A click opens one. */
export function versionTree(history) {
  const element = document.createElement('div');
  element.className = 'versions';
  const draw = () => {
    const children = Map.groupBy(history.versions, ({ parent }) => parent);
    // A line of versions stays in its column. Only branches are indented.
    const rows = [];
    const visit = (version, level) => {
      if (version.annotations.hidden) return;
      rows.push([version, level]);
      const [first, ...others] = children.get(version) ?? [];
      for (const other of others) visit(other, level + 1);
      if (first) visit(first, level);
    };
    for (const version of children.get(undefined)) visit(version, 0);
    element.replaceChildren(
      ...rows.map(([version, level]) => {
        const { label, note, who, when, how } = version;
        const button = document.createElement('button');
        button.textContent = who === history.who ? label : `${label} · ${who}`;
        button.title = [who, when.toLocaleString(), how && JSON.stringify(how), note].filter(Boolean).join('\n');
        button.style.marginLeft = `${level * 20}px`;
        button.ariaCurrent = String(version === history.current);
        button.onclick = () => history.go(version);
        return button;
      }),
    );
  };
  history.subscribe(draw);
  draw();
  return element;
}
