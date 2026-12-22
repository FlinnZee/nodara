import type { JSONContent } from '@tiptap/react';
import { useMemo } from 'react';
import { backend } from '../lib/backend';
import { MARKS, parseCitation } from '../lib/book/cite';
import {
  bookPayload,
  displayBook,
  isItem,
  itemInfo,
  KINDS,
  ROLE_LABEL,
  titleIn,
  TEMPLATES,
  toBook,
  type Book,
  type BookItem,
  type BookPayload,
  type Branch,
  type Draft,
  type Entity,
  type Entry,
  type EntryBody,
  type ItemInfo,
  type ItemKind,
  type PageRole,
  type Section,
  type Seed,
  type Source,
  type StoryEvent,
  type TemplateId,
  type Tree,
} from '../lib/book/model';
import { homeOf, insertBranch, lineOf, linesOf, moveBranch, reconcile, removeBranch, within, type Place } from '../lib/book/tree';
import { displayTitle, messageOf, newId, plural } from '../lib/text';
import type { BookTab, Note } from '../lib/types';
import { changeBook, countWriting, finishFirst, forget, report, schedule, useStore } from './store';

const state = () => useStore.getState();
const UNSAVED = 'Your last changes could not be saved, so nothing was deleted.';

/* What a screen needs to know about one book */

export interface BookData {
  book: Book;
  /** Every item that is not deleted, by id. */
  items: Record<string, BookItem>;
  deleted: BookItem[];
  entities: Entry<Entity>[];
  events: Entry<StoryEvent>[];
  sources: Entry<Source>[];
  drafts: Entry<Draft>[];
}

export function dataOf(book: Book, notes: Record<string, Note>, entries: Record<string, Entry>): BookData {
  const all = Object.values(notes)
    .filter(isItem)
    .filter((item) => item.book.bookId === book.id);
  const own = Object.values(entries)
    .filter((entry) => entry.bookId === book.id)
    .sort((a, b) => a.createdAt - b.createdAt);
  const ofType = <K extends EntryBody['type']>(type: K) =>
    own.filter((entry): entry is Extract<Entry, { type: K }> => entry.type === type);
  return {
    book,
    items: Object.fromEntries(all.filter((item) => item.deletedAt === null).map((item) => [item.id, item])),
    deleted: all.filter((item) => item.deletedAt !== null).sort((a, b) => b.deletedAt! - a.deletedAt!),
    entities: ofType('entity').sort((a, b) => a.name.localeCompare(b.name)),
    events: ofType('event').sort((a, b) => a.order - b.order),
    sources: ofType('source'),
    drafts: ofType('draft'),
  };
}

export function useBook(id: string): BookData | null {
  const book = useStore((store) => store.books[id]);
  const notes = useStore((store) => store.notes);
  const entries = useStore((store) => store.entries);
  return useMemo(() => (book ? dataOf(book, notes, entries) : null), [book, notes, entries]);
}

/** When anything in a book was last changed. */
export function lastChange(book: Book, notes: Record<string, Note>): number {
  return Object.values(notes).reduce((latest, note) => (note.book?.bookId === book.id ? Math.max(latest, note.updatedAt) : latest), book.updatedAt);
}

export function openBook(id: string, tab: BookTab = 'write', itemId?: string): void {
  const { view, selectedId } = state();
  // Going from one tab to another keeps the chapter that is open.
  const same = view.kind === 'book' && view.id === id;
  useStore.setState({
    view: { kind: 'book', id, tab },
    selectedId: itemId ?? (same ? selectedId : null),
    besideId: null,
    focused: false,
    searchOpen: false,
  });
}

/* Books */

export async function createBook(fields: Partial<BookPayload>, template: TemplateId): Promise<Book> {
  const id = newId();
  const setup = KINDS[fields.kind ?? 'custom'];
  const now = Date.now();
  const blank = toBook({ id, revision: 0, createdAt: now, updatedAt: now, deletedAt: null, payload: fields });
  const book: Book = { ...blank, layout: { ...blank.layout, ...setup.layout, margins: setup.layout.margins ?? blank.layout.margins } };
  const make = async () => {
    // The book goes first: a chapter saved without one would turn up among the notes.
    const meta = await backend().recordSave('book', id, bookPayload(book), true);
    const plant = async (seeds: Seed[], onto: Tree, parentId: string | null): Promise<Tree> => {
      let tree = onto;
      for (const seed of seeds) {
        const { id: itemId } = await state().createNote({ title: titleIn(book.language, seed.title), book: itemInfo(id, seed.kind, seed.role) });
        const siblings = parentId === null ? tree[seed.section] : lineOf(tree, parentId)!.children;
        tree = insertBranch(tree, { id: itemId, children: [] }, { section: seed.section, parentId, index: siblings.length });
        tree = await plant(seed.children ?? [], tree, itemId);
      }
      return tree;
    };
    useStore.setState((store) => ({ books: { ...store.books, [id]: { ...book, ...meta } } }));
    const tree = await plant(TEMPLATES[template].seeds(), book.tree, null);
    changeBook(id, () => ({ tree }));
  };
  await finishFirst(make());
  return state().books[id];
}

export async function trashBook(id: string): Promise<void> {
  if (!(await state().flush())) throw new Error(UNSAVED);
  const deletedAt = await backend().recordTrash('book', id);
  const { books, view } = state();
  useStore.setState({ books: { ...books, [id]: { ...books[id], deletedAt } } });
  if (view.kind === 'book' && view.id === id) state().go({ kind: 'books' });
  state().showToast({ message: `“${displayBook(books[id])}” deleted.`, undo: () => report(restoreBook(id)) });
}

export async function restoreBook(id: string): Promise<void> {
  await backend().recordRestore('book', id);
  useStore.setState((store) => ({ books: { ...store.books, [id]: { ...store.books[id], deletedAt: null } } }));
}

const without = <T>(records: Record<string, T>, gone: Set<string>): Record<string, T> =>
  Object.fromEntries(Object.entries(records).filter(([id]) => !gone.has(id)));

async function purge(records: { documents?: string[]; books?: string[]; entries?: string[] }): Promise<void> {
  // The vault decides which images are still in use from what is saved, so save first.
  if (!(await state().flush())) throw new Error(UNSAVED);
  await backend().recordsPurge(records);
  const gone = new Set([...(records.documents ?? []), ...(records.books ?? []), ...(records.entries ?? [])]);
  forget(gone);
  useStore.setState((store) => ({
    notes: without(store.notes, gone),
    books: without(store.books, gone),
    entries: without(store.entries, gone),
    selectedId: store.selectedId && gone.has(store.selectedId) ? null : store.selectedId,
  }));
}

/** Deletes a book for good, with its text, its people and places, its sources and its drafts. */
export function purgeBook(id: string): Promise<void> {
  const { notes, entries } = state();
  return purge({
    documents: Object.values(notes).filter((note) => note.book?.bookId === id).map((note) => note.id),
    entries: Object.values(entries).filter((entry) => entry.bookId === id).map((entry) => entry.id),
    books: [id],
  });
}

/* The binder */

/** Where a new item of this kind goes when it is added next to, or inside, what is open. */
export function placeFor(book: Book, items: Record<string, BookItem>, kind: ItemKind, near: string | null, role?: PageRole): Place {
  const section = homeOf({ book: itemInfo(book.id, kind, role) });
  const end: Place = { section, parentId: null, index: book.tree[section].length };
  const line = near ? lineOf(book.tree, near) : undefined;
  if (!line || line.section !== section || section !== 'manuscript') {
    if (kind !== 'scene') return end;
    // A scene without a chapter open goes into the last one.
    const last = linesOf('manuscript', book.tree.manuscript).filter(({ id }) => items[id]?.book.kind === 'chapter').at(-1);
    return last ? { section, parentId: last.id, index: last.children.length } : end;
  }
  const rank: Record<ItemKind, number> = { part: 0, chapter: 1, scene: 2, page: 2, note: 2 };
  // Go up to the first item that can hold the new one, and add it at the end or after where we came from.
  for (let at: typeof line | undefined = line, from = line; at; from = at, at = at.parentId ? lineOf(book.tree, at.parentId) : undefined) {
    if (rank[items[at.id]?.book.kind ?? 'scene'] < rank[kind]) {
      return { section, parentId: at.id, index: from === at ? at.children.length : from.index + 1 };
    }
    if (at.parentId === null) return { section, parentId: null, index: at.index + 1 };
  }
  return end;
}

export async function addItem(bookId: string, kind: ItemKind, place: Place, seed: { title?: string; role?: PageRole } = {}): Promise<string> {
  const title = seed.title ?? (seed.role ? titleIn(state().books[bookId].language, ROLE_LABEL[seed.role]) : '');
  const { id } = await state().createNote({ title, book: itemInfo(bookId, kind, seed.role) });
  changeBook(bookId, (book) => ({ tree: insertBranch(book.tree, { id, children: [] }, place) }));
  return id;
}

export function updateItem(id: string, patch: Partial<ItemInfo>, touch = true): void {
  const info = state().notes[id]?.book;
  if (info) state().updateNote(id, { book: { ...info, ...patch } }, touch);
}

export function moveItem(bookId: string, id: string, place: Place): void {
  changeBook(bookId, (book) => ({ tree: moveBranch(book.tree, id, place) }));
  countWriting(bookId, false);
}

/** Takes an item out of the book without deleting it, or brings it back. */
export function setAside(bookId: string, id: string, aside: boolean): void {
  const { books, notes } = state();
  const item = notes[id];
  if (!item || !isItem(item)) return;
  const section: Section = aside ? 'aside' : homeOf(item);
  moveItem(bookId, id, { section, parentId: null, index: books[bookId].tree[section].length });
}

/** Copies an item with everything below it, and puts the copy after it. */
export async function duplicateItem(bookId: string, id: string): Promise<string> {
  const { tree } = state().books[bookId];
  const line = lineOf(tree, id);
  if (!line) return id;
  const copy = async (branchId: string, top: boolean): Promise<Branch> => {
    const source = state().notes[branchId];
    const title = top ? `${displayTitle(source)} (copy)` : source.title;
    const made = await state().createNote({ title, doc: source.doc, book: { ...source.book! } });
    const children: Branch[] = [];
    for (const child of lineOf(tree, branchId)?.children ?? []) children.push(await copy(child.id, false));
    return { id: made.id, children };
  };
  const branch = await finishFirst(copy(id, true));
  changeBook(bookId, (book) => {
    const now = lineOf(book.tree, id) ?? line;
    return { tree: insertBranch(book.tree, branch, { section: now.section, parentId: now.parentId, index: now.index + 1 }) };
  });
  countWriting(bookId, false);
  return branch.id;
}

export async function trashItem(bookId: string, id: string): Promise<void> {
  const book = state().books[bookId];
  const line = lineOf(book.tree, id);
  if (!line) return;
  const ids = within({ id, children: line.children });
  if (!(await state().flush())) throw new Error(UNSAVED);
  const deletedAt = new Map<string, number>();
  for (const one of ids) deletedAt.set(one, await backend().recordTrash('document', one));
  useStore.setState((store) => ({
    notes: { ...store.notes, ...Object.fromEntries(ids.map((one) => [one, { ...store.notes[one], deletedAt: deletedAt.get(one)! }])) },
    selectedId: store.selectedId && ids.includes(store.selectedId) ? null : store.selectedId,
  }));
  changeBook(bookId, (now) => ({ tree: removeBranch(now.tree, id).tree }));
  countWriting(bookId, false);
  const undo = async () => {
    await revive(ids);
    // Back to where it was, or to the end when what held it is gone too. The book may have changed
    // since: what held it can be in another section, and some of it can be back already.
    changeBook(bookId, (now) => {
      const holder = line.parentId === null ? undefined : lineOf(now.tree, line.parentId);
      const gone = line.parentId !== null && !holder;
      const place = gone
        ? { section: line.section, parentId: null, index: now.tree[line.section].length }
        : { section: holder?.section ?? line.section, parentId: line.parentId, index: line.index };
      const back = lineOf(now.tree, id) ? now.tree : insertBranch(now.tree, { id, children: line.children }, place);
      return { tree: reconcile(back, itemsOf(now)) };
    });
    countWriting(bookId, false);
  };
  state().showToast({ message: `${ids.length > 1 ? plural(ids.length, 'item') : 'Item'} deleted.`, undo: () => report(undo()) });
}

/** The items of a book that are not deleted. */
const itemsOf = (book: Book): BookItem[] => Object.values(dataOf(book, state().notes, {}).items);

async function revive(ids: string[]): Promise<void> {
  for (const id of ids) await backend().recordRestore('document', id);
  useStore.setState((store) => ({
    notes: { ...store.notes, ...Object.fromEntries(ids.map((id) => [id, { ...store.notes[id], deletedAt: null }])) },
  }));
}

/** Brings a deleted item back, at the end of the section it belongs to. */
export async function restoreItem(item: BookItem): Promise<void> {
  await revive([item.id]);
  changeBook(item.book.bookId, (book) => ({ tree: reconcile(book.tree, itemsOf(book)) }));
  countWriting(item.book.bookId, false);
}

export function purgeItems(ids: string[]): Promise<void> {
  const drafts = Object.values(state().entries).filter((entry) => entry.type === 'draft' && ids.includes(entry.itemId));
  return purge({ documents: ids, entries: drafts.map((draft) => draft.id) });
}

/* People, places, events, sources and drafts */

export async function addEntry<T extends EntryBody>(bookId: string, body: T): Promise<Entry<T>> {
  const id = newId();
  const meta = await finishFirst(backend().recordSave('entry', id, { ...body, bookId }, true));
  const entry: Entry<T> = { ...body, id, bookId, createdAt: meta.createdAt };
  useStore.setState((store) => (store.phase === 'ready' ? { entries: { ...store.entries, [id]: entry as Entry } } : {}));
  return entry;
}

export function updateEntry<T extends EntryBody>(id: string, patch: Partial<T>): void {
  const { entries, phase } = state();
  if (phase !== 'ready' || !entries[id]) return;
  useStore.setState({ entries: { ...entries, [id]: { ...entries[id], ...patch } as Entry } });
  schedule('entry', id, true);
}

/** Gives a source another key, in its own record and in every place that cites it. */
export function changeSourceKey(data: Pick<BookData, 'items'>, source: Entry<Source>, key: string): void {
  const was = source.key.toLowerCase();
  const renamed = (value: string) =>
    value.replace(MARKS, (whole, inside?: string) => {
      if (inside === undefined || !parseCitation(inside).some((one) => one.key.toLowerCase() === was)) return whole;
      return `[@${parseCitation(inside).map(({ key: old, at }) => (old.toLowerCase() === was ? key : old) + (at && `, ${at}`)).join('; @')}]`;
    });
  const change = (node: JSONContent): JSONContent => ({
    ...node,
    ...(node.text ? { text: renamed(node.text) } : {}),
    ...(node.content ? { content: node.content.map(change) } : {}),
  });
  for (const item of Object.values(data.items)) {
    if (item.text !== renamed(item.text)) state().updateNote(item.id, { doc: change(item.doc) }, true, false);
  }
  updateEntry<Source>(source.id, { key });
}

/** Deletes an entry for good, after asking. True when it is gone. */
export async function deleteEntry(id: string, name: string): Promise<boolean> {
  const sure = await backend().confirm(`Delete “${name}”? This cannot be undone.`, 'Delete');
  if (sure) await purge({ entries: [id] });
  return sure;
}

/* Drafts */

export async function keepDraft(item: BookItem, name: string): Promise<void> {
  await addEntry<Draft>(item.book.bookId, { type: 'draft', itemId: item.id, name, title: item.title, doc: item.doc });
}

/** Puts a draft in place of the text, which is kept as an earlier version first. */
export async function takeDraft(item: BookItem, draft: Entry<Draft>): Promise<void> {
  if (!(await state().flush())) throw new Error('Your last changes could not be saved, so the text stays as it is.');
  await backend().versionSnapshot(item.id);
  state().updateNote(item.id, { title: draft.title, doc: draft.doc }, true, false);
  state().showToast({ message: `“${draft.name}” is now the text. The one before is under earlier versions.` });
}

/** Runs something and gives back what went wrong, in words. */
export const attempt = (work: Promise<unknown>): Promise<string> => work.then(() => '', messageOf);
