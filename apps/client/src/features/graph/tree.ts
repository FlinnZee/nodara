import { HUES, type Hue } from '../../lib/colour';
import type { GraphNode } from './data';

export interface Branch {
  node: GraphNode;
  depth: number;
  children: Branch[];
  /** Room the branch needs: the number of outermost notes on it. */
  leaves: number;
  /** Notes on this branch that are folded away. */
  folded: number;
}

export interface PlacedNode {
  id: string;
  title: string;
  hue: Hue;
  depth: number;
  x: number;
  y: number;
  /** Width of the label in the mind map; 0 in the radial view. */
  width: number;
  side: 1 | -1;
  /** The curve from the parent, absent on the centre note. */
  path: string | null;
  children: number;
  folded: number;
}

export const RING = 150;
export const ROOT_HALF = 88;
const MAX_SHOWN = 160;
const SLOT = 46;
const COLUMN = 230;
const LABEL_LENGTH = 26;

export const shorten = (title: string, length: number): string =>
  title.length > length ? `${title.slice(0, length - 1).trimEnd()}…` : title;
const labelWidth = (title: string) => Math.min(204, Math.max(64, shorten(title, LABEL_LENGTH).length * 7.2 + 26));

/** Breadth-first from the centre note, so every note sits at its shortest distance. */
export function growTree(
  focusId: string,
  byId: Map<string, GraphNode>,
  adjacency: Map<string, string[]>,
  maxDepth: number,
  foldedIds: ReadonlySet<string> = new Set(),
): { root: Branch; beyond: number } | null {
  const rootNode = byId.get(focusId);
  if (!rootNode) return null;
  const root: Branch = { node: rootNode, depth: 0, children: [], leaves: 1, folded: 0 };
  const seen = new Set([focusId]);
  const queue = [root];
  let beyond = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const branch = queue[head];
    const next = (adjacency.get(branch.node.id) ?? [])
      .map((id) => byId.get(id))
      .filter((node): node is GraphNode => node !== undefined && !seen.has(node.id))
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title));
    for (const node of next) {
      seen.add(node.id);
      if (branch.depth >= maxDepth || queue.length >= MAX_SHOWN) {
        beyond += 1;
        continue;
      }
      const child: Branch = { node, depth: branch.depth + 1, children: [], leaves: 1, folded: 0 };
      branch.children.push(child);
      queue.push(child);
    }
  }
  const size = (branch: Branch): number => branch.children.reduce((sum, child) => sum + 1 + size(child), 0);
  const settle = (branch: Branch): number => {
    if (branch.depth > 0 && branch.children.length && foldedIds.has(branch.node.id)) {
      branch.folded = size(branch);
      branch.children = [];
    }
    branch.leaves = branch.children.length ? branch.children.reduce((sum, child) => sum + settle(child), 0) : 1;
    return branch.leaves;
  };
  settle(root);
  return { root, beyond };
}

export function placeRadial(root: Branch): PlacedNode[] {
  const placed: PlacedNode[] = [];
  const polar = (angle: number, radius: number): [number, number] => [Math.sin(angle) * radius, -Math.cos(angle) * radius];
  const visit = (branch: Branch, from: number, to: number, parentAngle: number, hue: Hue) => {
    const angle = (from + to) / 2;
    const radius = branch.depth * RING;
    const [x, y] = polar(angle, radius);
    let path: string | null = null;
    if (branch.depth === 1) path = `M0 0C${x / 3} ${y / 3},${(x * 2) / 3} ${(y * 2) / 3},${x} ${y}`;
    else if (branch.depth > 1) {
      const [px, py] = polar(parentAngle, radius - RING);
      // One bend: straight out from the parent, then over to the note.
      const [bx, by] = polar(parentAngle, radius - RING * 0.6);
      const towards = (from: number, bend: number) => from + ((bend - from) * 2) / 3;
      path = `M${px} ${py}C${towards(px, bx)} ${towards(py, by)},${towards(x, bx)} ${towards(y, by)},${x} ${y}`;
    }
    placed.push({
      id: branch.node.id,
      title: branch.node.title,
      hue,
      depth: branch.depth,
      x,
      y,
      width: 0,
      side: x < -1 ? -1 : 1,
      path,
      children: branch.children.length,
      folded: branch.folded,
    });
    let cursor = from;
    branch.children.forEach((child, index) => {
      const span = ((to - from) * child.leaves) / branch.leaves;
      visit(child, cursor, cursor + span, angle, branch.depth === 0 ? HUES[index % HUES.length] : hue);
      cursor += span;
    });
  };
  visit(root, 0, Math.PI * 2, 0, 'grey');
  return placed;
}

export function placeMindMap(root: Branch): PlacedNode[] {
  const placed: PlacedNode[] = [
    {
      id: root.node.id,
      title: root.node.title,
      hue: 'grey',
      depth: 0,
      x: 0,
      y: 0,
      width: ROOT_HALF * 2,
      side: 1,
      path: null,
      children: root.children.length,
      folded: 0,
    },
  ];
  // Whole branches go to whichever side is lighter, so the map stays balanced.
  const sides: { side: 1 | -1; branches: { branch: Branch; hue: Hue }[]; leaves: number }[] = [
    { side: 1, branches: [], leaves: 0 },
    { side: -1, branches: [], leaves: 0 },
  ];
  root.children.forEach((branch, index) => {
    const target = sides[0].leaves <= sides[1].leaves ? sides[0] : sides[1];
    target.branches.push({ branch, hue: HUES[index % HUES.length] });
    target.leaves += branch.leaves;
  });

  const visit = (branch: Branch, top: number, side: 1 | -1, hue: Hue, fromX: number, fromY: number) => {
    const width = labelWidth(branch.node.title);
    const x = side * (ROOT_HALF + 58 + (branch.depth - 1) * COLUMN);
    const y = top + (branch.leaves * SLOT) / 2;
    const middle = (fromX + x) / 2;
    placed.push({
      id: branch.node.id,
      title: branch.node.title,
      hue,
      depth: branch.depth,
      x,
      y,
      width,
      side,
      path: `M${fromX} ${fromY}C${middle} ${fromY},${middle} ${y},${x} ${y}`,
      children: branch.children.length,
      folded: branch.folded,
    });
    let cursor = top;
    for (const child of branch.children) {
      visit(child, cursor, side, hue, x + side * width, y);
      cursor += child.leaves * SLOT;
    }
  };
  for (const { side, branches, leaves } of sides) {
    let cursor = (-leaves * SLOT) / 2;
    for (const { branch, hue } of branches) {
      visit(branch, cursor, side, hue, side * ROOT_HALF, 0);
      cursor += branch.leaves * SLOT;
    }
  }
  return placed;
}
