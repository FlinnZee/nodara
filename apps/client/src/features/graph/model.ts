import { hueFor, type Hue } from '../../lib/colour';
import { neighbours, type LinkGraph } from '../../lib/graph';
import { displayTitle } from '../../lib/text';
import type { Folder, Note } from '../../lib/types';

export interface GraphNode {
  id: string;
  title: string;
  hue: Hue;
  /** What the hue stands for: a folder name or a tag. */
  group: string;
  degree: number;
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

export const MAX_NODES = 400;

export function buildGraphData(
  notes: Note[],
  folders: Folder[],
  graph: LinkGraph,
  colourBy: ColourBy,
  includeUnlinked: boolean,
): GraphData {
  const folderName = new Map(folders.map((folder) => [folder.id, folder.name]));
  const adjacency = new Map(notes.map((note) => [note.id, neighbours(graph, note.id)]));

  let shown = notes.filter((note) => includeUnlinked || (adjacency.get(note.id)?.length ?? 0) > 0);
  const omitted = Math.max(0, shown.length - MAX_NODES);
  if (omitted > 0) {
    shown = [...shown]
      .sort((a, b) => (adjacency.get(b.id)?.length ?? 0) - (adjacency.get(a.id)?.length ?? 0))
      .slice(0, MAX_NODES);
  }

  const nodes = shown.map((note): GraphNode => {
    const key = colourBy === 'folder' ? note.folderId : (note.tags[0] ?? null);
    const group = colourBy === 'folder' ? (key ? (folderName.get(key) ?? 'Folder') : 'No folder') : (key ?? 'No tag');
    return {
      id: note.id,
      title: displayTitle(note),
      hue: key ? hueFor(key) : 'slate',
      group,
      degree: adjacency.get(note.id)?.length ?? 0,
    };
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
