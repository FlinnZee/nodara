import type { JSONContent } from '@tiptap/react';
import type { Hue } from '../colour';
import type { Note, RawRecord } from '../types';

export type BookKind = 'novel' | 'nonfiction' | 'academic' | 'memoir' | 'poetry' | 'custom';
/** The parts of the studio that can be switched off. Writing, the outline and publishing are always there. */
export type Module = 'board' | 'people' | 'world' | 'timeline' | 'sources' | 'progress';

export const SECTIONS = ['front', 'manuscript', 'back', 'research', 'aside'] as const;
/** Where an item stands: in the book itself, or beside it as research or set aside. */
export type Section = (typeof SECTIONS)[number];
export type ItemKind = 'part' | 'chapter' | 'scene' | 'page' | 'note';
export type PageRole =
  | 'title'
  | 'copyright'
  | 'dedication'
  | 'epigraph'
  | 'contents'
  | 'preface'
  | 'introduction'
  | 'appendix'
  | 'bibliography'
  | 'acknowledgements'
  | 'about'
  | 'other';

export const STATUSES = ['idea', 'draft', 'revised', 'final'] as const;
export type DraftStatus = (typeof STATUSES)[number];

/** What makes a document part of a book. Its text and title are the document's own. */
export interface ItemInfo {
  bookId: string;
  kind: ItemKind;
  role?: PageRole;
  summary: string;
  notes: string;
  status: DraftStatus;
  target: number | null;
  /** Stays in the binder but is left out of the finished book. */
  leftOut?: boolean;
  /** Ids of the people, places, sources and research notes that belong with it. */
  links: string[];
}

/** A document that belongs to a book. */
export type BookItem = Note & { book: ItemInfo };

export interface Branch {
  id: string;
  children: Branch[];
}
export type Tree = Record<Section, Branch[]>;

export type PageSize = 'a5' | '5x8' | '5.5x8.5' | '6x9' | 'a4' | 'letter';
export type BookFont = 'literata' | 'georgia' | 'times' | 'cambria' | 'onest' | 'nirmala';

/** How the finished book looks. It never changes the manuscript. */
export interface Layout {
  page: PageSize;
  /** In millimetres. The inner margin is the one at the spine. */
  margins: { top: number; bottom: number; inner: number; outer: number };
  font: BookFont;
  /** In points. */
  size: number;
  leading: number;
  paragraphs: 'indented' | 'spaced';
  justify: boolean;
  hyphens: boolean;
  chapterStart: 'right' | 'next';
  chapterHead: 'label' | 'number' | 'title';
  /** The word before a chapter's number. Empty means the usual one in the book's language. */
  chapterWord: string;
  restartNumbers: boolean;
  sceneBreak: 'stars' | 'space' | 'page';
  sceneTitles: boolean;
  runningHead: 'none' | 'book' | 'chapter';
  pageNumbers: 'outside' | 'centre' | 'none';
  /** Roman page numbers in the front matter; without them those pages carry none. */
  frontNumbers: boolean;
  notes: 'chapter' | 'end';
}

export type CitationStyle = 'apa' | 'mla' | 'chicago' | 'ieee';

export interface WritingSession {
  from: number;
  to: number;
  /** Words added, less words taken away. */
  words: number;
}

export interface BookPayload {
  title: string;
  subtitle: string;
  author: string;
  description: string;
  kind: BookKind;
  /** A language tag such as "en" or "si". */
  language: string;
  publishing: 'undecided' | 'self' | 'publisher' | 'academic' | 'private';
  /** nodara-image reference, or null. */
  cover: string | null;
  hue: Hue;
  targetWords: number | null;
  dueDay: string | null;
  streaks: boolean;
  modules: Module[];
  tree: Tree;
  layout: Layout;
  citation: CitationStyle;
  /** Whether citations stand in the text or become notes. */
  citeAs: 'text' | 'notes';
  /** Words in the manuscript at the last change on each day. */
  totals: Record<string, number>;
  sessions: WritingSession[];
}

export interface Book extends BookPayload {
  id: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export const PEOPLE_KINDS = ['person', 'group', 'subject'] as const;
export const WORLD_KINDS = ['place', 'organisation', 'culture', 'system', 'rule', 'term', 'history'] as const;
export type EntityKind = (typeof PEOPLE_KINDS)[number] | (typeof WORLD_KINDS)[number];

export interface Entity {
  type: 'entity';
  kind: EntityKind;
  name: string;
  /** What they are in the book, in a few words. */
  role: string;
  image: string | null;
  description: string;
  background: string;
  fields: { name: string; value: string }[];
  relations: { to: string; label: string }[];
  hue: Hue;
}

export interface StoryEvent {
  type: 'event';
  title: string;
  /** As the book tells time: a date, "the third winter", or nothing. */
  when: string;
  description: string;
  timeline: string;
  /** Place in the order things happen. */
  order: number;
  who: string[];
  items: string[];
}

export type SourceKind = 'book' | 'chapter' | 'article' | 'website' | 'interview' | 'document';

export interface Source {
  type: 'source';
  kind: SourceKind;
  /** What citations in the text call it. */
  key: string;
  /** "Surname, First name", with semicolons between authors. */
  authors: string;
  title: string;
  /** The journal, book or site it appeared in. */
  container: string;
  publisher: string;
  year: string;
  volume: string;
  issue: string;
  pages: string;
  url: string;
  doi: string;
  /** The day a website was read, as YYYY-MM-DD. */
  accessed: string;
  notes: string;
  files: { ref: string; name: string; type: string }[];
}

/** A named draft of one item, kept until it is deleted. */
export interface Draft {
  type: 'draft';
  itemId: string;
  name: string;
  title: string;
  doc: JSONContent;
}

export type EntryBody = Entity | StoryEvent | Source | Draft;
export type Entry<T extends EntryBody = EntryBody> = T & { id: string; bookId: string; createdAt: number };

export const DEFAULT_LAYOUT: Layout = {
  page: '5.5x8.5',
  margins: { top: 18, bottom: 20, inner: 20, outer: 15 },
  font: 'literata',
  size: 11,
  leading: 1.45,
  paragraphs: 'indented',
  justify: true,
  hyphens: true,
  chapterStart: 'right',
  chapterHead: 'label',
  chapterWord: '',
  restartNumbers: false,
  sceneBreak: 'stars',
  sceneTitles: false,
  runningHead: 'book',
  pageNumbers: 'centre',
  frontNumbers: true,
  notes: 'chapter',
};

interface KindSetup {
  label: string;
  about: string;
  modules: Module[];
  layout: Partial<Layout>;
  template: TemplateId;
  /** What its items are called. */
  words: { part: string; chapter: string; scene: string };
}

/** What each kind of book starts with. All of it can be changed later. */
export const KINDS: Record<BookKind, KindSetup> = {
  novel: {
    label: 'Novel',
    about: 'Parts, chapters and scenes, with people, places and a timeline.',
    modules: ['board', 'people', 'world', 'timeline', 'progress'],
    layout: {},
    template: 'parts',
    words: { part: 'Part', chapter: 'Chapter', scene: 'Scene' },
  },
  nonfiction: {
    label: 'Non-fiction',
    about: 'Chapters and sections, with sources to cite.',
    modules: ['board', 'sources', 'progress'],
    layout: { sceneTitles: true, sceneBreak: 'space', runningHead: 'chapter' },
    template: 'chapters',
    words: { part: 'Part', chapter: 'Chapter', scene: 'Section' },
  },
  academic: {
    label: 'Academic',
    about: 'A thesis or paper: sources, notes and a bibliography.',
    modules: ['board', 'sources', 'progress'],
    layout: {
      page: 'a4',
      margins: { top: 25, bottom: 25, inner: 32, outer: 25 },
      font: 'times',
      size: 12,
      leading: 1.6,
      paragraphs: 'spaced',
      chapterStart: 'next',
      sceneTitles: true,
      sceneBreak: 'space',
      runningHead: 'chapter',
    },
    template: 'thesis',
    words: { part: 'Part', chapter: 'Chapter', scene: 'Section' },
  },
  memoir: {
    label: 'Memoir',
    about: 'Chapters in the order you tell them, and a timeline of when they happened.',
    modules: ['board', 'people', 'timeline', 'progress'],
    layout: {},
    template: 'chapters',
    words: { part: 'Part', chapter: 'Chapter', scene: 'Scene' },
  },
  poetry: {
    label: 'Poetry',
    about: 'Poems, each on its own page, gathered into sequences.',
    modules: ['board', 'progress'],
    layout: {
      sceneTitles: true,
      sceneBreak: 'page',
      paragraphs: 'spaced',
      justify: false,
      hyphens: false,
      chapterHead: 'title',
      runningHead: 'none',
    },
    template: 'poems',
    words: { part: 'Part', chapter: 'Sequence', scene: 'Poem' },
  },
  custom: {
    label: 'Something else',
    about: 'An empty binder. Switch on what you need.',
    modules: ['board', 'progress'],
    layout: {},
    template: 'empty',
    words: { part: 'Part', chapter: 'Chapter', scene: 'Section' },
  },
};

export interface Seed {
  section: Section;
  kind: ItemKind;
  title: string;
  role?: PageRole;
  children?: Seed[];
}
export type TemplateId = 'empty' | 'chapters' | 'parts' | 'thesis' | 'poems';

const page = (section: Section, role: PageRole): Seed => ({ section, kind: 'page', role, title: ROLE_LABEL[role] });
const chapter = (title = '', scenes = 0): Seed => ({
  section: 'manuscript',
  kind: 'chapter',
  title,
  children: Array.from({ length: scenes }, () => ({ section: 'manuscript', kind: 'scene', title: '' })),
});
const part = (title: string, children: Seed[]): Seed => ({ section: 'manuscript', kind: 'part', title, children });

export const ROLE_LABEL: Record<PageRole, string> = {
  title: 'Title page',
  copyright: 'Copyright',
  dedication: 'Dedication',
  epigraph: 'Epigraph',
  contents: 'Contents',
  preface: 'Preface',
  introduction: 'Introduction',
  appendix: 'Appendix',
  bibliography: 'Bibliography',
  acknowledgements: 'Acknowledgements',
  about: 'About the author',
  other: 'Page',
};
/** The names above and in the templates, for a book written in Sinhala. */
const IN_SINHALA: Record<string, string> = {
  'Title page': 'මුල් පිටුව',
  Copyright: 'ප්‍රකාශන හිමිකම',
  Dedication: 'පිදුම',
  Epigraph: 'උද්ධෘතය',
  Contents: 'පටුන',
  Preface: 'පෙරවදන',
  Introduction: 'හැඳින්වීම',
  Appendix: 'ඇමුණුම',
  Bibliography: 'ග්‍රන්ථ නාමාවලිය',
  Acknowledgements: 'ස්තුතිය',
  'About the author': 'කතුවරයා ගැන',
  'Part One': 'පළමු කොටස',
  'Part Two': 'දෙවන කොටස',
  'Part Three': 'තුන්වන කොටස',
  Abstract: 'සාරාංශය',
  'Literature review': 'සාහිත්‍ය විමර්ශනය',
  Method: 'ක්‍රමවේදය',
  Results: 'ප්‍රතිඵල',
  Discussion: 'සාකච්ඡාව',
  Conclusion: 'නිගමනය',
};
export const titleIn = (language: string, title: string): string => (language === 'si' ? (IN_SINHALA[title] ?? title) : title);

/** Pages Nodara fills in by itself while they are left empty. */
export const AUTOMATIC: readonly PageRole[] = ['title', 'copyright', 'contents', 'bibliography'];
export const FRONT_ROLES: PageRole[] = ['title', 'copyright', 'dedication', 'epigraph', 'contents', 'preface', 'introduction', 'other'];
export const BACK_ROLES: PageRole[] = ['appendix', 'bibliography', 'acknowledgements', 'about', 'other'];

export const TEMPLATES: Record<TemplateId, { label: string; seeds: () => Seed[] }> = {
  empty: { label: 'Empty', seeds: () => [page('front', 'title')] },
  chapters: {
    label: 'Twelve chapters',
    seeds: () => [
      page('front', 'title'),
      page('front', 'copyright'),
      page('front', 'contents'),
      ...Array.from({ length: 12 }, () => chapter()),
      page('back', 'about'),
    ],
  },
  parts: {
    label: 'Three parts',
    seeds: () => [
      page('front', 'title'),
      page('front', 'copyright'),
      page('front', 'dedication'),
      part('Part One', [chapter('', 2), chapter('', 2)]),
      part('Part Two', [chapter('', 2), chapter('', 2)]),
      part('Part Three', [chapter('', 2), chapter('', 2)]),
      page('back', 'acknowledgements'),
      page('back', 'about'),
    ],
  },
  thesis: {
    label: 'Thesis or paper',
    seeds: () => [
      page('front', 'title'),
      { ...page('front', 'preface'), title: 'Abstract' },
      page('front', 'contents'),
      ...['Introduction', 'Literature review', 'Method', 'Results', 'Discussion', 'Conclusion'].map((title) => chapter(title)),
      page('back', 'bibliography'),
      page('back', 'appendix'),
    ],
  },
  poems: {
    label: 'Poems in sequences',
    seeds: () => [
      page('front', 'title'),
      page('front', 'epigraph'),
      page('front', 'contents'),
      chapter('', 3),
      chapter('', 3),
      page('back', 'acknowledgements'),
    ],
  },
};

export const emptyTree = (): Tree => ({ front: [], manuscript: [], back: [], research: [], aside: [] });

export const itemInfo = (bookId: string, kind: ItemKind, role?: PageRole): ItemInfo => ({
  bookId,
  kind,
  ...(role ? { role } : {}),
  summary: '',
  notes: '',
  status: 'idea',
  target: null,
  links: [],
});

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function toBranches(value: unknown): Branch[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => isObject(item) && typeof item.id === 'string')
    .map((item) => ({ id: item.id as string, children: toBranches(item.children) }));
}

/** Reads a stored book. Anything missing, such as a setting added later, gets its usual value. */
export function toBook({ id, createdAt, updatedAt, deletedAt, payload }: RawRecord): Book {
  const stored = (isObject(payload) ? payload : {}) as Partial<BookPayload>;
  const kind = stored.kind && stored.kind in KINDS ? stored.kind : 'custom';
  const tree = emptyTree();
  for (const section of SECTIONS) tree[section] = toBranches(stored.tree?.[section]);
  return {
    title: '',
    subtitle: '',
    author: '',
    description: '',
    language: 'en',
    publishing: 'undecided',
    cover: null,
    hue: 'blue',
    targetWords: null,
    dueDay: null,
    streaks: false,
    modules: KINDS[kind].modules,
    citation: 'apa',
    citeAs: 'text',
    totals: {},
    sessions: [],
    ...stored,
    kind,
    tree,
    layout: {
      ...DEFAULT_LAYOUT,
      ...stored.layout,
      margins: { ...DEFAULT_LAYOUT.margins, ...stored.layout?.margins },
    },
    id,
    createdAt,
    updatedAt,
    deletedAt,
  };
}

export function bookPayload({ id: _id, createdAt: _created, updatedAt: _updated, deletedAt: _deleted, ...payload }: Book): BookPayload {
  return payload;
}

export function toEntry({ id, createdAt, payload }: RawRecord): Entry | null {
  if (!isObject(payload) || typeof payload.type !== 'string' || typeof payload.bookId !== 'string') return null;
  return { ...payload, id, createdAt } as unknown as Entry;
}

export function entryPayload({ id: _id, createdAt: _created, ...payload }: Entry): unknown {
  return payload;
}

export const newEntity = (kind: EntityKind, hue: Hue): Entity => ({
  type: 'entity',
  kind,
  name: '',
  role: '',
  image: null,
  description: '',
  background: '',
  fields: [],
  relations: [],
  hue,
});

export const newSource = (key: string): Source => ({
  type: 'source',
  kind: 'book',
  key,
  authors: '',
  title: '',
  container: '',
  publisher: '',
  year: '',
  volume: '',
  issue: '',
  pages: '',
  url: '',
  doi: '',
  accessed: '',
  notes: '',
  files: [],
});

export const isItem = (note: Note): note is BookItem => note.book !== undefined;

export const displayBook = (book: Pick<Book, 'title'>): string => book.title.trim() || 'Untitled book';
