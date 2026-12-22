import { SECTIONS, type BookItem, type Branch, type Section, type Tree } from './model';

/** One line of the binder. */
export interface Line {
  id: string;
  section: Section;
  parentId: string | null;
  /** Place among its siblings. */
  index: number;
  depth: number;
  children: Branch[];
}

export interface Place {
  section: Section;
  parentId: string | null;
  index: number;
}

/** A section's items from top to bottom, each under what holds it. */
export function linesOf(section: Section, branches: Branch[], parentId: string | null = null, depth = 0): Line[] {
  return branches.flatMap((branch, index) => [
    { id: branch.id, section, parentId, index, depth, children: branch.children },
    ...linesOf(section, branch.children, branch.id, depth + 1),
  ]);
}

export const allLines = (tree: Tree): Line[] => SECTIONS.flatMap((section) => linesOf(section, tree[section]));

export const lineOf = (tree: Tree, id: string): Line | undefined => allLines(tree).find((line) => line.id === id);

/** An item and everything below it. */
export const within = (branch: Branch): string[] => [branch.id, ...branch.children.flatMap(within)];

/** The items that hold this one, from the outermost in. */
export function holders(tree: Tree, id: string): string[] {
  const parents = new Map(allLines(tree).map((line) => [line.id, line.parentId]));
  const chain: string[] = [];
  for (let at = parents.get(id); at; at = parents.get(at)) chain.unshift(at);
  return chain;
}

const mapSections = (tree: Tree, change: (branches: Branch[]) => Branch[]): Tree =>
  Object.fromEntries(SECTIONS.map((section) => [section, change(tree[section])])) as Tree;

function without(branches: Branch[], id: string): Branch[] {
  return branches
    .filter((branch) => branch.id !== id)
    .map((branch) => ({ ...branch, children: without(branch.children, id) }));
}

export function removeBranch(tree: Tree, id: string): { tree: Tree; branch: Branch | null } {
  const line = lineOf(tree, id);
  if (!line) return { tree, branch: null };
  return { tree: mapSections(tree, (branches) => without(branches, id)), branch: { id, children: line.children } };
}

const put = (branches: Branch[], branch: Branch, index: number): Branch[] => [
  ...branches.slice(0, index),
  branch,
  ...branches.slice(index),
];

export function insertBranch(tree: Tree, branch: Branch, { section, parentId, index }: Place): Tree {
  if (parentId === null) return { ...tree, [section]: put(tree[section], branch, index) };
  const inside = (branches: Branch[]): Branch[] =>
    branches.map((item) =>
      item.id === parentId ? { ...item, children: put(item.children, branch, index) } : { ...item, children: inside(item.children) },
    );
  return { ...tree, [section]: inside(tree[section]) };
}

/** Moves an item with everything below it. A place inside itself changes nothing. */
export function moveBranch(tree: Tree, id: string, place: Place): Tree {
  const from = lineOf(tree, id);
  if (!from) return tree;
  const branch = { id, children: from.children };
  if (place.parentId !== null && within(branch).includes(place.parentId)) return tree;
  // Taking it out moves its later siblings up by one.
  const shifted = from.section === place.section && from.parentId === place.parentId && from.index < place.index;
  const index = place.index - (shifted ? 1 : 0);
  return insertBranch(removeBranch(tree, id).tree, branch, { ...place, index });
}

export type Step = 'up' | 'down' | 'in' | 'out';

/** Where one step takes an item, or null when it cannot go that way. */
export function stepFrom(tree: Tree, id: string, step: Step): Place | null {
  const line = lineOf(tree, id);
  if (!line) return null;
  const { section, parentId, index } = line;
  const siblings = parentId === null ? tree[section] : lineOf(tree, parentId)!.children;
  if (step === 'up') return index > 0 ? { section, parentId, index: index - 1 } : null;
  if (step === 'down') return index < siblings.length - 1 ? { section, parentId, index: index + 2 } : null;
  if (step === 'in') {
    const above = siblings[index - 1];
    return above ? { section, parentId: above.id, index: above.children.length } : null;
  }
  const parent = parentId === null ? undefined : lineOf(tree, parentId);
  return parent ? { section, parentId: parent.parentId, index: parent.index + 1 } : null;
}

/** Where an item goes that has no place of its own. */
export function homeOf(item: Pick<BookItem, 'book'>): Section {
  if (item.book.kind === 'note') return 'research';
  if (item.book.kind !== 'page') return 'manuscript';
  return ['appendix', 'bibliography', 'acknowledgements', 'about'].includes(item.book.role ?? '') ? 'back' : 'front';
}

/**
 * Brings the tree and the documents back in step, after a save that was cut short: every document
 * is in the tree exactly once, and the tree holds nothing that is not there.
 */
export function reconcile(tree: Tree, items: BookItem[]): Tree {
  const live = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  const clean = (branches: Branch[]): Branch[] =>
    branches.flatMap((branch) => {
      if (!live.has(branch.id) || seen.has(branch.id)) return clean(branch.children);
      seen.add(branch.id);
      return [{ id: branch.id, children: clean(branch.children) }];
    });
  let next = mapSections(tree, clean);
  for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
    if (seen.has(item.id)) continue;
    const section = homeOf(item);
    next = { ...next, [section]: [...next[section], { id: item.id, children: [] }] };
  }
  return next;
}
