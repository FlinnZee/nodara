import { displayTitle, extractLinks } from './text';
import type { Note } from './types';

export interface LinkGraph {
  /** Note id to the ids it links to. */
  outgoing: Map<string, string[]>;
  /** Note id to the ids that link to it. */
  incoming: Map<string, string[]>;
  /** Note id to linked titles that match no note yet. */
  unresolved: Map<string, string[]>;
  edgeCount: number;
}

/** Note ids by title in lower case. When two notes share a title, links mean the older one. */
export function indexTitles(notes: Note[]): Map<string, string> {
  const byTitle = new Map<string, string>();
  for (const note of [...notes].sort((a, b) => a.createdAt - b.createdAt)) {
    const key = displayTitle(note).toLowerCase();
    if (!byTitle.has(key)) byTitle.set(key, note.id);
  }
  return byTitle;
}

/** Resolves [[Title]] references between live notes. Titles match without regard to case. */
export function buildGraph(notes: Note[]): LinkGraph {
  const byTitle = indexTitles(notes);

  const graph: LinkGraph = { outgoing: new Map(), incoming: new Map(), unresolved: new Map(), edgeCount: 0 };
  for (const note of notes) {
    const targets: string[] = [];
    const missing: string[] = [];
    for (const title of extractLinks(note.text)) {
      const target = byTitle.get(title.toLowerCase());
      if (!target) missing.push(title);
      else if (target !== note.id && !targets.includes(target)) targets.push(target);
    }
    if (targets.length) graph.outgoing.set(note.id, targets);
    if (missing.length) graph.unresolved.set(note.id, missing);
    for (const target of targets) {
      graph.incoming.set(target, [...(graph.incoming.get(target) ?? []), note.id]);
    }
    graph.edgeCount += targets.length;
  }
  return graph;
}

/** Every note directly connected to `id`, in either direction. */
export function neighbours(graph: LinkGraph, id: string): string[] {
  return [...new Set([...(graph.outgoing.get(id) ?? []), ...(graph.incoming.get(id) ?? [])])];
}

export const degree = (graph: LinkGraph, id: string): number => neighbours(graph, id).length;
