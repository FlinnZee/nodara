import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from '../lib/backend';
import { plainText } from '../lib/text';
import { newEntity, newSource } from '../lib/book/model';
import { allLines, lineOf, linesOf } from '../lib/book/tree';
import { docFromText } from '../lib/text';
import type { RawRecord } from '../lib/types';

/** A backend that keeps records in memory and can be told to fail or to wait. */
const core = vi.hoisted(() => {
  const listener = { addEventListener: () => undefined };
  Object.assign(globalThis, {
    window: { ...listener, matchMedia: () => ({ matches: false, ...listener }) },
    document: { ...listener, documentElement: { dataset: {}, style: {} }, visibilityState: 'hidden' },
    localStorage: { getItem: () => null, setItem: () => undefined },
  });
  return {
    saved: [] as { id: string; payload: { title?: string; folderId?: string | null } }[],
    purged: [] as string[],
    locked: false,
    failing: false,
    answer: false,
    gate: null as Promise<void> | null,
    documents: [] as RawRecord[],
    folders: [] as RawRecord[],
    books: [] as RawRecord[],
    entries: [] as RawRecord[],
  };
});

vi.mock('../lib/backend', () => {
  const fake: Partial<Backend> = {
    workspaceLoad: async () => ({ documents: core.documents, folders: core.folders, books: core.books, entries: core.entries, damaged: [] }),
    recordSave: async (_kind, id, payload) => {
      if (core.gate) await core.gate;
      if (core.failing) throw 'Storage error: disk full';
      core.saved.push({ id, payload: payload as { title?: string } });
      return { revision: core.saved.length, createdAt: 1, updatedAt: 1 };
    },
    vaultLock: async () => void (core.locked = true),
    recordTrash: async () => 5,
    recordRestore: async () => undefined,
    versionSnapshot: async () => undefined,
    recordsPurge: async ({ documents = [], books = [], entries = [] }) => void core.purged.push(...documents, ...books, ...entries),
    folderPurge: async (id) => void core.purged.push(id),
    confirm: async () => core.answer,
  };
  return { backend: () => fake };
});

const { beforeSaving, finishFirst, isCovered, liveNotes, report, useStore } = await import('./store');
const books = await import('./books');
const { allBookFiles } = await import('./bookExport');
const { searchBooks } = await import('../features/books/find');
const store = () => useStore.getState();
const record = (id: string, payload: object): RawRecord => ({ id, revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, payload });

beforeEach(async () => {
  Object.assign(core, { saved: [], purged: [], locked: false, failing: false, answer: false, gate: null });
  core.documents = [record('a', { title: 'A', folderId: 'f' }), record('b', { title: 'B' })];
  core.folders = [record('f', { name: 'Drafts', parentId: null })];
  core.books = [];
  core.entries = [];
  useStore.setState({ phase: 'loading', draft: { title: '', text: '', tags: '' }, toast: null });
  await store().enterWorkspace();
});
afterEach(async () => {
  core.failing = false;
  await store().flush();
});

describe('saving', () => {
  it('says when an edit could not be saved, and saves it later', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    expect(await store().flush()).toBe(false);
    expect(store().saveState).toBe('error');
    core.failing = false;
    expect(await store().flush()).toBe(true);
    expect(store().saveState).toBe('saved');
    expect(core.saved.at(-1)?.payload.title).toBe('Edited');
  });

  it('waits for a save that is already on its way and lands the newest text last', async () => {
    let open = () => undefined as void;
    core.gate = new Promise((resolve) => (open = resolve));
    store().updateNote('a', { title: 'First' });
    const first = store().flush();
    // Long enough for the first save to have reached the backend.
    await new Promise((resolve) => setTimeout(resolve));
    store().updateNote('a', { title: 'Second' });
    const second = store().flush();
    core.gate = null;
    open();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(core.saved.map(({ payload }) => payload.title)).toEqual(['First', 'Second']);
  });

  it('takes the last keystrokes from an editor that holds them back', async () => {
    const release = beforeSaving(() => store().updateNote('a', { title: 'Typed just now' }));
    await store().flush();
    release();
    expect(core.saved.at(-1)?.payload.title).toBe('Typed just now');
  });
});

describe('locking', () => {
  it('keeps the vault open rather than lose an edit when nobody is there to ask', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    core.answer = true;
    await store().lock(true);
    expect([store().phase, core.locked]).toEqual(['ready', false]);
    expect(store().notes.a.title).toBe('Edited');
    expect(store().toast?.failed).toBe(true);
  });

  it('loses an edit only when told to', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    await store().lock();
    expect(store().phase).toBe('ready');
    core.answer = true;
    await store().lock();
    expect([store().phase, core.locked, Object.keys(store().notes)]).toEqual(['locked', true, []]);
  });

  it('takes no more input from the moment it starts to lock', async () => {
    let open = () => undefined as void;
    core.gate = new Promise((resolve) => (open = resolve));
    store().setSearchOpen(true);
    store().updateNote('a', { title: 'Last words' });
    const locked = store().lock();
    expect(isCovered(store())).toBe(true);
    expect(store().searchOpen).toBe(false);
    store().setCaptureOpen(true);
    expect(store().captureOpen).toBe(false);
    open();
    await locked;
    expect(core.saved.at(-1)?.payload.title).toBe('Last words');
    expect([store().phase, store().locking]).toEqual(['locked', false]);
  });

  it('waits for a backup or a new note that is still being written', async () => {
    let open = () => undefined as void;
    const written: string[] = [];
    const backup = new Promise<void>((resolve) => (open = resolve)).then(() => void written.push('backup'));
    void finishFirst(backup);
    const locked = store().lock().then(() => written.push('locked'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(core.locked).toBe(false);
    open();
    await locked;
    expect(written).toEqual(['backup', 'locked']);
  });

  it('does not wait for ever on work that failed', async () => {
    const failed = finishFirst(Promise.reject(new Error('disk full')));
    await expect(failed).rejects.toThrow();
    await store().lock();
    expect(core.locked).toBe(true);
  });

  it('files an unfinished capture in the inbox', async () => {
    store().setDraft({ text: 'Half a thought', tags: '#idea, later' });
    await store().lock();
    expect(store().phase).toBe('locked');
    expect(core.saved.at(-1)?.payload).toMatchObject({ inbox: true, tags: ['idea', 'later'] });
    expect(store().draft.text).toBe('');
  });
});

describe('the workspace', () => {
  it('keeps the words of a capture that could not be saved', async () => {
    store().setDraft({ text: 'Do not lose me' });
    core.failing = true;
    await expect(store().capture()).rejects.toBe('Storage error: disk full');
    expect(store().draft.text).toBe('Do not lose me');
  });

  it('starts one daily note however often it is asked', async () => {
    await Promise.all([store().openDay('2026-12-24'), store().openDay('2026-12-24')]);
    expect(Object.values(store().notes).filter((note) => note.daily === '2026-12-24')).toHaveLength(1);
  });

  it('adds a task to a daily note that is still being started', async () => {
    await Promise.all([store().addTask('Salt', null), store().addTask('Rope', '2026-12-24')]);
    const daily = Object.values(store().notes).filter((note) => note.daily);
    expect(daily.map((note) => plainText(note.doc))).toEqual(['Salt\nRope @2026-12-24']);
  });

  it('moves notes out of a folder before removing it, and keeps edits made meanwhile', async () => {
    const removing = store().deleteFolder('f');
    store().updateNote('a', { title: 'Edited meanwhile' });
    await removing;
    expect(store().notes.a).toMatchObject({ title: 'Edited meanwhile', folderId: null });
    await store().flush();
    expect(core.saved.at(-1)).toMatchObject({ id: 'a', payload: { title: 'Edited meanwhile', folderId: null } });
    expect(core.purged).toEqual(['f']);
  });

  it('leaves a folder alone when its notes could not be moved', async () => {
    core.failing = true;
    await expect(store().deleteFolder('f')).rejects.toThrow('the folder is still there');
    expect(store().folders).toHaveLength(1);
    expect(core.purged).toEqual([]);
  });

  it('deletes nothing while an edit is unsaved', async () => {
    store().updateNote('b', { title: 'Edited' });
    core.failing = true;
    await expect(store().purgeNotes(['a'])).rejects.toThrow('nothing was deleted');
    expect(Object.keys(store().notes)).toEqual(['a', 'b']);
    core.failing = false;
    await store().purgeNotes(['a']);
    expect(core.purged).toEqual(['a']);
    expect(Object.keys(store().notes)).toEqual(['b']);
  });

  it('shows what went wrong with something nothing waits for', async () => {
    report(Promise.reject('Storage error: disk full'));
    await Promise.resolve();
    await Promise.resolve();
    expect(store().toast).toEqual({ message: 'Storage error: disk full', failed: true });
  });
});

describe('books', () => {
  const labels = (id: string) =>
    linesOf('manuscript', store().books[id].tree.manuscript).map((line) => `${'-'.repeat(line.depth)}${store().notes[line.id].title || store().notes[line.id].book?.kind}`);
  const textOf = (text: string) => ({ doc: docFromText(text) });

  it('starts a book from its template and keeps its pages out of the notes', async () => {
    const { id } = await books.createBook({ title: 'The Salt Road', kind: 'novel' }, 'parts');
    expect(labels(id).slice(0, 4)).toEqual(['Part One', '-chapter', '--scene', '--scene']);
    expect(liveNotes(store().notes).map((note) => note.title).sort()).toEqual(['A', 'B']);
    await store().flush();
    const last = core.saved.findLast((save) => save.id === id)!.payload as { tree: { front: unknown[] } };
    expect(last.tree.front).toHaveLength(3);
  });

  it('adds a chapter after the open one and a scene inside it', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'empty');
    const add = async (kind: 'part' | 'chapter' | 'scene', title: string, near: string | null) => {
      const { book, items } = books.dataOf(store().books[id], store().notes, store().entries);
      return books.addItem(id, kind, books.placeFor(book, items, kind, near), { title });
    };
    const first = await add('chapter', 'One', null);
    await add('chapter', 'Three', first);
    const scene = await add('scene', 'Scene', first);
    await add('chapter', 'Two', scene);
    await add('scene', 'Next scene', scene);
    await add('part', 'Part', scene);
    expect(labels(id)).toEqual(['One', '-Scene', '-Next scene', 'Part', 'Two', 'Three']);
  });

  it('counts the words of the manuscript by day, and a session only for typing', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'chapters');
    const [first, second] = store().books[id].tree.manuscript.map((branch) => branch.id);
    store().updateNote(first, textOf('one two three [@key, p. 2]'));
    store().updateNote(second, textOf('four five'), true, false);
    const book = store().books[id];
    expect(Object.values(book.totals)).toEqual([5]);
    expect(book.sessions.map((session) => session.words)).toEqual([3]);
    books.setAside(id, first, true);
    expect(Object.values(store().books[id].totals)).toEqual([2]);
  });

  it('deletes a chapter with its scenes and puts them back where they were', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'parts');
    const before = labels(id);
    const chapter = store().books[id].tree.manuscript[1].children[0].id;
    await books.trashItem(id, chapter);
    expect(labels(id)).toHaveLength(before.length - 3);
    expect(books.dataOf(store().books[id], store().notes, store().entries).deleted).toHaveLength(3);
    store().toast!.undo!();
    await vi.waitFor(() => expect(labels(id)).toEqual(before));
  });

  it('undoes a deletion after the book has changed, without losing or doubling anything', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'parts');
    const placed = () => allLines(store().books[id].tree).map((line) => line.id);
    const all = placed().sort();
    const chapter = store().books[id].tree.manuscript[0].children[0];
    const scene = chapter.children[1].id;

    await books.trashItem(id, scene);
    const undo = store().toast!.undo!;
    books.setAside(id, chapter.id, true);
    undo();
    await vi.waitFor(() => expect(placed().sort()).toEqual(all));
    expect(lineOf(store().books[id].tree, scene)).toMatchObject({ section: 'aside', parentId: chapter.id, index: 1 });

    await books.trashItem(id, chapter.id);
    const undoAll = store().toast!.undo!;
    const { items, deleted } = books.dataOf(store().books[id], store().notes, store().entries);
    expect(items[scene]).toBeUndefined();
    await books.restoreItem(deleted.find((item) => item.id === scene)!);
    await books.restoreItem(deleted.find((item) => item.id === chapter.id)!);
    undoAll();
    await vi.waitFor(() => expect(placed().sort()).toEqual(all));
  });

  it('keeps what a chapter knows of its book while the book cannot be read', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'empty');
    const chapter = await books.addItem(id, 'chapter', { section: 'manuscript', parentId: null, index: 0 });
    const kept = { ...store().notes[chapter].book!, summary: 'She finds the ledger.' };
    core.documents = [{ id: chapter, revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, payload: { title: 'One', doc: null, tags: [], folderId: null, favorite: false, inbox: false, book: kept } }];
    await store().enterWorkspace();
    expect(store().notes[chapter].book).toBeUndefined();
    store().updateNote(chapter, { favorite: true });
    await store().flush();
    expect(core.saved.findLast((save) => save.id === chapter)?.payload).toMatchObject({ favorite: true, book: kept });
  });

  it('copies a chapter with its scenes and shares no ids', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'parts');
    const chapter = store().books[id].tree.manuscript[0].children[0].id;
    await books.duplicateItem(id, chapter);
    const lines = linesOf('manuscript', store().books[id].tree.manuscript);
    expect(labels(id).slice(0, 8)).toEqual(['Part One', '-chapter', '--scene', '--scene', '-Untitled (copy)', '--scene', '--scene', '-chapter']);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });

  it('deletes a book with everything that belongs to it and nothing else', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'empty');
    const other = await books.createBook({ kind: 'custom' }, 'empty');
    const source = await books.addEntry(id, newSource('one'));
    await books.trashBook(id);
    await books.purgeBook(id);
    expect(core.purged).toContain(id);
    expect(core.purged).toContain(source.id);
    expect(core.purged).toHaveLength(3);
    expect(Object.keys(store().books)).toEqual([other.id]);
    expect(store().notes.a).toBeDefined();
  });

  it('gives a source another key everywhere it is cited', async () => {
    const { id } = await books.createBook({ kind: 'custom' }, 'empty');
    const place = { section: 'manuscript', parentId: null, index: 0 } as const;
    const chapter = await books.addItem(id, 'chapter', place, { title: 'One' });
    store().updateNote(chapter, { doc: docFromText('As [@harrow1911, p. 4] and [@other; @Harrow1911] say, but not [@harrow].') });
    const source = await books.addEntry(id, newSource('harrow1911'));
    books.changeSourceKey(books.dataOf(store().books[id], store().notes, store().entries), source, 'survey');
    expect(store().notes[chapter].text).toBe('As [@survey, p. 4] and [@other; @survey] say, but not [@harrow].');
    expect(store().entries[source.id]).toMatchObject({ key: 'survey' });
  });

  it('names the pages of a Sinhala book in Sinhala', async () => {
    const { id } = await books.createBook({ kind: 'novel', language: 'si' }, 'parts');
    expect(labels(id)[0]).toBe('පළමු කොටස');
    const page = await books.addItem(id, 'page', { section: 'front', parentId: null, index: 0 }, { role: 'contents' });
    expect(store().notes[page].title).toBe('පටුන');
  });

  it('finds chapters, people and sources, and leaves deleted books out', async () => {
    const { id } = await books.createBook({ title: 'The Salt Road', kind: 'novel' }, 'empty');
    const chapter = await books.addItem(id, 'chapter', { section: 'manuscript', parentId: null, index: 0 }, { title: 'The gate' });
    store().updateNote(chapter, { doc: docFromText('The ledger lay under the blankets.') });
    await books.addEntry(id, { ...newEntity('person', 'red'), name: 'Brother Anselm', role: 'Keeps the ledger' });
    await books.addEntry(id, { ...newSource('ledger1702'), title: 'Ledger of the southern road' });
    const find = (query: string) => searchBooks(store().books, store().notes, store().entries, query).map((hit) => [hit.title, hit.where]);
    expect(find('ledger')).toEqual([
      ['Ledger of the southern road', 'Source in The Salt Road'],
      expect.anything(),
      expect.anything(),
    ]);
    expect(find('blankets')).toEqual([['The gate', 'Chapter in The Salt Road']]);
    expect(find('ledger tag:novel')).toEqual([]);
    await books.trashBook(id);
    expect(find('ledger')).toEqual([]);
  });

  it('writes a book out as files that follow the binder', async () => {
    const { id } = await books.createBook({ title: 'Salt: a history', kind: 'nonfiction' }, 'empty');
    const at = { section: 'manuscript', parentId: null, index: 0 } as const;
    const chapter = await books.addItem(id, 'chapter', at, { title: 'What is it?' });
    await books.addItem(id, 'scene', { ...at, parentId: chapter }, { title: 'Water' });
    store().updateNote(chapter, { doc: docFromText('Salt.') });
    await books.addEntry(id, { ...newSource('harrow1911'), title: 'The Salt Gates' });
    const files = allBookFiles('out', { names: new Map(), missing: 0 });
    expect(files.map((file) => file.path)).toEqual([
      'out/Books/Salt a history/1 Front matter/1 Title page.md',
      'out/Books/Salt a history/2 Manuscript/1 What is it.md',
      'out/Books/Salt a history/2 Manuscript/1 What is it/1 Water.md',
      'out/Books/Salt a history/Sources.md',
      'out/Books/Salt a history/book.json',
    ]);
    expect(files[1].content).toContain('title: "What is it?"');
    expect(files[1].content).toMatch(/Salt\.\n$/);
    expect(JSON.parse(files[4].content!)).toMatchObject({ format: 'nodara-book', title: 'Salt: a history', entries: [{ key: 'harrow1911' }] });
  });

  it('shows a chapter among the notes when its book cannot be read', async () => {
    core.documents = [record('c', { title: 'Lost chapter', book: { bookId: 'gone', kind: 'chapter' } })];
    await store().enterWorkspace();
    expect(liveNotes(store().notes).map((note) => note.title)).toEqual(['Lost chapter']);
  });
});
