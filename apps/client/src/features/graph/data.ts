import { folderHue, hueFor, type Hue } from '../../lib/colour';
import { neighbours, type LinkGraph } from '../../lib/graph';
import { displayTitle } from '../../lib/text';
import type { Folder, Note } from '../../lib/types';

export interface GraphNode {
  id: string;
  title: string;
  hue: Hue;
  /** What the colour stands for: a folder name or a tag. */
  group: string;
  degree: number;
  /** When the note was last edited. */
  at: number;
}

export type ColourBy = 'folder' | 'tag';

export interface GraphData {
  nodes: GraphNode[];
  /** Pairs of indices into `nodes`, each link once. */
  edges: [number, number][];
  adjacency: Map<string, string[]>;
  /** Notes left out because the map shows only the most connected ones. */
  omitted: number;
}

export interface GraphOptions {
  colourBy?: ColourBy;
  includeUnlinked?: boolean;
  /** The most notes to show. */
  max?: number;
  /** A note to show with its neighbours whatever the limit. */
  keep?: string | null;
}

export const MAX_NODES = 400;

export function buildGraphData(
  notes: Note[],
  folders: Folder[],
  graph: LinkGraph,
  { colourBy = 'folder', includeUnlinked = true, max = MAX_NODES, keep = null }: GraphOptions = {},
): GraphData {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const adjacency = new Map(notes.map((note) => [note.id, neighbours(graph, note.id)]));
  const degreeOf = (note: Note) => adjacency.get(note.id)?.length ?? 0;

  let shown = notes.filter((note) => includeUnlinked || degreeOf(note) > 0);
  const omitted = Math.max(0, shown.length - max);
  if (omitted > 0) {
    const near = new Set(keep ? [keep, ...(adjacency.get(keep) ?? [])] : []);
    const rank = (note: Note) => (note.id === keep ? 2 : near.has(note.id) ? 1 : 0);
    shown = [...shown].sort((a, b) => rank(b) - rank(a) || degreeOf(b) - degreeOf(a)).slice(0, max);
  }

  const nodes = shown.map((note): GraphNode => {
    const folder = note.folderId ? byId.get(note.folderId) : undefined;
    const tag = note.tags[0];
    const [hue, group]: [Hue, string] =
      colourBy === 'folder'
        ? folder
          ? [folderHue(folder), folder.name]
          : ['grey', 'No folder']
        : tag
          ? [hueFor(tag), tag]
          : ['grey', 'No tag'];
    return { id: note.id, title: displayTitle(note), hue, group, degree: degreeOf(note), at: note.updatedAt };
  });

  const index = new Map(nodes.map((node, position) => [node.id, position]));
  const edges: [number, number][] = [];
  for (const [from, targets] of graph.outgoing) {
    const a = index.get(from);
    if (a === undefined) continue;
    for (const to of targets) {
      const b = index.get(to);
      // A pair that links both ways is drawn once.
      if (b === undefined || (graph.outgoing.get(to)?.includes(from) && b < a)) continue;
      edges.push([a, b]);
    }
  }
  return { nodes, edges, adjacency, omitted };
}

/** The note with the most links: the natural centre of a map. */
export function hubOf(nodes: GraphNode[]): string | null {
  let best: GraphNode | null = null;
  for (const node of nodes) if (!best || node.degree > best.degree) best = node;
  return best?.id ?? null;
}
