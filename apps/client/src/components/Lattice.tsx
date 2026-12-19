import { useMemo, useState, type KeyboardEvent } from 'react';
import { degree, neighbours, type LinkGraph } from '../lib/graph';
import { displayTitle, plural } from '../lib/text';
import type { Note } from '../lib/types';

const WIDTH = 320;
const HEIGHT = 272;
const CX = WIDTH / 2;
const CY = HEIGHT / 2;
const INNER_RADIUS = 62;
const OUTER_RADIUS = 112;
const MAX_INNER = 6;
const MAX_OUTER_PER_BRANCH = 2;

type Ring = 'hub' | 'inner' | 'outer';

interface Placed {
  note: Note;
  ring: Ring;
  x: number;
  y: number;
  r: number;
}

interface Layout {
  nodes: Placed[];
  edges: [Placed, Placed][];
  hidden: number;
}

/** Picks the most connected note, breaking ties by the latest edit. */
function pickHub(notes: Note[], graph: LinkGraph): Note | null {
  let best: Note | null = null;
  for (const note of notes) {
    if (!best || degree(graph, note.id) > degree(graph, best.id)) best = note;
  }
  return best;
}

/** Lays notes out on the rings of the Nodara mark: a hub, its links, and theirs. */
function layout(notes: Note[], graph: LinkGraph, hub: Note): Layout {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const lookup = (ids: string[]) => ids.map((id) => byId.get(id)).filter((note): note is Note => Boolean(note));
  const ranked = (items: Note[]) => items.sort((a, b) => degree(graph, b.id) - degree(graph, a.id));

  const hubNode: Placed = { note: hub, ring: 'hub', x: CX, y: CY, r: 11 };
  const linked = ranked(lookup(neighbours(graph, hub.id)));
  const innerNotes = linked.slice(0, MAX_INNER);
  let hidden = linked.length - innerNotes.length;

  const placed = new Set([hub.id, ...innerNotes.map((note) => note.id)]);
  const sector = (2 * Math.PI) / Math.max(innerNotes.length, 1);
  const nodes: Placed[] = [hubNode];
  const edges: [Placed, Placed][] = [];
  const inner: Placed[] = innerNotes.map((note, index) => {
    const angle = -Math.PI / 2 + index * sector;
    return {
      note,
      ring: 'inner',
      x: CX + INNER_RADIUS * Math.cos(angle),
      y: CY + INNER_RADIUS * Math.sin(angle),
      r: 6.5,
    };
  });

  inner.forEach((node, index) => {
    edges.push([hubNode, node]);
    for (const other of inner.slice(index + 1)) {
      if (neighbours(graph, node.note.id).includes(other.note.id)) edges.push([node, other]);
    }
    const branch = ranked(lookup(neighbours(graph, node.note.id)).filter((note) => !placed.has(note.id)));
    const shown = branch.slice(0, MAX_OUTER_PER_BRANCH);
    hidden += branch.length - shown.length;
    const angle = -Math.PI / 2 + index * sector;
    shown.forEach((note, slot) => {
      placed.add(note.id);
      const offset = shown.length === 1 ? 0 : (slot === 0 ? -1 : 1) * Math.min(sector * 0.28, 0.42);
      const outer: Placed = {
        note,
        ring: 'outer',
        x: CX + OUTER_RADIUS * Math.cos(angle + offset),
        y: CY + OUTER_RADIUS * Math.sin(angle + offset),
        r: 8.5,
      };
      nodes.push(outer);
      edges.push([node, outer]);
    });
  });

  // With no outer ring to leave room for, the inner ring opens out to fill the figure.
  if (nodes.length === 1) {
    const spread = OUTER_RADIUS / INNER_RADIUS;
    for (const node of inner) {
      node.x = CX + (node.x - CX) * spread;
      node.y = CY + (node.y - CY) * spread;
      node.r = 8.5;
    }
    hubNode.r = 13;
  }

  // Outer nodes are drawn first so the inner ring sits on top of its spurs.
  return { nodes: [...nodes.slice(1), ...inner, hubNode], edges, hidden };
}

interface LatticeProps {
  notes: Note[];
  graph: LinkGraph;
  /** The note at the centre. Defaults to the most connected one. */
  focusId?: string;
  onOpen(id: string): void;
  /** Lists the drawn notes under the figure. */
  showList?: boolean;
}

export function Lattice({ notes, graph, focusId, onOpen, showList = false }: LatticeProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const hub = useMemo(
    () => (focusId ? (notes.find((note) => note.id === focusId) ?? null) : pickHub(notes, graph)),
    [notes, graph, focusId],
  );
  const drawn = useMemo(() => (hub ? layout(notes, graph, hub) : null), [notes, graph, hub]);

  if (!hub || !drawn) {
    return (
      <svg className="lattice-figure" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="No notes to connect yet">
        <circle cx={CX} cy={CY} r="11" fill="var(--mark-edge)" />
      </svg>
    );
  }

  const openOnKey = (event: KeyboardEvent, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(id);
    }
  };
  const listed = [...drawn.nodes].reverse();

  return (
    <>
      <svg
        className="lattice-figure"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="group"
        aria-label={`Notes linked to ${displayTitle(hub)}`}
      >
        {drawn.edges.map(([from, to]) => (
          <line
            key={`${from.note.id}-${to.note.id}`}
            className="lattice-edge"
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
          />
        ))}
        {drawn.nodes.map((node) => (
          <g
            key={node.note.id}
            className={`lattice-node is-${node.ring}${activeId === node.note.id ? ' is-active' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={displayTitle(node.note)}
            onClick={() => onOpen(node.note.id)}
            onKeyDown={(event) => openOnKey(event, node.note.id)}
            onMouseEnter={() => setActiveId(node.note.id)}
            onMouseLeave={() => setActiveId(null)}
          >
            <title>{displayTitle(node.note)}</title>
            <circle cx={node.x} cy={node.y} r={node.r} />
          </g>
        ))}
      </svg>
      {showList && (
        <ul className="lattice-list">
          {listed.slice(0, 5).map((node) => (
            <li key={node.note.id}>
              <button
                type="button"
                className={activeId === node.note.id ? 'is-active' : undefined}
                onClick={() => onOpen(node.note.id)}
                onMouseEnter={() => setActiveId(node.note.id)}
                onMouseLeave={() => setActiveId(null)}
              >
                <span className={`dot is-${node.ring}`} />
                <span className="name">{displayTitle(node.note)}</span>
                <span className="links num">{plural(degree(graph, node.note.id), 'link')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {showList && listed.length + drawn.hidden > 5 && (
        <p className="lattice-caption num">{plural(listed.length + drawn.hidden - 5, 'more linked note')} in this cluster.</p>
      )}
    </>
  );
}
