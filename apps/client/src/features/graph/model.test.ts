import { describe, expect, it } from 'vitest';
import { HUES, hueFor } from '../../lib/colour';
import { buildGraph } from '../../lib/graph';
import { fromMarkdown } from '../../lib/markdown';
import { plainText } from '../../lib/text';
import type { Folder, Note } from '../../lib/types';
import { buildGraphData, hubOf } from './model';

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

const folders: Folder[] = [{ id: 'f1', name: 'Research', parentId: null, createdAt: 0 }];
const notes = [
  note('a', 'Hub', 'Links to [[One]] and [[Two]].', { folderId: 'f1' }),
  note('b', 'One', 'Back to [[Hub]].', { tags: ['draft'] }),
  note('c', 'Two', 'No links out.'),
  note('d', 'Loose', 'Not linked.'),
];
const graph = buildGraph(notes);

describe('graph data', () => {
  it('draws a two-way link once', () => {
    const data = buildGraphData(notes, folders, graph, 'folder', true);
    const pairs = data.edges.map(([a, b]) => [data.nodes[a].id, data.nodes[b].id].sort().join('-')).sort();
    expect(pairs).toEqual(['a-b', 'a-c']);
  });

  it('leaves unlinked notes out when asked', () => {
    expect(buildGraphData(notes, folders, graph, 'folder', false).nodes.map((node) => node.id)).toEqual(['a', 'b', 'c']);
    expect(buildGraphData(notes, folders, graph, 'folder', true).nodes).toHaveLength(4);
  });

  it('groups by folder or by first tag', () => {
    const byFolder = buildGraphData(notes, folders, graph, 'folder', true).nodes;
    expect(byFolder[0]).toMatchObject({ group: 'Research', hue: hueFor('f1'), degree: 2 });
    expect(byFolder[3]).toMatchObject({ group: 'No folder', hue: 'slate', degree: 0 });
    const byTag = buildGraphData(notes, folders, graph, 'tag', true).nodes;
    expect(byTag[1]).toMatchObject({ group: 'draft', hue: hueFor('draft') });
    expect(byTag[0].group).toBe('No tag');
  });

  it('finds the most linked note', () => {
    expect(hubOf(buildGraphData(notes, folders, graph, 'folder', true).nodes)).toBe('a');
    expect(hubOf([])).toBeNull();
  });
});

describe('hues', () => {
  it('gives the same key the same hue, from the fixed set', () => {
    expect(hueFor('research')).toBe(hueFor('research'));
    for (const key of ['a', 'novel', 'draft', 'f-research', '']) expect(HUES).toContain(hueFor(key));
  });
});
