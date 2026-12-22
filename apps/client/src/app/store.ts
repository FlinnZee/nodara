import { create } from 'zustand';
import { backend } from '../lib/backend';
import { bookPayload, entryPayload, isItem, itemInfo, toBook, toEntry, type Book, type Entry, type ItemInfo } from '../lib/book/model';
import { manuscriptWords, recordWriting } from '../lib/book/progress';
import { reconcile } from '../lib/book/tree';
import { folderHue, HUES, type Hue } from '../lib/colour';
import { forgetImages } from '../lib/images';
import { morph } from '../lib/motion';
import type { Typing } from '../lib/sinhala';
import { appendTask, setTaskDone, setTaskDue, type Task } from '../lib/tasks';
import { dateOf, dayKey, docFromText, emptyDoc, longDate, messageOf, newId, plainText } from '../lib/text';
import type {
  AutoLock,
  Density,
  EditorWidth,
  Face,
  Folder,
  FolderPayload,
  GraphMode,
  Note,
  NotePayload,
  NoteVersion,
  Palette,
  RawRecord,
  RecordKind,
  Theme,
  View,
} from '../lib/types';

export type SortOrder = 'updated' | 'created' | 'title';
type Phase = 'loading' | 'setup' | 'locked' | 'ready';
type SaveState = 'saved' | 'saving' | 'error';

export interface Prefs {
  theme: Theme;
  palette: Palette;
  face: Face;
  density: Density;
  editorWidth: EditorWidth;
  inspector: boolean;
  /** The two panels beside a book's text: its items, and what is known about the open one. */
  binder: boolean;
  itemDetails: boolean;
  sort: SortOrder;
  graphMode: GraphMode;
  autoLock: AutoLock;
  /** Whether Nodara looks for new versions, and installs them, by itself. */
  updates: boolean;
  /** What the keyboard writes. */
  typing: Typing;
  /** The way of typing Sinhala used last, which Ctrl Space goes back to. */
  sinhala: Exclude<Typing, 'english'>;
  /** On the Wijesekara layout: whether ෙ is typed ahead of its letter or after it. */
  kombuva: 'before' | 'after';
}

export interface Toast {
  message: string;
  noteId?: string;
  undo?(): void;
  /** Stays longer, because something did not happen. */
  failed?: boolean;
}

/** A thought being typed. Home and quick capture share it, so closing either one loses nothing. */
interface Draft {
  title: string;
  text: string;
  /** As typed: words parted by spaces or commas. */
  tags: string;
}

export interface State {
  phase: Phase;
  /** Every document: the notes, and the chapters, scenes and pages of the books. */
  notes: Record<string, Note>;
  folders: Folder[];
  books: Record<string, Book>;
  /** The people, places, events, sources and drafts of every book. */
  entries: Record<string, Entry>;
  damaged: string[];
  view: View;
  selectedId: string | null;
  /** A second note open beside the selected one. */
  besideId: string | null;
  /** Hides everything but the note. */
  focused: boolean;
  /** The last edits are being saved before the vault locks. */
  locking: boolean;
  /** The recovery key is on screen, and nothing says yet that it was copied or stored. */
  unkeptKey: boolean;
  captureOpen: boolean;
  searchOpen: boolean;
  tourOpen: boolean;
  /** The chart of Sinhala keys, kept on screen while writing. */
  keysOpen: boolean;
  draft: Draft;
  /** The local day as YYYY-MM-DD, kept right across midnight. */
  today: string;
  saveState: SaveState;
  toast: Toast | null;
  prefs: Prefs;

  boot(): Promise<void>;
  enterWorkspace(): Promise<void>;
  /** Locks once everything is saved. `away` is for when nobody is there to answer a question. */
  lock(away?: boolean): Promise<void>;
  /** Saves every edit now. False when one could not be saved; it stays queued. */
  flush(): Promise<boolean>;
  /** Like `flush`, and files an unfinished capture in the inbox. For when the notes are about to go. */
  settle(): Promise<boolean>;
  go(view: View): void;
  select(id: string | null): void;
  openNote(id: string): void;
  openBeside(id: string | null): void;
  setFocused(focused: boolean): void;
  createNote(seed?: Partial<NotePayload>): Promise<Note>;
  /** `writing`: somebody is typing this, which counts towards a book's writing sessions. */
  updateNote(id: string, patch: Partial<NotePayload>, touch?: boolean, writing?: boolean): void;
  trashNote(id: string): Promise<void>;
  restoreNote(id: string): Promise<void>;
  /** Deletes notes for good, with their versions and the images no other note shows. */
  purgeNotes(ids: string[]): Promise<void>;
  createFolder(name: string, parentId: string | null): Promise<Folder>;
  updateFolder(id: string, patch: { name?: string; colour?: Hue }): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  /** Opens the daily note for a day, starting it when there is none. */
  openDay(day: string): Promise<void>;
  versions(id: string): Promise<NoteVersion[]>;
  restoreVersion(id: string, version: NoteVersion): Promise<void>;
  /** Adds a checklist item to today's daily note. */
  addTask(text: string, due: string | null): Promise<void>;
  finishTask(task: Task, done: boolean): void;
  moveTask(task: Task, due: string | null): void;
  setDraft(patch: Partial<Draft>): void;
  /** Files the draft in the inbox. */
  capture(): Promise<void>;
  setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void;
  setTyping(typing: Typing): void;
  setKeysOpen(open: boolean): void;
  setCaptureOpen(open: boolean): void;
  setSearchOpen(open: boolean): void;
  setTourOpen(open: boolean): void;
  showToast(toast: Toast | null): void;
}

const SAVE_DELAY_MS = 500;
const RETRY_DELAY_MS = 5000;
const TOAST_MS = 4000;
const FAILURE_TOAST_MS = 9000;
const DAY_CHECK_MS = 30_000;
/** Waits shorter than this need no explanation. */
const NOTICE_DELAY_MS = 600;
const NO_DRAFT: Draft = { title: '', text: '', tags: '' };
const UNSAVED = 'Your last changes could not be saved';

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(`nodara.${key}`);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export const GRAPH_MODES: readonly GraphMode[] = ['galaxy', 'network', 'clusters', 'radial', 'mindmap', 'timeline'];

function loadPrefs(): Prefs {
  return {
    theme: readPref('theme', ['system', 'light', 'dark'], 'system'),
    palette: readPref('palette', ['marine', 'bordeaux', 'cobalt', 'saffron', 'mist'], 'marine'),
    face: readPref('face', ['sans', 'book', 'mono'], 'sans'),
    density: readPref('density', ['comfortable', 'compact'], 'comfortable'),
    editorWidth: readPref('editorWidth', ['narrow', 'medium', 'wide'], 'medium'),
    inspector: readPref('inspector', ['true', 'false'], 'false') === 'true',
    binder: readPref('binder', ['true', 'false'], 'true') === 'true',
    itemDetails: readPref('itemDetails', ['true', 'false'], 'true') === 'true',
    sort: readPref('sort', ['updated', 'created', 'title'], 'updated'),
    graphMode: readPref('graphMode', GRAPH_MODES, 'galaxy'),
    autoLock: readPref('autoLock', ['never', '5', '15', '60'], 'never'),
    updates: readPref('updates', ['true', 'false'], 'true') === 'true',
    typing: readPref('typing', ['english', 'phonetic', 'wijesekara'], 'english'),
    sinhala: readPref('sinhala', ['phonetic', 'wijesekara'], 'phonetic'),
    kombuva: readPref('kombuva', ['before', 'after'], 'before'),
  };
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function applyAppearance(prefs: Prefs): void {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && systemDark.matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.density = prefs.density;
  root.dataset.palette = prefs.palette;
  root.dataset.face = prefs.face;
}

function toPayload(note: Note): NotePayload {
  const { title, doc, tags, folderId, favorite, inbox, daily, book = note.lostBook } = note;
  return { title, doc, tags, folderId, favorite, inbox, ...(daily ? { daily } : {}), ...(book ? { book } : {}) };
}

function toNote(record: RawRecord): Note {
  const payload = (record.payload ?? {}) as Partial<NotePayload>;
  const doc = payload.doc?.type === 'doc' ? payload.doc : emptyDoc();
  return {
    id: record.id,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
    title: typeof payload.title === 'string' ? payload.title : '',
    doc,
    tags: Array.isArray(payload.tags) ? payload.tags.filter((tag) => typeof tag === 'string') : [],
    folderId: typeof payload.folderId === 'string' ? payload.folderId : null,
    favorite: payload.favorite === true,
    inbox: payload.inbox === true,
    daily: typeof payload.daily === 'string' ? payload.daily : undefined,
    book: typeof payload.book?.bookId === 'string' ? toItemInfo(payload.book) : undefined,
    text: plainText(doc),
  };
}

const toItemInfo = (stored: ItemInfo): ItemInfo => ({ ...itemInfo(stored.bookId, stored.kind ?? 'chapter'), ...stored });

function toFolder(record: RawRecord): Folder {
  const payload = (record.payload ?? {}) as Partial<FolderPayload>;
  return {
    id: record.id,
    createdAt: record.createdAt,
    name: typeof payload.name === 'string' ? payload.name : 'Untitled folder',
    parentId: typeof payload.parentId === 'string' ? payload.parentId : null,
    ...(payload.colour ? { colour: payload.colour } : {}),
  };
}

const folderPayload = ({ name, parentId, colour }: Folder): FolderPayload => ({
  name,
  parentId,
  ...(colour ? { colour } : {}),
});

/** Whether something is laid over the workspace, which then takes no keys or clicks. */
export const isCovered = (state: State): boolean =>
  state.locking || state.captureOpen || state.searchOpen || state.tourOpen;

export const isWritten = (draft: Draft): boolean => draft.title.trim() !== '' || draft.text.trim() !== '';

interface Pending {
  kind: RecordKind;
  timer: ReturnType<typeof setTimeout>;
  /** Whether the save should move `updatedAt`. */
  touch: boolean;
  failed: boolean;
}
/** Records with unsaved edits, by id. */
const pending = new Map<string, Pending>();
/** The last save started for each record. True when it reached the disk. */
const saving = new Map<string, Promise<boolean>>();
/** Daily notes being started, by day. */
const starting = new Map<string, Promise<Note>>();
const commits = new Set<() => void>();
/** Work besides saving edits that has to end before the vault locks or the window closes. */
const unfinished = new Set<Promise<unknown>>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Holds back locking and closing until this is done. Not for anything that waits for the person. */
export function finishFirst<T>(work: Promise<T>): Promise<T> {
  unfinished.add(work);
  const done = () => void unfinished.delete(work);
  work.then(done, done);
  return work;
}

/** Registers an editor that holds typing back for a moment, so it can hand it over before a save. */
export function beforeSaving(commit: () => void): () => void {
  commits.add(commit);
  return () => void commits.delete(commit);
}

function handOver(): void {
  for (const commit of commits) commit();
}

/** What the vault keeps of a record, or null when it is gone. */
function payloadOf(kind: RecordKind, id: string): unknown {
  const { notes, books, entries } = useStore.getState();
  if (kind === 'document') return notes[id] ? toPayload(notes[id]) : null;
  if (kind === 'book') return books[id] ? bookPayload(books[id]) : null;
  if (kind === 'entry') return entries[id] ? entryPayload(entries[id]) : null;
  // Folders are saved as they change, never through the queue.
  return null;
}

function progress(): SaveState {
  if ([...pending.values()].some((entry) => entry.failed)) return 'error';
  return pending.size ? 'saving' : 'saved';
}

async function save(id: string): Promise<boolean> {
  const entry = pending.get(id);
  if (!entry) return true;
  clearTimeout(entry.timer);
  pending.delete(id);
  const payload = payloadOf(entry.kind, id);
  if (payload === null) return true;
  try {
    const meta = await backend().recordSave(entry.kind, id, payload, entry.touch);
    useStore.setState((state) => {
      const current = state.notes[id];
      if (!current) return { saveState: progress() };
      return { notes: { ...state.notes, [id]: { ...current, revision: meta.revision } }, saveState: progress() };
    });
    return true;
  } catch {
    // Keep the edit queued; it is still safe in memory and is retried shortly.
    const newer = pending.get(id);
    if (newer) clearTimeout(newer.timer);
    pending.set(id, {
      kind: entry.kind,
      touch: entry.touch || newer?.touch === true,
      failed: true,
      timer: setTimeout(() => void persist(id), RETRY_DELAY_MS),
    });
    useStore.setState({ saveState: 'error' });
    return false;
  }
}

/** Saves a record's pending edit. One at a time for each, so an older state never lands on a newer one. */
export function persist(id: string): Promise<boolean> {
  const turn = (saving.get(id) ?? Promise.resolve(true)).then(() => save(id));
  saving.set(id, turn);
  void turn.then(() => saving.get(id) === turn && saving.delete(id));
  return turn;
}

/** Saves a record shortly, once it stops changing. */
export function schedule(kind: RecordKind, id: string, touch: boolean): void {
  const existing = pending.get(id);
  if (existing) clearTimeout(existing.timer);
  pending.set(id, {
    kind,
    touch: touch || existing?.touch === true,
    failed: false,
    timer: setTimeout(() => void persist(id), SAVE_DELAY_MS),
  });
  useStore.setState({ saveState: progress() });
}

/** Forgets the pending edits of records that are gone for good. */
export function forget(ids: Iterable<string>): void {
  for (const id of ids) {
    const entry = pending.get(id);
    if (entry) clearTimeout(entry.timer);
    pending.delete(id);
  }
  useStore.setState({ saveState: progress() });
}

/** Changes a book in memory and saves it shortly. */
export function changeBook(id: string, change: (book: Book) => Partial<Book>, touch = true): void {
  const { phase, books } = useStore.getState();
  if (phase !== 'ready' || !books[id]) return;
  const next = { ...books[id], ...change(books[id]), ...(touch ? { updatedAt: Date.now() } : {}) };
  useStore.setState({ books: { ...books, [id]: next } });
  schedule('book', id, touch);
}

/** Keeps the book's daily word counts right after its text or its order changed. */
export function countWriting(bookId: string, writing: boolean): void {
  const { books, notes, today } = useStore.getState();
  const book = books[bookId];
  if (!book) return;
  const change = recordWriting(book, manuscriptWords(book.tree, notes), today, Date.now(), writing);
  if (change) changeBook(bookId, () => change);
}

export const useStore = create<State>((set, get) => {
  // Something finishing after the vault was locked must not bring a note back into memory.
  const putNote = (note: Note) =>
    set((state) => (state.phase === 'ready' ? { notes: { ...state.notes, [note.id]: note } } : {}));

  /** The daily note for a day, started when there is none. Asking twice at once starts only one. */
  function daily(day: string): Promise<Note> {
    const existing = Object.values(get().notes).find((note) => note.daily === day && note.deletedAt === null);
    if (existing) return Promise.resolve(existing);
    const underway = starting.get(day);
    if (underway) return underway;
    const made = get().createNote({ title: longDate(dateOf(day)), daily: day });
    starting.set(day, made);
    const done = () => void starting.delete(day);
    made.then(done, done);
    return made;
  }

  return {
    phase: 'loading',
    notes: {},
    folders: [],
    books: {},
    entries: {},
    damaged: [],
    view: { kind: 'home' },
    selectedId: null,
    besideId: null,
    focused: false,
    locking: false,
    unkeptKey: false,
    captureOpen: false,
    searchOpen: false,
    tourOpen: false,
    keysOpen: false,
    draft: NO_DRAFT,
    today: dayKey(),
    saveState: 'saved',
    toast: null,
    prefs: loadPrefs(),

    async boot() {
      applyAppearance(get().prefs);
      const state = await backend().vaultState();
      if (state.unlocked) await get().enterWorkspace();
      else set({ phase: state.exists ? 'locked' : 'setup' });
    },

    async enterWorkspace() {
      const workspace = await backend().workspaceLoad();
      const notes: Record<string, Note> = {};
      const books: Record<string, Book> = {};
      for (const record of workspace.books) books[record.id] = toBook(record);
      for (const record of workspace.documents) {
        const note = toNote(record);
        // A chapter whose book cannot be read is shown among the notes, so its text is never out of sight.
        if (note.book && !books[note.book.bookId]) Object.assign(note, { lostBook: note.book, book: undefined });
        notes[record.id] = note;
      }
      const items = Object.values(notes).filter(isItem).filter((item) => item.deletedAt === null);
      for (const book of Object.values(books)) {
        book.tree = reconcile(book.tree, items.filter((item) => item.book.bookId === book.id));
      }
      const entries = workspace.entries.map(toEntry).filter((entry) => entry !== null);
      set({
        phase: 'ready',
        notes,
        books,
        entries: Object.fromEntries(entries.map((entry) => [entry.id, entry])),
        folders: workspace.folders.map(toFolder),
        damaged: workspace.damaged,
        view: { kind: 'home' },
        selectedId: null,
        besideId: null,
        focused: false,
        saveState: 'saved',
      });
    },

    async lock(away = false) {
      if (get().locking) return;
      // Anything typed from here on might miss the last save, so the workspace takes no more input.
      set({ locking: true, captureOpen: false, searchOpen: false, tourOpen: false });
      try {
        const lose = async () =>
          !away && (await backend().confirm(`${UNSAVED}. Lock the vault and lose them?`, 'Lock and lose them'));
        if (!(await get().settle()) && !(await lose())) {
          get().showToast({ message: `${UNSAVED}, so the vault stays open. Nodara keeps trying.`, failed: true });
          return;
        }
        await backend().vaultLock();
      } finally {
        set({ locking: false });
      }
      for (const { timer } of pending.values()) clearTimeout(timer);
      pending.clear();
      forgetImages();
      set({
        phase: 'locked',
        notes: {},
        folders: [],
        books: {},
        entries: {},
        damaged: [],
        selectedId: null,
        besideId: null,
        focused: false,
        captureOpen: false,
        searchOpen: false,
        tourOpen: false,
        draft: NO_DRAFT,
        toast: null,
      });
    },

    async flush() {
      handOver();
      // An edit can arrive while another is being saved, so go on until nothing is left.
      while (pending.size || saving.size) {
        for (const id of [...pending.keys()]) void persist(id);
        const saved = await Promise.all(saving.values());
        if (saved.includes(false)) return false;
      }
      return true;
    },

    async settle() {
      const notice = setTimeout(
        () => get().showToast({ message: 'One moment. Nodara is finishing what it is writing.' }),
        NOTICE_DELAY_MS,
      );
      while (unfinished.size) await Promise.allSettled([...unfinished]);
      clearTimeout(notice);
      try {
        if (isWritten(get().draft)) await get().capture();
      } catch {
        return false;
      }
      return get().flush();
    },

    go(view) {
      set({ view, selectedId: null, besideId: null, focused: false, searchOpen: false });
    },

    select(id) {
      if (id === get().selectedId) return;
      set((state) => ({ selectedId: id, besideId: state.besideId === id ? null : state.besideId }));
    },

    openBeside(id) {
      const { selectedId, notes } = get();
      if (id && (id === selectedId || notes[id]?.deletedAt !== null)) return;
      // A chapter needs its book around it, so it opens there and never beside a note.
      if (id && (!selectedId || notes[id].book || notes[selectedId]?.book)) get().openNote(id);
      else morph(() => set({ besideId: id, focused: false, searchOpen: false }));
    },

    setFocused(focused) {
      morph(() => set({ focused }));
    },

    openNote(id) {
      const note = get().notes[id];
      if (!note) return;
      if (note.book) {
        set({ view: { kind: 'book', id: note.book.bookId, tab: 'write' }, selectedId: id, besideId: null, searchOpen: false });
        return;
      }
      const view = get().view;
      const filter = note.deletedAt !== null ? ({ type: 'trash' } as const) : ({ type: 'all' } as const);
      const keepView = view.kind === 'notes' && (view.filter.type === 'trash') === (note.deletedAt !== null);
      set((state) => ({
        view: keepView ? view : { kind: 'notes', filter },
        selectedId: id,
        besideId: state.besideId === id ? null : state.besideId,
        searchOpen: false,
      }));
    },

    async createNote(seed = {}) {
      const id = newId();
      const payload: NotePayload = {
        title: '',
        doc: emptyDoc(),
        tags: [],
        folderId: null,
        favorite: false,
        inbox: false,
        ...seed,
      };
      const meta = await finishFirst(backend().recordSave('document', id, payload, true));
      const note: Note = { ...payload, id, ...meta, deletedAt: null, text: plainText(payload.doc) };
      putNote(note);
      return note;
    },

    updateNote(id, patch, touch = true, writing = touch) {
      const note = get().notes[id];
      if (!note || note.deletedAt !== null) return;
      const next: Note = { ...note, ...patch };
      if (patch.doc) next.text = plainText(patch.doc);
      if (touch) next.updatedAt = Date.now();
      // Filing a captured note takes it out of the inbox.
      if (patch.folderId) next.inbox = false;
      putNote(next);
      schedule('document', id, touch);
      if (patch.doc && next.book) countWriting(next.book.bookId, writing);
    },

    async trashNote(id) {
      handOver();
      await persist(id);
      const deletedAt = await backend().recordTrash('document', id);
      const note = get().notes[id];
      if (note) putNote({ ...note, deletedAt });
      set((state) => ({
        selectedId: state.selectedId === id ? null : state.selectedId,
        besideId: state.besideId === id ? null : state.besideId,
      }));
      get().showToast({ message: 'Moved to trash.', undo: () => report(get().restoreNote(id)) });
    },

    async restoreNote(id) {
      await backend().recordRestore('document', id);
      const note = get().notes[id];
      if (note) putNote({ ...note, deletedAt: null });
      get().showToast({ message: 'Note restored.', noteId: id });
    },

    async purgeNotes(ids) {
      // The vault decides which images are still in use from what is saved, so save first.
      if (!(await get().flush())) throw new Error(`${UNSAVED}, so nothing was deleted.`);
      await backend().recordsPurge({ documents: ids });
      const gone = new Set(ids);
      set((state) => ({
        notes: Object.fromEntries(Object.entries(state.notes).filter(([id]) => !gone.has(id))),
        selectedId: state.selectedId && gone.has(state.selectedId) ? null : state.selectedId,
      }));
    },

    async createFolder(name, parentId) {
      const id = newId();
      // The colour used least so far, so folders stay easy to tell apart.
      const used = get().folders.map(folderHue);
      const uses = (hue: Hue) => used.filter((item) => item === hue).length;
      const colour = HUES.reduce((best, hue) => (uses(hue) < uses(best) ? hue : best));
      const payload: FolderPayload = { name: name.trim() || 'Untitled folder', parentId, colour };
      const meta = await backend().recordSave('folder', id, payload, true);
      const folder: Folder = { id, createdAt: meta.createdAt, ...payload };
      set((state) => ({ folders: [...state.folders, folder] }));
      return folder;
    },

    async updateFolder(id, patch) {
      const folder = get().folders.find((item) => item.id === id);
      if (!folder) return;
      const next: Folder = { ...folder, ...patch, name: patch.name?.trim() || folder.name };
      await backend().recordSave('folder', id, folderPayload(next), true);
      set((state) => ({ folders: state.folders.map((item) => (item.id === id ? next : item)) }));
    },

    /** Removes a folder. Its notes and subfolders move up to the parent; nothing is deleted. */
    async deleteFolder(id) {
      const folder = get().folders.find((item) => item.id === id);
      if (!folder) return;
      for (const child of get().folders.filter((item) => item.parentId === id)) {
        await backend().recordSave('folder', child.id, folderPayload({ ...child, parentId: folder.parentId }), true);
      }
      for (const note of Object.values(get().notes).filter((item) => item.folderId === id)) {
        putNote({ ...note, folderId: folder.parentId });
        schedule('document', note.id, false);
      }
      // The folder goes last, once no saved note is in it any more.
      if (!(await get().flush())) throw new Error(`${UNSAVED}, so the folder is still there.`);
      await backend().folderPurge(id);
      set((state) => ({
        folders: state.folders
          .filter((item) => item.id !== id)
          .map((item) => (item.parentId === id ? { ...item, parentId: folder.parentId } : item)),
        view:
          state.view.kind === 'notes' && state.view.filter.type === 'folder' && state.view.filter.id === id
            ? { kind: 'notes', filter: { type: 'all' } }
            : state.view,
      }));
    },

    async openDay(day) {
      const note = await daily(day);
      set({ view: { kind: 'notes', filter: { type: 'daily' } }, selectedId: note.id, besideId: null });
    },

    async versions(id) {
      handOver();
      await persist(id);
      const stored = await backend().versionList(id);
      return stored.map(({ savedAt, payload }) => {
        const { title, doc: raw } = (payload ?? {}) as Partial<NotePayload>;
        const doc = raw?.type === 'doc' ? raw : emptyDoc();
        return { savedAt, title: title ?? '', doc, text: plainText(doc) };
      });
    },

    async restoreVersion(id, version) {
      // Keep what is there now first, so restoring can itself be undone from the history.
      if (!(await persist(id))) throw new Error(`${UNSAVED}, so the note stays as it is.`);
      await backend().versionSnapshot(id);
      get().updateNote(id, { title: version.title, doc: version.doc }, true, false);
      await persist(id);
      get().showToast({ message: 'Version restored.' });
    },

    async addTask(text, due) {
      const { id } = await daily(dayKey());
      const note = get().notes[id];
      if (note) get().updateNote(id, { doc: appendTask(note.doc, due ? `${text} @${due}` : text) });
    },

    finishTask(task, done) {
      const note = get().notes[task.noteId];
      if (note) get().updateNote(note.id, { doc: setTaskDone(note.doc, task.index, done) });
    },

    moveTask(task, due) {
      const note = get().notes[task.noteId];
      if (note) get().updateNote(note.id, { doc: setTaskDue(note.doc, task.index, due) });
    },

    setDraft(patch) {
      set((state) => ({ draft: { ...state.draft, ...patch } }));
    },

    async capture() {
      const { draft } = get();
      if (!isWritten(draft)) return;
      const tags = draft.tags.split(/[,\s]+/).map((tag) => tag.replace(/^#/, ''));
      // Emptied first, so pressing the keys twice does not save it twice.
      set({ draft: NO_DRAFT });
      try {
        const note = await get().createNote({
          title: draft.title.trim(),
          doc: docFromText(draft.text.trim()),
          tags: [...new Set(tags.filter(Boolean))],
          inbox: true,
        });
        set({ captureOpen: false });
        get().showToast({ message: 'Saved to inbox.', noteId: note.id });
      } catch (failure) {
        set({ draft });
        throw failure;
      }
    },

    setPref(key, value) {
      const prefs = { ...get().prefs, [key]: value };
      set({ prefs });
      try {
        localStorage.setItem(`nodara.${key}`, String(value));
      } catch {
        // The preference still applies for this session.
      }
      applyAppearance(prefs);
    },

    setTyping(typing) {
      if (typing !== 'english') get().setPref('sinhala', typing);
      get().setPref('typing', typing);
    },

    setKeysOpen(open) {
      set({ keysOpen: open });
    },

    // One of these is over the workspace at a time.
    setCaptureOpen(open) {
      if (open && get().locking) return;
      set(open ? { captureOpen: true, searchOpen: false, tourOpen: false } : { captureOpen: false });
    },

    setSearchOpen(open) {
      set(open ? { searchOpen: true, captureOpen: false, tourOpen: false } : { searchOpen: false });
    },

    setTourOpen(open) {
      set(open ? { tourOpen: true, captureOpen: false, searchOpen: false } : { tourOpen: false });
    },

    showToast(toast) {
      clearTimeout(toastTimer);
      set({ toast });
      if (toast) toastTimer = setTimeout(() => set({ toast: null }), toast.failed ? FAILURE_TOAST_MS : TOAST_MS);
    },
  };
});

/** Runs something nothing waits for, and says so when it fails. */
export function report(work: Promise<unknown>): void {
  work.catch((failure: unknown) => useStore.getState().showToast({ message: messageOf(failure), failed: true }));
}

systemDark.addEventListener('change', () => applyAppearance(useStore.getState().prefs));

/** A timer set for midnight would be late after the computer has slept, so look at the clock instead. */
function checkDay(): void {
  const today = dayKey();
  if (today !== useStore.getState().today) useStore.setState({ today });
}
setInterval(checkDay, DAY_CHECK_MS);
window.addEventListener('focus', checkDay);
document.addEventListener('visibilitychange', checkDay);

/** Notes that are not in the trash, newest edit first. What belongs to a book stays in Book Studio. */
export function liveNotes(notes: Record<string, Note>): Note[] {
  return Object.values(notes)
    .filter((note) => note.deletedAt === null && !note.book)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
