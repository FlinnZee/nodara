import type { JSONContent } from '@tiptap/react';
import { displayTitle } from '../text';
import { Citations, MARKS, parseCitation } from './cite';
import type { Book, BookItem, Branch, Entry, Layout, PageRole, Section, Source } from './model';

/**
 * The finished book, before it takes any format: sections in reading order, each a list of blocks.
 * Blocks are the editor's own nodes, plus `noteRef`, `sceneBreak`, `sceneTitle` and `pageBreak`.
 */
export interface Compiled {
  title: string;
  subtitle: string;
  author: string;
  description: string;
  language: string;
  /** Identifies this book in e-book readers, the same in every export. */
  id: string;
  cover: string | null;
  sections: Part[];
  /** The section that gathers every note, when they do not stand at the end of each chapter. */
  notesId: string | null;
  unknownKeys: string[];
  usedSources: Set<string>;
}

export type PartKind = 'title' | 'copyright' | 'dedication' | 'epigraph' | 'contents' | 'part' | 'chapter' | 'page' | 'notes' | 'bibliography';

export interface FootNote {
  number: number;
  content: JSONContent[];
}

export interface Part {
  id: string;
  /** The item in the binder it comes from. */
  itemId: string | null;
  kind: PartKind;
  matter: 'front' | 'body' | 'back';
  /** "Chapter 3", over the title. */
  label: string;
  title: string;
  blocks: JSONContent[];
  /** Notes called from this section. */
  notes: FootNote[];
}

export interface ContentsLine {
  id: string;
  label: string;
  title: string;
  depth: number;
}

/** What the book itself needs to say in its own language. */
const WORDS: Record<string, { chapter: string; part: string; notes: string }> = {
  en: { chapter: 'Chapter', part: 'Part', notes: 'Notes' },
  si: { chapter: 'පරිච්ඡේදය', part: 'කොටස', notes: 'සටහන්' },
  ta: { chapter: 'அத்தியாயம்', part: 'பகுதி', notes: 'குறிப்புகள்' },
  hi: { chapter: 'अध्याय', part: 'भाग', notes: 'टिप्पणियाँ' },
  de: { chapter: 'Kapitel', part: 'Teil', notes: 'Anmerkungen' },
  fr: { chapter: 'Chapitre', part: 'Partie', notes: 'Notes' },
  es: { chapter: 'Capítulo', part: 'Parte', notes: 'Notas' },
  it: { chapter: 'Capitolo', part: 'Parte', notes: 'Note' },
  pt: { chapter: 'Capítulo', part: 'Parte', notes: 'Notas' },
  nl: { chapter: 'Hoofdstuk', part: 'Deel', notes: 'Noten' },
};
export const wordsFor = (language: string) => WORDS[language.split('-')[0]] ?? WORDS.en;

export const LANGUAGES: [string, string][] = [
  ['en', 'English'],
  ['si', 'Sinhala'],
  ['ta', 'Tamil'],
  ['hi', 'Hindi'],
  ['de', 'German'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['nl', 'Dutch'],
];

const PLAIN_ROLES: Partial<Record<PageRole, PartKind>> = {
  title: 'title',
  copyright: 'copyright',
  dedication: 'dedication',
  epigraph: 'epigraph',
  contents: 'contents',
  bibliography: 'bibliography',
};

/** Parts of a printed book that show no heading and stay out of the contents. */
const UNLISTED: readonly PartKind[] = ['title', 'copyright', 'dedication', 'epigraph', 'contents'];
export const isListed = (part: Part): boolean => !UNLISTED.includes(part.kind);

/** Whether a part opens on a right-hand page. The copyright page backs the title page. */
export const startsRight = (part: Part, layout: Layout): boolean => layout.chapterStart === 'right' && part.kind !== 'copyright';

/** Whether page numbers are printed on a part's pages. */
export const isNumbered = (part: Part): boolean => !['title', 'copyright', 'dedication', 'epigraph'].includes(part.kind);

const WIKILINK = /\[\[(?:[^[\]\n|]*\|)?([^[\]\n]*)\]\]/g;
const paragraph = (content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const line = (text: string): JSONContent => paragraph([{ type: 'text', text }]);

/** The blocks of a document without the empty lines at its start and end. */
function trimmed(blocks: JSONContent[]): JSONContent[] {
  const isEmpty = (block: JSONContent | undefined) => block?.type === 'paragraph' && !block.content?.length;
  let from = 0;
  let to = blocks.length;
  while (from < to && isEmpty(blocks[from])) from += 1;
  while (to > from && isEmpty(blocks[to - 1])) to -= 1;
  return blocks.slice(from, to);
}

export function compile(book: Book, items: Record<string, BookItem>, sources: Entry<Source>[]): Compiled {
  const { layout } = book;
  const words = wordsFor(book.language);
  const asNotes = book.citeAs === 'notes';
  const citations = new Citations(sources, book.citation, asNotes);
  const parts: Part[] = [];
  let notesId: string | null = null;
  let lastNumber = 0;

  /** Writes out links, citations and notes; everything else is taken as it is. */
  function convert(nodes: JSONContent[], notes: FootNote[]): JSONContent[] {
    return nodes.flatMap((node): JSONContent[] => {
      if (node.type === 'horizontalRule') return [{ type: 'sceneBreak' }];
      if (node.type === 'heading') return [{ ...node, attrs: { ...node.attrs, level: Math.min(6, Number(node.attrs?.level ?? 1) + 1) }, content: convert(node.content ?? [], notes) }];
      if (node.type === 'codeBlock') return [node];
      if (node.type !== 'text') return [node.content ? { ...node, content: convert(node.content, notes) } : node];
      const marks = node.marks;
      if (marks?.some((mark) => mark.type === 'code')) return [node];
      const plain = (value: string): JSONContent[] =>
        value ? [{ type: 'text', text: value.replace(WIKILINK, '$1'), ...(marks ? { marks } : {}) }] : [];
      const add = (content: JSONContent[]): JSONContent => {
        lastNumber += 1;
        notes.push({ number: lastNumber, content });
        return { type: 'noteRef', attrs: { number: lastNumber } };
      };
      const source = node.text ?? '';
      const out: JSONContent[] = [];
      let from = 0;
      for (const match of source.matchAll(MARKS)) {
        let before = source.slice(from, match.index);
        let skip = 0;
        if (match[1]) {
          const cited = parseCitation(match[1]);
          if (asNotes) {
            // The mark follows the full stop or comma, wherever the citation was typed.
            const after = /^[.,;:!?]+[”’"']?/.exec(source.slice(match.index + match[0].length))?.[0] ?? '';
            before = before.trimEnd() + after;
            skip = after.length;
            out.push(...plain(before), add(citations.inNote(cited)));
          } else out.push(...plain(before), ...citations.inText(cited));
        } else {
          const note = match[2].replace(WIKILINK, '$1');
          out.push(...plain(before), add([{ type: 'text', text: note }]));
        }
        from = match.index + match[0].length + skip;
      }
      out.push(...plain(source.slice(from)));
      return out;
    });
  }

  const begin = (itemId: string | null, kind: PartKind, matter: Part['matter'], label: string, title: string): Part => {
    if (layout.notes === 'chapter') lastNumber = 0;
    const part: Part = { id: `s${parts.length + 1}`, itemId, kind, matter, label, title, blocks: [], notes: [] };
    parts.push(part);
    return part;
  };
  const write = (part: Part, item: BookItem) => part.blocks.push(...convert(trimmed(item.doc.content ?? []), part.notes));

  function page(item: BookItem, matter: 'front' | 'back'): void {
    const role = item.book.role ?? 'other';
    const kind = PLAIN_ROLES[role] ?? 'page';
    const empty = !item.text.trim() && !JSON.stringify(item.doc).includes('"image"');
    // An empty page is left out, unless Nodara fills it in.
    if (empty && !['title', 'copyright', 'contents', 'bibliography'].includes(kind)) return;
    const part = begin(item.id, kind, matter, '', item.title.trim() || (kind === 'page' ? '' : displayTitle(item)));
    write(part, item);
    if (kind === 'copyright' && empty) {
      const year = new Date().getFullYear();
      part.blocks.push(line(`© ${year} ${book.author.trim() || displayBookTitle(book)}`));
    }
  }

  let chapters = 0;
  let partCount = 0;
  function manuscript(branches: Branch[], current: Part | null, depth: number): Part | null {
    let open = current;
    for (const branch of branches) {
      const item = items[branch.id];
      if (!item || item.book.leftOut) continue;
      const title = item.title.trim();
      if (item.book.kind === 'part') {
        partCount += 1;
        if (layout.restartNumbers) chapters = 0;
        const part = begin(item.id, 'part', 'body', '', title || `${words.part} ${partCount}`);
        write(part, item);
        manuscript(branch.children, null, 0);
        open = null;
      } else if (item.book.kind === 'chapter' || !open) {
        const numbered = item.book.kind === 'chapter' && layout.chapterHead !== 'title';
        if (item.book.kind === 'chapter') chapters += 1;
        const word = layout.chapterWord.trim() || words.chapter;
        const label = numbered ? (layout.chapterHead === 'number' ? String(chapters) : `${word} ${chapters}`) : '';
        open = begin(item.id, 'chapter', 'body', label, title);
        write(open, item);
        open = manuscript(branch.children, open, 1) ?? open;
        // A loose scene is a section of its own; it does not take in what follows it.
        if (item.book.kind !== 'chapter') open = null;
      } else {
        const named = layout.sceneTitles && title !== '';
        if (open.blocks.length > 0) {
          if (layout.sceneBreak === 'page') open.blocks.push({ type: 'pageBreak' });
          else if (!named) open.blocks.push({ type: layout.sceneBreak === 'stars' ? 'sceneBreak' : 'sceneSpace' });
        }
        if (named) open.blocks.push({ type: 'sceneTitle', attrs: { level: Math.min(6, depth + 1) }, content: [{ type: 'text', text: title }] });
        write(open, item);
        manuscript(branch.children, open, depth + 1);
      }
    }
    return open;
  }

  const pages = (section: Section, matter: 'front' | 'back') => {
    const visit = (branches: Branch[]) => {
      for (const branch of branches) {
        const item = items[branch.id];
        if (!item || item.book.leftOut) continue;
        page(item, matter);
        visit(branch.children);
      }
    };
    visit(book.tree[section]);
  };

  pages('front', 'front');
  manuscript(book.tree.manuscript, null, 0);
  const bodyEnd = parts.length;
  pages('back', 'back');

  for (const part of parts) {
    if (part.kind === 'bibliography') part.blocks.push(...citations.bibliography().map((content) => ({ ...paragraph(content), attrs: { reference: true } })));
  }
  if (layout.notes === 'end' && parts.some((part) => part.notes.length)) {
    const notes: Part = { id: `s${parts.length + 1}`, itemId: null, kind: 'notes', matter: 'back', label: '', title: words.notes, blocks: [], notes: [] };
    for (const part of parts.filter((one) => one.notes.length)) {
      notes.blocks.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: headingOf(part) }] });
      notes.blocks.push(...part.notes.map((note) => ({ type: 'noteText', attrs: { number: note.number, from: part.id }, content: note.content })));
    }
    notesId = notes.id;
    parts.splice(bodyEnd, 0, notes);
  }

  return {
    title: displayBookTitle(book),
    subtitle: book.subtitle.trim(),
    author: book.author.trim(),
    description: book.description.trim(),
    language: book.language,
    id: book.id,
    cover: book.cover,
    sections: parts,
    notesId,
    unknownKeys: [...citations.unknown],
    usedSources: new Set(citations.used.map((source) => source.id)),
  };
}

const displayBookTitle = (book: Book): string => book.title.trim() || 'Untitled book';

/** "Chapter 3: The Weighing House", or as much of it as there is. */
export const headingOf = (part: Pick<Part, 'label' | 'title'>): string => [part.label, part.title].filter(Boolean).join(': ') || 'Untitled';

export function contentsOf(compiled: Compiled): ContentsLine[] {
  const hasParts = compiled.sections.some((part) => part.kind === 'part');
  return compiled.sections
    .filter(isListed)
    .map((part) => ({ id: part.id, label: part.label, title: part.title, depth: hasParts && part.kind === 'chapter' ? 1 : 0 }));
}

/** Every image the finished book shows, by id. */
export function bookImages(compiled: Compiled): string[] {
  const found = JSON.stringify([compiled.cover, compiled.sections]).matchAll(/nodara-image:([\w-]+)/g);
  return [...new Set(Array.from(found, (match) => match[1]))];
}

