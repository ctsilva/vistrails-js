/**
 * @module TreeLayout
 * Places the nodes of a version tree in rows, as the VisTrails SDK does.
 *
 * This is the algorithm of Buchheim, Jünger and Leipert, "Improving Walker's Algorithm to Run in
 * Linear Time" (2002), with nodes of different widths. Subtrees are packed from left to right.
 * When a subtree has to move away from one further left, the smaller ones between them are spread
 * over the space. Walking down the side of a subtree stays fast, because each side is linked
 * across the gaps where it continues in another subtree.
 */

export interface LayoutNode {
  /** Position of the parent in the list, before that of the node. A root has none. */
  parent: number | null;
  /** 1 by default. */
  width?: number;
}

/** What the algorithm knows about a node. The names are those of the paper. */
interface Placement {
  parent: number | null;
  children: number[];
  width: number;
  /** Position among the siblings. */
  number: number;
  /** Center of the node before its ancestors move it. */
  prelim: number;
  /** How far the node moves everything below it. */
  mod: number;
  /** Where the side of the subtree continues below a leaf. */
  thread: number | undefined;
  /** The sibling subtree that a node on the side belongs to. It can be out of date. */
  ancestor: number;
  /** Moves to spread over the siblings on the left. */
  change: number;
  shift: number;
}

/**
 * Find the center `x` and the row `y` of each node. The tree starts at x = 0. Histories that were put together can have
 * several roots, which are then next to each other.
 * @param gap - Least space between two nodes of a row.
 */
export function treeLayout(nodes: readonly LayoutNode[], gap = 0): { x: number; y: number }[] {
  if (nodes.filter(({ parent }) => parent === null).length < 2) return new TreeLayout(nodes, gap).place();
  // A root above the others, which nobody sees
  const joined = nodes.map(({ parent, width }) => ({ parent: parent === null ? 0 : parent + 1, width }));
  const [, ...points] = new TreeLayout([{ parent: null, width: 0 }, ...joined], gap).place();
  return points.map(({ x, y }) => ({ x, y: y - 1 }));
}

class TreeLayout {
  private readonly nodes: Placement[];
  private readonly gap: number;

  constructor(nodes: readonly LayoutNode[], gap: number) {
    this.gap = gap;
    this.nodes = nodes.map(({ parent, width = 1 }, i) => ({
      parent,
      children: [],
      width,
      number: 0,
      prelim: 0,
      mod: 0,
      thread: undefined,
      ancestor: i,
      change: 0,
      shift: 0,
    }));
    this.nodes.forEach((node, i) => {
      const { parent } = node;
      if (parent === null) {
        if (i) throw Error('Multiple roots');
        return;
      }
      if (!Number.isInteger(parent) || parent < 0 || parent >= i) throw Error('Invalid parent');
      node.number = this.nodes[parent].children.push(i) - 1;
    });
  }

  place(): { x: number; y: number }[] {
    // Children come after their parents, so going backwards finishes each subtree first. This
    // replaces the recursion of the paper, which a long history could make too deep.
    for (let i = this.nodes.length - 1; i >= 0; i--) this.placeChildren(this.nodes[i]);

    const moves: number[] = [];
    const points: { x: number; y: number }[] = [];
    this.nodes.forEach(({ parent, prelim, mod }, i) => {
      const move = parent === null ? 0 : moves[parent];
      moves[i] = move + mod;
      points[i] = { x: prelim + move, y: parent === null ? 0 : points[parent].y + 1 };
    });
    const left = points.reduce((least, { x }, i) => Math.min(least, x - this.nodes[i].width / 2), Infinity);
    for (const point of points) point.x -= left;
    return points;
  }

  /** Put the subtrees of the children side by side, and center the node over them. */
  private placeChildren(node: Placement): void {
    const { children } = node;
    if (!children.length) return;
    let defaultAncestor = children[0];
    children.forEach((child, i) => {
      if (!i) return;
      const placed = this.nodes[child];
      // Until now, `prelim` was the middle of the node's own children.
      const middle = placed.prelim;
      placed.prelim = this.nodes[children[i - 1]].prelim + this.distance(children[i - 1], child);
      placed.mod = placed.prelim - middle;
      defaultAncestor = this.apportion(child, children, defaultAncestor);
    });
    this.executeShifts(children);
    node.prelim = (this.nodes[children[0]].prelim + this.nodes[children.at(-1)!].prelim) / 2;
  }

  /** Move a subtree to the right until it is clear of all subtrees before it. This walks down
   * the two sides that face each other, and the two outer sides to link them. */
  private apportion(child: number, siblings: readonly number[], defaultAncestor: number): number {
    const { nodes } = this;
    let innerRight = child;
    let outerRight = child;
    let innerLeft = siblings[nodes[child].number - 1];
    let outerLeft = siblings[0];
    let innerRightMod = nodes[innerRight].mod;
    let outerRightMod = nodes[outerRight].mod;
    let innerLeftMod = nodes[innerLeft].mod;
    let outerLeftMod = nodes[outerLeft].mod;
    let nextLeft = this.rightmostBelow(innerLeft);
    let nextRight = this.leftmostBelow(innerRight);
    while (nextLeft !== undefined && nextRight !== undefined) {
      innerLeft = nextLeft;
      innerRight = nextRight;
      // The outer sides are at least as deep as the inner ones.
      outerLeft = this.leftmostBelow(outerLeft)!;
      outerRight = this.rightmostBelow(outerRight)!;
      nodes[outerRight].ancestor = child;
      const left = nodes[innerLeft].prelim + innerLeftMod;
      const right = nodes[innerRight].prelim + innerRightMod;
      const shift = left - right + this.distance(innerLeft, innerRight);
      if (shift > 0) {
        const { ancestor } = nodes[innerLeft];
        const isSibling = nodes[ancestor].parent === nodes[child].parent;
        this.moveSubtree(isSibling ? ancestor : defaultAncestor, child, shift);
        innerRightMod += shift;
        outerRightMod += shift;
      }
      innerLeftMod += nodes[innerLeft].mod;
      innerRightMod += nodes[innerRight].mod;
      outerLeftMod += nodes[outerLeft].mod;
      outerRightMod += nodes[outerRight].mod;
      nextLeft = this.rightmostBelow(innerLeft);
      nextRight = this.leftmostBelow(innerRight);
    }
    if (nextLeft !== undefined && this.rightmostBelow(outerRight) === undefined) {
      nodes[outerRight].thread = nextLeft;
      nodes[outerRight].mod += innerLeftMod - outerRightMod;
    }
    if (nextRight !== undefined && this.leftmostBelow(outerLeft) === undefined) {
      nodes[outerLeft].thread = nextRight;
      nodes[outerLeft].mod += innerRightMod - outerLeftMod;
      return child;
    }
    return defaultAncestor;
  }

  /** Move a subtree, and remember to spread those between it and the one it ran into. */
  private moveSubtree(from: number, to: number, shift: number): void {
    const left = this.nodes[from];
    const right = this.nodes[to];
    const share = shift / (right.number - left.number);
    right.change -= share;
    right.shift += shift;
    left.change += share;
    right.prelim += shift;
    right.mod += shift;
  }

  private executeShifts(siblings: readonly number[]): void {
    let shift = 0;
    let change = 0;
    for (let i = siblings.length - 1; i >= 0; i--) {
      const node = this.nodes[siblings[i]];
      node.prelim += shift;
      node.mod += shift;
      change += node.change;
      shift += node.shift + change;
    }
  }

  private leftmostBelow(i: number): number | undefined {
    return this.nodes[i].children[0] ?? this.nodes[i].thread;
  }

  private rightmostBelow(i: number): number | undefined {
    return this.nodes[i].children.at(-1) ?? this.nodes[i].thread;
  }

  /** Between the centers of two neighbors in a row. */
  private distance(left: number, right: number): number {
    return (this.nodes[left].width + this.nodes[right].width) / 2 + this.gap;
  }
}
