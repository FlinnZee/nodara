import { describe, expect, it } from 'vitest';
import { HUES, hueFor } from '../../lib/colour';
import { buildGraph } from '../../lib/graph';
import { fromMarkdown } from '../../lib/markdown';
import { plainText } from '../../lib/text';
import type { Folder, Note } from '../../lib/types';
import { buildGraphData, hubOf, type GraphNode } from './data';
import { clusterLayout, timelineLayout } from './layouts';
import { growTree, placeMindMap, placeRadial } from './tree';

const DAY = 86_400_000;

function note(id: string, title: string, markdown: string, extra: Partial<Note> = {}): Note {
  const doc = fromMarkdown(markdown);
  return {
    id,
    title,
    doc,
    text: plainText(doc),
    tags: [],
    folderId: null,
    favorite: false,
    inbox: false,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    deletedAt: null,
    ...extra,
  };
}

const folders: Folder[] = [
  { id: 'f1', name: 'Research', parentId: null, createdAt: 0 },
  { id: 'f2', name: 'Trips', parentId: null, createdAt: 0, colour: 'teal' },
];
const notes = [
  note('a', 'Hub', 'Links to [[One]] and [[Two]].', { folderId: 'f1' }),
  note('b', 'One', 'Back to [[Hub]].', { tags: ['draft'] }),
  note('c', 'Two', 'No links out.', { folderId: 'f2' }),
  note('d', 'Loose', 'Not linked.'),
];
const graph = buildGraph(notes);
const dataFor = (by: 'folder' | 'tag', unlinked = true) => buildGraphData(notes, folders, graph, { colourBy: by, includeUnlinked: unlinked });

describe('graph data', () => {
  it('draws a two-way link once', () => {
    const { nodes, edges } = dataFor('folder');
    expect(edges.map(([a, b]) => [nodes[a].id, nodes[b].id].sort().join('-')).sort()).toEqual(['a-b', 'a-c']);
  });

  it('leaves unlinked notes out when asked', () => {
    expect(dataFor('folder', false).nodes.map((node) => node.id)).toEqual(['a', 'b', 'c']);
    expect(dataFor('folder').nodes).toHaveLength(4);
  });

  it('groups by folder, with its chosen colour, or by first tag', () => {
    const byFolder = dataFor('folder').nodes;
    expect(byFolder[0]).toMatchObject({ group: 'Research', hue: hueFor('f1'), degree: 2 });
    expect(byFolder[2]).toMatchObject({ group: 'Trips', hue: 'teal' });
    expect(byFolder[3]).toMatchObject({ group: 'No folder', hue: 'grey', degree: 0 });
    const byTag = dataFor('tag').nodes;
    expect(byTag[1]).toMatchObject({ group: 'draft', hue: hueFor('draft') });
    expect(byTag[0].group).toBe('No tag');
  });

  it('keeps the note asked for, and its neighbours, within the limit', () => {
    const shown = (keep: string | null) => {
      const data = buildGraphData(notes, folders, graph, { max: 2, keep });
      return [data.nodes.map((node) => node.id).sort().join(), data.omitted];
    };
    expect(shown(null)).toEqual(['a,b', 2]);
    expect(shown('c')).toEqual(['a,c', 2]);
    expect(shown('d')).toEqual(['a,d', 2]);
  });

  it('finds the most linked note', () => {
    expect(hubOf(dataFor('folder').nodes)).toBe('a');
    expect(hubOf([])).toBeNull();
  });
});

/** Notes in groups of uneven size, a few on each day. */
const many: GraphNode[] = Array.from({ length: 120 }, (_, index) => ({
  id: `n${index}`,
  title: `Note number ${index}`,
  hue: HUES[index % HUES.length],
  group: `Group ${Math.floor(Math.sqrt(index))}`,
  degree: index % 5,
  at: Date.UTC(2026, 5, 1, 12) + Math.floor(index / 6) * DAY,
}));

describe('clusters', () => {
  const layout = clusterLayout(many);

  it('keeps every circle clear of the others', () => {
    layout.discs.forEach((a, index) => {
      for (const b of layout.discs.slice(index + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    });
  });

  it('stays quick and clear with hundreds of groups', () => {
    const lone = many.concat(many, many).map((node, index) => ({ ...node, id: `g${index}`, group: `Tag ${index}` }));
    const started = performance.now();
    const { discs } = clusterLayout(lone);
    expect(performance.now() - started).toBeLessThan(400);
    discs.forEach((a, index) => {
      for (const b of discs.slice(index + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    });
  });

  it('puts every note inside the circle of its group', () => {
    many.forEach((node, index) => {
      const disc = layout.discs[layout.captions.findIndex((caption) => caption.text === node.group)];
      expect(Math.hypot(layout.at[index][0] - disc.x, layout.at[index][1] - disc.y)).toBeLessThan(disc.r);
    });
  });
});

describe('timeline', () => {
  it('orders the days from left to right and gives every note its own place', () => {
    const { at, captions } = timelineLayout(many);
    expect(captions).toHaveLength(20);
    for (let index = 6; index < many.length; index += 1) expect(at[index][0]).toBeGreaterThan(at[index - 6][0]);
    expect(new Set(at.map(([x, y]) => `${x},${y}`)).size).toBe(many.length);
  });

  it('counts in weeks, then months, once there are too many days', () => {
    const spread = (step: number) => timelineLayout(many.map((node, index) => ({ ...node, at: Date.UTC(2026, 0, 5, 12) + index * step * DAY })));
    expect(spread(1).captions.length).toBeLessThanOrEqual(24);
    expect(spread(6).captions.some((caption) => /2027/.test(caption.text))).toBe(true);
  });

  it('spreads a crowded day sideways instead of building a tower', () => {
    const day = many.concat(many, many).map((node, index) => ({ ...node, id: `d${index}`, at: Date.UTC(2026, 5, 1, 12) + index }));
    const { at, captions, axis } = timelineLayout(day);
    expect(captions).toHaveLength(1);
    expect(new Set(at.map(([x, y]) => `${x},${y}`)).size).toBe(day.length);
    const height = Math.max(...at.map(([, y]) => -y));
    expect(height).toBeLessThan(axis!.to - axis!.from);
    for (const [x] of at) expect(x >= axis!.from && x <= axis!.to).toBe(true);
  });

  it('is empty for an empty vault', () => {
    expect(timelineLayout([])).toMatchObject({ at: [], captions: [], axis: null });
  });
});

describe('mind map', () => {
  const node = (id: string, degree: number): GraphNode => ({ id, title: id, hue: 'grey', group: '', degree, at: 0 });
  const byId = new Map([node('root', 2), node('x', 3), node('y', 2), node('x1', 1), node('x2', 1)].map((item) => [item.id, item]));
  const adjacency = new Map([
    ['root', ['x', 'y']],
    ['x', ['root', 'x1', 'x2', 'y']],
    ['y', ['root', 'x']],
    ['x1', ['x']],
    ['x2', ['x']],
  ]);

  it('shows each note once, at its shortest distance from the centre', () => {
    const placed = placeMindMap(growTree('root', byId, adjacency, 4)!.root);
    expect(placed.map((item) => [item.id, item.depth]).sort()).toEqual([['root', 0], ['x', 1], ['x1', 2], ['x2', 2], ['y', 1]]);
  });

  it('folds a branch and says how many notes it hides', () => {
    const placed = placeMindMap(growTree('root', byId, adjacency, 4, new Set(['x']))!.root);
    expect(placed.map((item) => item.id).sort()).toEqual(['root', 'x', 'y']);
    expect(placed.find((item) => item.id === 'x')).toMatchObject({ folded: 2, children: 0 });
  });

  it('counts what lies beyond the last ring', () => {
    const grown = growTree('root', byId, adjacency, 1)!;
    expect(grown.beyond).toBe(2);
    expect(placeRadial(grown.root)).toHaveLength(3);
  });

  it('has nothing to grow from an unknown note', () => {
    expect(growTree('gone', byId, adjacency, 3)).toBeNull();
  });
});

describe('category colours', () => {
  it('gives the same key the same colour, from the fixed set', () => {
    expect(hueFor('research')).toBe(hueFor('research'));
    for (const key of ['a', 'novel', 'draft', 'f-research', '']) expect(HUES).toContain(hueFor(key));
  });
});
