import { create } from 'zustand';
import { backend } from '../lib/backend';
import { dayKey, docFromText, emptyDoc, longDate, newId, plainText } from '../lib/text';
import type {
  Accent,
  Density,
  EditorWidth,
  Folder,
  FolderPayload,
  GraphMode,
  Note,
  NotePayload,
  RawRecord,
  Theme,
  View,
} from '../lib/types';

export type SortOrder = 'updated' | 'created' | 'title';
type Phase = 'loading' | 'setup' | 'locked' | 'ready';
type SaveState = 'saved' | 'saving' | 'error';

export interface Prefs {
  theme: Theme;
  accent: Accent;
  density: Density;
  editorWidth: EditorWidth;
  inspector: boolean;
  sort: SortOrder;
  graphMode: GraphMode;
}

interface Toast {
  message: string;
  noteId?: string;
}

interface State {
  phase: Phase;
  notes: Record<string, Note>;
  folders: Folder[];
  damaged: string[];
  view: View;
  selectedId: string | null;
  captureOpen: boolean;
  searchOpen: boolean;
  tourOpen: boolean;
  saveState: SaveState;
  toast: Toast | null;
  prefs: Prefs;

  boot(): Promise<void>;
  enterWorkspace(): Promise<void>;
  lock(): Promise<void>;
  flush(): Promise<void>;
  go(view: View): void;
  select(id: string | null): void;
  openNote(id: string): void;
  createNote(seed?: Partial<NotePayload>): Promise<Note>;
  updateNote(id: string, patch: Partial<NotePayload>, touch?: boolean): void;
  trashNote(id: string): Promise<void>;
  restoreNote(id: string): Promise<void>;
  purgeNote(id: string): Promise<void>;
  emptyTrash(): Promise<void>;
  createFolder(name: string, parentId: string | null): Promise<Folder>;
  renameFolder(id: string, name: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  openToday(): Promise<void>;
  capture(input: { title: string; text: string; tags: string[] }): Promise<void>;
  setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void;
  setCaptureOpen(open: boolean): void;
  setSearchOpen(open: boolean): void;
  setTourOpen(open: boolean): void;
  showToast(toast: Toast | null): void;
}

const SAVE_DELAY_MS = 500;
const RETRY_DELAY_MS = 5000;
const TOAST_MS = 4000;

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(`nodara.${key}`);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadPrefs(): Prefs {
  return {
    theme: readPref('theme', ['system', 'light', 'dark'], 'system'),
    accent: readPref('accent', ['iris', 'ocean', 'emerald', 'sunset', 'rose'], 'iris'),
    density: readPref('density', ['comfortable', 'compact'], 'comfortable'),
    editorWidth: readPref('editorWidth', ['narrow', 'medium', 'wide'], 'medium'),
    inspector: readPref('inspector', ['true', 'false'], 'false') === 'true',
    sort: readPref('sort', ['updated', 'created', 'title'], 'updated'),
    graphMode: readPref('graphMode', ['network', 'galaxy', 'radial', 'mindmap'], 'galaxy'),
  };
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function applyAppearance(prefs: Prefs): void {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && systemDark.matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.density = prefs.density;
  root.dataset.accent = prefs.accent;
}

function toPayload(note: Note): NotePayload {
  const { title, doc, tags, folderId, favorite, inbox, daily } = note;
  return { title, doc, tags, folderId, favorite, inbox, ...(daily ? { daily } : {}) };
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
    text: plainText(doc),
  };
}

function toFolder(record: RawRecord): Folder {
  const payload = (record.payload ?? {}) as Partial<FolderPayload>;
  return {
    id: record.id,
    createdAt: record.createdAt,
    name: typeof payload.name === 'string' ? payload.name : 'Untitled folder',
    parentId: typeof payload.parentId === 'string' ? payload.parentId : null,
  };
}

/** Notes with unsaved edits, and whether the pending save should move `updatedAt`. */
const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; touch: boolean }>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => {
  async function persist(id: string): Promise<void> {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    const note = get().notes[id];
    if (!note) return;
    try {
      const meta = await backend().recordSave('document', id, toPayload(note), entry.touch);
      set((state) => {
        const current = state.notes[id];
        if (!current) return {};
        return {
          notes: { ...state.notes, [id]: { ...current, revision: meta.revision } },
          saveState: pending.size ? 'saving' : 'saved',
        };
      });
    } catch {
      set({ saveState: 'error' });
      // Keep the edit queued; it is still safe in memory and is retried shortly.
      if (get().phase === 'ready' && !pending.has(id)) {
        pending.set(id, { touch: entry.touch, timer: setTimeout(() => void persist(id), RETRY_DELAY_MS) });
      }
    }
  }

  function schedule(id: string, touch: boolean): void {
    const existing = pending.get(id);
    if (existing) clearTimeout(existing.timer);
    pending.set(id, {
      touch: touch || existing?.touch === true,
      timer: setTimeout(() => void persist(id), SAVE_DELAY_MS),
    });
    set({ saveState: 'saving' });
  }

  const putNote = (note: Note) => set((state) => ({ notes: { ...state.notes, [note.id]: note } }));

  return {
    phase: 'loading',
    notes: {},
    folders: [],
    damaged: [],
    view: { kind: 'home' },
    selectedId: null,
    captureOpen: false,
    searchOpen: false,
    tourOpen: false,
    saveState: 'saved',
    toast: null,
    prefs: loadPrefs(),

    async boot() {
      applyAppearance(get().prefs);
      systemDark.addEventListener('change', () => applyAppearance(get().prefs));
      const state = await backend().vaultState();
      if (state.unlocked) await get().enterWorkspace();
      else set({ phase: state.exists ? 'locked' : 'setup' });
    },

    async enterWorkspace() {
      const workspace = await backend().workspaceLoad();
      const notes: Record<string, Note> = {};
      for (const record of workspace.documents) notes[record.id] = toNote(record);
      set({
        phase: 'ready',
        notes,
        folders: workspace.folders.map(toFolder),
        damaged: workspace.damaged,
        view: { kind: 'home' },
        selectedId: null,
        saveState: 'saved',
      });
    },

    async lock() {
      await get().flush();
      await backend().vaultLock();
      set({ phase: 'locked', notes: {}, folders: [], damaged: [], selectedId: null, captureOpen: false, searchOpen: false });
    },

    async flush() {
      await Promise.all([...pending.keys()].map(persist));
    },

    go(view) {
      set({ view, selectedId: null });
    },

    select(id) {
      set({ selectedId: id });
    },

    openNote(id) {
      const note = get().notes[id];
      if (!note) return;
      const view = get().view;
      const filter = note.deletedAt !== null ? ({ type: 'trash' } as const) : ({ type: 'all' } as const);
      const keepView = view.kind === 'notes' && (view.filter.type === 'trash') === (note.deletedAt !== null);
      set({ view: keepView ? view : { kind: 'notes', filter }, selectedId: id, searchOpen: false });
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
      const meta = await backend().recordSave('document', id, payload, true);
      const note: Note = { ...payload, id, ...meta, deletedAt: null, text: plainText(payload.doc) };
      putNote(note);
      return note;
    },

    updateNote(id, patch, touch = true) {
      const note = get().notes[id];
      if (!note || note.deletedAt !== null) return;
      const next: Note = { ...note, ...patch };
      if (patch.doc) next.text = plainText(patch.doc);
      if (touch) next.updatedAt = Date.now();
      // Filing a captured note takes it out of the inbox.
      if (patch.folderId) next.inbox = false;
      putNote(next);
      schedule(id, touch);
    },

    async trashNote(id) {
      await persist(id);
      const deletedAt = await backend().documentTrash(id);
      const note = get().notes[id];
      if (note) putNote({ ...note, deletedAt });
      if (get().selectedId === id) set({ selectedId: null });
      get().showToast({ message: 'Moved to trash.' });
    },

    async restoreNote(id) {
      await backend().documentRestore(id);
      const note = get().notes[id];
      if (note) putNote({ ...note, deletedAt: null });
      get().showToast({ message: 'Note restored.', noteId: id });
    },

    async purgeNote(id) {
      await backend().recordPurge('document', id);
      set((state) => {
        const { [id]: _removed, ...notes } = state.notes;
        return { notes, selectedId: state.selectedId === id ? null : state.selectedId };
      });
    },

    async emptyTrash() {
      const trashed = Object.values(get().notes).filter((note) => note.deletedAt !== null);
      for (const note of trashed) await get().purgeNote(note.id);
    },

    async createFolder(name, parentId) {
      const id = newId();
      const payload: FolderPayload = { name: name.trim() || 'Untitled folder', parentId };
      const meta = await backend().recordSave('folder', id, payload, true);
      const folder: Folder = { id, createdAt: meta.createdAt, ...payload };
      set((state) => ({ folders: [...state.folders, folder] }));
      return folder;
    },

    async renameFolder(id, name) {
      const folder = get().folders.find((item) => item.id === id);
      const trimmed = name.trim();
      if (!folder || !trimmed || trimmed === folder.name) return;
      await backend().recordSave('folder', id, { name: trimmed, parentId: folder.parentId }, true);
      set((state) => ({ folders: state.folders.map((item) => (item.id === id ? { ...item, name: trimmed } : item)) }));
    },

    /** Removes a folder. Its notes and subfolders move up to the parent; nothing is deleted. */
    async deleteFolder(id) {
      const folder = get().folders.find((item) => item.id === id);
      if (!folder) return;
      for (const child of get().folders.filter((item) => item.parentId === id)) {
        await backend().recordSave('folder', child.id, { name: child.name, parentId: folder.parentId }, true);
      }
      for (const note of Object.values(get().notes).filter((item) => item.folderId === id)) {
        const moved: Note = { ...note, folderId: folder.parentId };
        await backend().recordSave('document', note.id, toPayload(moved), false);
        putNote(moved);
      }
      await backend().recordPurge('folder', id);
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

    async openToday() {
      const today = dayKey();
      const existing = Object.values(get().notes).find((note) => note.daily === today && note.deletedAt === null);
      const note = existing ?? (await get().createNote({ title: longDate(), daily: today }));
      set({ view: { kind: 'notes', filter: { type: 'daily' } }, selectedId: note.id });
    },

    async capture({ title, text, tags }) {
      const note = await get().createNote({ title: title.trim(), doc: docFromText(text.trim()), tags, inbox: true });
      set({ captureOpen: false });
      get().showToast({ message: 'Saved to inbox.', noteId: note.id });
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

    setCaptureOpen(open) {
      set({ captureOpen: open, searchOpen: open ? false : get().searchOpen });
    },

    setSearchOpen(open) {
      set({ searchOpen: open, captureOpen: open ? false : get().captureOpen });
    },

    setTourOpen(open) {
      set({ tourOpen: open });
      if (open) return;
      try {
        localStorage.setItem('nodara.tour', 'seen');
      } catch {
        // The tour can still be replayed from Settings.
      }
    },

    showToast(toast) {
      clearTimeout(toastTimer);
      set({ toast });
      if (toast) toastTimer = setTimeout(() => set({ toast: null }), TOAST_MS);
    },
  };
});

/** Notes that are not in the trash, newest edit first. */
export function liveNotes(notes: Record<string, Note>): Note[] {
  return Object.values(notes)
    .filter((note) => note.deletedAt === null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
