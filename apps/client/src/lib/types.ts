import type { JSONContent } from '@tiptap/react';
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
}

export interface Note extends NotePayload {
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

export type RecordKind = 'document' | 'folder';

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

export type SettingsTab = 'appearance' | 'capture' | 'security' | 'data' | 'keys' | 'about';

export type View =
  | { kind: 'home' }
  | { kind: 'notes'; filter: NoteFilter }
  | { kind: 'tasks' }
  | { kind: 'calendar'; day?: string }
  | { kind: 'graph'; focusId?: string }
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
