/**
 * @module TreeLayout
 * Places the revisions of a version tree on a grid.
 *
 * Each subtree is packed on its own first, and then its parent places it beside its
 * siblings. Two subtrees may interlock, so the space between them is found row by row
 * from their outlines.
 */

/**
 * The outermost columns of a subtree in each row. Rows are stored deepest first, so
 * adding a parent on top only appends.
 */
interface Outline {
  left: number[];
  right: number[];
  /** Column of the subtree's root. */
  root: number;
}

/** Positions in grid units for ordered, parent-before-child revisions. The leftmost
 * column and the first row are 0. */
export function treeLayout(revisions: readonly { parent: number | null }[]): { x: number; y: number }[] {
  const children = childrenOf(revisions);
  const positions = revisions.map(() => ({ x: 0, y: 0 }));

  // Bottom up. Until the next pass, x is relative to the parent.
  const outlines: Outline[] = [];
  for (let i = revisions.length - 1; i >= 0; i--) {
    const siblings = children[i];
    if (!siblings.length) {
      outlines[i] = { left: [0], right: [0], root: 0 };
      continue;
    }
    const merged = outlines[siblings[0]];
    for (const child of siblings.slice(1)) positions[child].x = placeBeside(merged, outlines[child]);
    // Center the parent over its first and last child.
    const middle = positions[siblings.at(-1)!].x / 2;
    for (const child of siblings) positions[child].x -= middle;
    merged.root += middle;
    merged.left.push(merged.root);
    merged.right.push(merged.root);
    outlines[i] = merged;
  }

  // Top down, make the columns absolute.
  revisions.forEach(({ parent }, i) => {
    if (parent === null) return;
    positions[i].x += positions[parent].x;
    positions[i].y = positions[parent].y + 1;
  });
  const left = Math.min(0, ...positions.map((position) => position.x));
  for (const position of positions) position.x -= left;
  return positions;
}

function childrenOf(revisions: readonly { parent: number | null }[]): number[][] {
  const children = revisions.map((): number[] => []);
  revisions.forEach(({ parent }, i) => {
    if (parent === null) {
      if (i) throw Error('Multiple roots');
      return;
    }
    if (!Number.isInteger(parent) || parent < 0 || parent >= i) throw Error('Invalid parent');
    children[parent].push(i);
  });
  return children;
}

/** Add a subtree to the right of those already merged, one column away in the tightest
 * row. Returns its root's column relative to the root of the first one. */
function placeBeside(merged: Outline, next: Outline): number {
  const mergedRows = merged.left.length;
  const nextRows = next.left.length;
  let shift = 0;
  for (let row = 1; row <= Math.min(mergedRows, nextRows); row++) {
    const right = merged.right[mergedRows - row] - merged.root;
    const left = next.left[nextRows - row] - next.root;
    shift = Math.max(shift, right - left + 1);
  }
  const offset = shift + merged.root - next.root;
  if (nextRows > mergedRows) {
    // The new subtree is deeper, so it forms both sides of the extra rows.
    const extra = next.left.slice(0, nextRows - mergedRows).map((x) => x + offset);
    merged.left = extra.concat(merged.left);
    merged.right = next.right.map((x) => x + offset);
  } else for (let row = 1; row <= nextRows; row++) merged.right[mergedRows - row] = next.right[nextRows - row] + offset;
  return shift;
}
