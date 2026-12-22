import type { JSONContent } from '@tiptap/react';
import type { ItemInfo } from './book/model';
import type { Hue } from './colour';

/** The encrypted body of a note. Everything here is sealed before it reaches disk. */
export interface NotePayload {
  title: string;
  doc: JSONContent;
  tags: string[];
  folderId: string | null;
  favorite: boolean;
  /** Captured and not yet filed. */
  inbox: boolean;
  /** Set on daily notes, as YYYY-MM-DD. */
  daily?: string;
  /** Set on the chapters, scenes and pages of a book. They live in Book Studio, not among the notes. */
  book?: ItemInfo;
}

export interface Note extends NotePayload {
  /** Set in place of `book` while the book itself cannot be read, so that saving keeps it. */
  lostBook?: ItemInfo;
  id: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /** Plain text of `doc`, kept in memory for search, snippets and counts. */
  text: string;
}

export interface FolderPayload {
  name: string;
  parentId: string | null;
  /** Chosen colour. Without one, the folder gets a stable colour from its id. */
  colour?: Hue;
}

export interface Folder extends FolderPayload {
  id: string;
  createdAt: number;
}

export type RecordKind = 'document' | 'folder' | 'book' | 'entry';

export interface RawRecord {
  id: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  payload: unknown;
}

export interface SavedMeta {
  revision: number;
  createdAt: number;
  updatedAt: number;
}

/** An earlier state of a note. */
export interface NoteVersion {
  savedAt: number;
  title: string;
  doc: JSONContent;
  text: string;
}

export interface ExportFile {
  path: string;
  content?: string;
  /** Id of an image in the vault to write instead of text. */
  attachment?: string;
}

export interface ShortcutStatus {
  accelerator: string;
  registered: boolean;
}

export interface ImportResult {
  files: { name: string; content: string }[];
  skipped: { name: string; reason: string }[];
}

export type NoteFilter =
  | { type: 'all' | 'inbox' | 'favorites' | 'daily' | 'trash' }
  | { type: 'folder'; id: string }
  | { type: 'tag'; tag: string };

/** A newer version of Nodara. */
export interface Release {
  version: string;
  notes: string;
}

export type SettingsTab = 'appearance' | 'typing' | 'capture' | 'security' | 'data' | 'keys' | 'about';

export type BookTab =
  | 'write'
  | 'board'
  | 'outline'
  | 'people'
  | 'world'
  | 'timeline'
  | 'sources'
  | 'progress'
  | 'publish'
  | 'settings';

export type View =
  | { kind: 'home' }
  | { kind: 'notes'; filter: NoteFilter }
  | { kind: 'tasks' }
  | { kind: 'calendar'; day?: string }
  | { kind: 'graph'; focusId?: string }
  | { kind: 'books'; adding?: boolean }
  | { kind: 'book'; id: string; tab: BookTab }
  | { kind: 'settings'; tab: SettingsTab };

export type Theme = 'system' | 'light' | 'dark';
/** The colour theme. Each has a light and a dark version. */
export type Palette = 'marine' | 'bordeaux' | 'cobalt' | 'saffron' | 'mist';
/** The typeface notes are written in. */
export type Face = 'sans' | 'book' | 'mono';
export type GraphMode = 'galaxy' | 'network' | 'clusters' | 'radial' | 'mindmap' | 'timeline';
/** Minutes without input before the vault locks itself. */
export type AutoLock = 'never' | '5' | '15' | '60';
export type Density = 'comfortable' | 'compact';
export type EditorWidth = 'narrow' | 'medium' | 'wide';
