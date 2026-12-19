import type { JSONContent } from '@tiptap/react';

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

export type SettingsTab = 'appearance' | 'capture' | 'security' | 'data' | 'about';

export type View =
  | { kind: 'home' }
  | { kind: 'notes'; filter: NoteFilter }
  | { kind: 'graph'; focusId?: string }
  | { kind: 'settings'; tab: SettingsTab };

export type Theme = 'system' | 'light' | 'dark';
export type Accent = 'iris' | 'ocean' | 'emerald' | 'sunset' | 'rose';
export type GraphMode = 'network' | 'galaxy' | 'radial' | 'mindmap';
export type Density = 'comfortable' | 'compact';
export type EditorWidth = 'narrow' | 'medium' | 'wide';
