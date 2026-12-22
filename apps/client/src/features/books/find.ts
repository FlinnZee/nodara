import { openBook } from '../../app/books';
import { displayBook, isItem, KINDS, PEOPLE_KINDS, type Book, type Entry } from '../../lib/book/model';
import { matchText, parseQuery, patternFor, type Snippet } from '../../lib/search';
import type { BookTab, Note } from '../../lib/types';
import { ENTITY_LABEL, kindLabel, nameOf } from './labels';

export interface BookHit {
  id: string;
  title: string;
  /** What it is, and in which book. */
  where: string;
  snippet: Snippet | null;
  score: number;
  changed: number;
  open(): void;
}

/** What an entry is called and says, apart from drafts: those are found through the chapter they belong to. */
function wordsOf(entry: Entry): { tab: BookTab; kind: string; title: string; text: string } | null {
  if (entry.type === 'entity') {
    const people = PEOPLE_KINDS.some((kind) => kind === entry.kind);
    const fields = entry.fields.map(({ name, value }) => `${name}: ${value}`);
    return { tab: people ? 'people' : 'world', kind: ENTITY_LABEL[entry.kind].one, title: entry.name, text: [entry.role, entry.description, entry.background, ...fields].join('\n') };
  }
  if (entry.type === 'event') return { tab: 'timeline', kind: 'Event', title: entry.title, text: [entry.when, entry.description].join('\n') };
  if (entry.type === 'source') return { tab: 'sources', kind: 'Source', title: entry.title || entry.key, text: [entry.authors, entry.key, entry.container, entry.year, entry.notes].join('\n') };
  return null;
}

/** Searches books, their chapters and everything around them. Filters for notes leave them out. */
export function searchBooks(books: Record<string, Book>, notes: Record<string, Note>, entries: Record<string, Entry>, input: string): BookHit[] {
  const query = parseQuery(input);
  if (!query.terms.length || query.tags.length || query.folder !== null || query.favorite || query.inbox || query.modifiedWithinDays !== null) return [];
  const patterns = query.terms.map(patternFor);
  const live = (id: string) => (books[id]?.deletedAt === null ? books[id] : null);
  const hits: BookHit[] = [];
  const look = (hit: Omit<BookHit, 'snippet' | 'score'>, text: string) => {
    const found = matchText(patterns, hit.title, text);
    if (found) hits.push({ ...hit, ...found });
  };

  for (const book of Object.values(books)) {
    if (book.deletedAt !== null) continue;
    look({ id: book.id, title: displayBook(book), where: KINDS[book.kind].label, changed: book.updatedAt, open: () => openBook(book.id) }, [book.subtitle, book.author, book.description].join('\n'));
  }
  for (const note of Object.values(notes)) {
    if (!isItem(note) || note.deletedAt !== null) continue;
    const book = live(note.book.bookId);
    if (!book) continue;
    const where = `${kindLabel({ book }, note.book.kind)} in ${displayBook(book)}`;
    look({ id: note.id, title: nameOf(note, { book }), where, changed: note.updatedAt, open: () => openBook(book.id, 'write', note.id) }, [note.text, note.book.summary, note.book.notes].join('\n'));
  }
  for (const entry of Object.values(entries)) {
    const book = live(entry.bookId);
    const words = book && wordsOf(entry);
    if (!book || !words) continue;
    look({ id: entry.id, title: words.title, where: `${words.kind} in ${displayBook(book)}`, changed: entry.createdAt, open: () => openBook(book.id, words.tab, entry.id) }, words.text);
  }
  return hits.sort((a, b) => b.score - a.score || b.changed - a.changed);
}
