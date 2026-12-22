import { describe, expect, it } from 'vitest';
import { buildGraph, degree, neighbours } from './graph';
import { fromMarkdown, noteToMarkdownFile, parseMarkdownFile, safeFileName, toMarkdown } from './markdown';
import { parseQuery, searchNotes } from './search';
import { displayTitle, docFromText, extractLinks, formatWhen, plainText, wordCount } from './text';
import type { Folder, Note } from './types';

const NOW = new Date(2026, 11, 20, 15, 0).getTime();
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
    createdAt: NOW - 10 * DAY,
    updatedAt: NOW - DAY,
    deletedAt: null,
    ...extra,
  };
}

describe('text', () => {
  it('flattens a document to one block per line', () => {
    const doc = fromMarkdown('# Plot\n\nFirst **bold** line.\n\n- one\n- two');
    expect(plainText(doc)).toBe('Plot\nFirst bold line.\none\ntwo');
  });

  it('counts words, including accented and hyphenated ones', () => {
    expect(wordCount('The café re-opened; it’s 9 o’clock.')).toBe(6);
    expect(wordCount('')).toBe(0);
  });

  it('extracts unique wiki links and ignores aliases', () => {
    expect(extractLinks('See [[Ilsa]], [[Salt Road|the book]] and [[Ilsa]] again. Not [[ ]].')).toEqual(['Ilsa', 'Salt Road']);
  });

  it('falls back to the first line for an untitled note', () => {
    expect(displayTitle({ title: ' ', text: 'Check the maps\nmore' })).toBe('Check the maps');
    expect(displayTitle({ title: '', text: '' })).toBe('Untitled');
    expect(displayTitle({ title: '', text: `${'a'.repeat(79)}🌍 and on` })).toBe(`${'a'.repeat(79)}🌍`);
  });

  it('describes recency in words', () => {
    expect(formatWhen(NOW - 20_000, NOW)).toBe('Just now');
    expect(formatWhen(NOW - 9 * 60_000, NOW)).toBe('9 min');
    expect(formatWhen(NOW - 3 * 3_600_000, NOW)).toBe('12:00');
    expect(formatWhen(NOW - DAY, NOW)).toBe('Yesterday');
    expect(formatWhen(NOW - 8 * DAY, NOW)).toBe('12 Dec');
  });

  it('turns captured text into paragraphs', () => {
    expect(plainText(docFromText('one\n\ntwo'))).toBe('one\ntwo');
  });
});

describe('markdown', () => {
  const source = [
    '# Heading',
    '',
    'A paragraph with **bold**, *italic*, `code` and a [[Linked note]].',
    '',
    '- [ ] open task',
    '- [x] done task',
    '',
    '1. first',
    '2. second',
    '',
    '> a quote',
    '',
    '```',
    'let x = 1;',
    '```',
  ].join('\n');

  it('survives a round trip through the document model', () => {
    const once = toMarkdown(fromMarkdown(source));
    expect(toMarkdown(fromMarkdown(once))).toBe(once);
    expect(once).toContain('[[Linked note]]');
    expect(once).toContain('- [x] done task');
    expect(once).toContain('**bold**');
  });

  it('keeps the document unchanged across a second conversion', () => {
    const doc = fromMarkdown(source);
    expect(fromMarkdown(toMarkdown(doc))).toEqual(doc);
  });

  it('reads front matter, then the first heading, then the file name', () => {
    const withFront = parseMarkdownFile('a.md', '---\ntitle: "Salt taxes"\ntags: [history, "long read"]\n---\nBody');
    expect(withFront.title).toBe('Salt taxes');
    expect(withFront.tags).toEqual(['history', 'long read']);
    expect(plainText(withFront.doc)).toBe('Body');

    const listTags = parseMarkdownFile('a.md', '---\ntags:\n  - one\n  - "#two"\n---\ntext');
    expect(listTags.tags).toEqual(['one', 'two']);

    const withHeading = parseMarkdownFile('b.md', '# From heading\n\nBody');
    expect(withHeading.title).toBe('From heading');
    expect(plainText(withHeading.doc)).toBe('Body');

    expect(parseMarkdownFile('Field notes.txt', 'plain *text*').title).toBe('Field notes');
    expect(plainText(parseMarkdownFile('Field notes.txt', 'plain *text*').doc)).toBe('plain *text*');
  });

  it('exports a note that imports back to the same title, tags and text', () => {
    const original = note('n', 'Ilsa: a "sketch"', 'Counts **everything** twice.', { tags: ['character'] });
    const parsed = parseMarkdownFile('Ilsa.md', noteToMarkdownFile(original));
    expect(parsed.title).toBe(original.title);
    expect(parsed.tags).toEqual(['character']);
    expect(plainText(parsed.doc)).toBe(original.text);
  });

  it('makes file names safe for Windows', () => {
    expect(safeFileName('Chapter 3: The "Weighing" House?')).toBe('Chapter 3 The Weighing House');
    expect(safeFileName('CON')).toBe('CON note');
    expect(safeFileName('  ...  ')).toBe('Untitled');
    expect(safeFileName(`${'a'.repeat(95)}. more`)).toBe('a'.repeat(95));
    expect(safeFileName('Tab\u0085and\ud83d half')).toBe('Tab and half');
    expect(safeFileName('🌍'.repeat(100))).toBe('🌍'.repeat(96));
  });
});

describe('graph', () => {
  const notes = [
    note('a', 'Salt Road', 'See [[Ilsa]] and [[ilsa]] and [[Nobody]].'),
    note('b', 'Ilsa', 'Back to [[Salt Road]]. Also [[Ilsa]] herself.'),
    note('c', 'Alone', 'No links.'),
  ];
  const graph = buildGraph(notes);

  it('resolves links by title without regard to case, ignoring self links', () => {
    expect(graph.outgoing.get('a')).toEqual(['b']);
    expect(graph.outgoing.get('b')).toEqual(['a']);
    expect(graph.incoming.get('b')).toEqual(['a']);
    expect(graph.edgeCount).toBe(2);
  });

  it('reports links to notes that do not exist', () => {
    expect(graph.unresolved.get('a')).toEqual(['Nobody']);
  });

  it('counts each neighbour once', () => {
    expect(neighbours(graph, 'a')).toEqual(['b']);
    expect(degree(graph, 'c')).toBe(0);
  });
});

describe('search', () => {
  const folders: Folder[] = [{ id: 'f', name: 'University', parentId: null, createdAt: 0 }];
  const notes = [
    note('1', 'Salt taxes', 'The tariff was assessed by weight.', { tags: ['research'], folderId: 'f', favorite: true }),
    note('2', 'Chapter 3', 'Needs the salt tariff detail.', { tags: ['draft'], updatedAt: NOW - 30 * DAY }),
    note('3', 'Trashed salt', 'salt', { deletedAt: NOW }),
    note('4', 'Tram', 'Overheard.', { inbox: true }),
  ];
  const ids = (query: string) => searchNotes(notes, folders, query, NOW).map((hit) => hit.note.id);

  it('parses filters and quoted phrases', () => {
    expect(parseQuery('tag:research folder:university is:favorite modified:7d "salt road" tax')).toEqual({
      terms: ['salt road', 'tax'],
      tags: ['research'],
      folder: 'university',
      favorite: true,
      inbox: false,
      modifiedWithinDays: 7,
    });
  });

  it('ranks title matches first and skips the trash', () => {
    expect(ids('salt')).toEqual(['1', '2']);
  });

  it('requires every term', () => {
    expect(ids('salt detail')).toEqual(['2']);
    expect(ids('salt zebra')).toEqual([]);
  });

  it('applies filters', () => {
    expect(ids('tag:research')).toEqual(['1']);
    expect(ids('folder:univ')).toEqual(['1']);
    expect(ids('is:favorite')).toEqual(['1']);
    expect(ids('is:inbox')).toEqual(['4']);
    expect(ids('salt modified:7d')).toEqual(['1']);
    expect(ids('')).toEqual([]);
  });

  it('returns a snippet around the match', () => {
    const [hit] = searchNotes(notes, folders, 'tariff', NOW);
    expect(hit.snippet).toEqual({ before: 'The ', match: 'tariff', after: ' was assessed by weight.' });
  });
});
