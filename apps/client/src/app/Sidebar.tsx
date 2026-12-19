import {
  CalendarDays,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Hash,
  House,
  Inbox,
  Lock,
  Orbit,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  Star,
  Trash2,
  Zap,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Mark } from '../components/Mark';
import { backend } from '../lib/backend';
import { hueClass, hueFor, type Hue } from '../lib/colour';
import type { Folder, NoteFilter, View } from '../lib/types';
import { liveNotes, useStore } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const MAX_TAGS = 10;

const ico = (hue: Hue, icon: ReactNode) => <span className={`nav-ico ${hueClass(hue)}`}>{icon}</span>;

function sameView(a: View, b: View): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind !== 'notes' || b.kind !== 'notes') return true;
  const [x, y] = [a.filter, b.filter];
  if (x.type !== y.type) return false;
  if (x.type === 'folder' && y.type === 'folder') return x.id === y.id;
  if (x.type === 'tag' && y.type === 'tag') return x.tag === y.tag;
  return true;
}

interface NameInputProps {
  initial: string;
  label: string;
  indent: number;
  onDone(value: string | null): void;
}

function NameInput({ initial, label, indent, onDone }: NameInputProps) {
  const [value, setValue] = useState(initial);
  return (
    <input
      className="nav-inline-input"
      style={{ marginLeft: indent, width: `calc(100% - ${indent}px)` }}
      aria-label={label}
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => onDone(value.trim() || null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onDone(value.trim() || null);
        if (event.key === 'Escape') onDone(null);
      }}
    />
  );
}

type Editing = { mode: 'create'; parentId: string | null } | { mode: 'rename'; id: string } | null;

export function Sidebar() {
  const view = useStore((state) => state.view);
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const go = useStore((state) => state.go);
  const [editing, setEditing] = useState<Editing>(null);

  const live = useMemo(() => liveNotes(notes), [notes]);
  const inboxCount = live.filter((note) => note.inbox).length;
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of live) for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_TAGS);
  }, [live]);

  const notesView = (filter: NoteFilter): View => ({ kind: 'notes', filter });

  const row = (target: View, icon: ReactNode, label: string, extra?: ReactNode, indent = 0) => (
    <button
      type="button"
      className="nav-row"
      style={indent ? { paddingLeft: 10 + indent } : undefined}
      aria-current={sameView(view, target) ? 'page' : undefined}
      onClick={() => go(target)}
    >
      {icon}
      <span className="label">{label}</span>
      {extra}
    </button>
  );

  const newNote = async () => {
    const state = useStore.getState();
    const filter = view.kind === 'notes' ? view.filter : null;
    const note = await state.createNote({
      folderId: filter?.type === 'folder' ? filter.id : null,
      tags: filter?.type === 'tag' ? [filter.tag] : [],
      favorite: filter?.type === 'favorites',
    });
    if (filter && ['folder', 'tag', 'favorites', 'all'].includes(filter.type)) state.select(note.id);
    else state.openNote(note.id);
  };

  const removeFolder = async (folder: Folder) => {
    const confirmed = await backend().confirm(
      `Delete the folder “${folder.name}”? Its notes are kept and move up one level.`,
      'Delete folder',
    );
    if (confirmed) await useStore.getState().deleteFolder(folder.id);
  };

  const finishEditing = async (value: string | null) => {
    const current = editing;
    setEditing(null);
    if (!current || !value) return;
    const state = useStore.getState();
    if (current.mode === 'create') await state.createFolder(value, current.parentId);
    else await state.renameFolder(current.id, value);
  };

  const folderRows = (parentId: string | null, depth: number): ReactNode =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder) => (
        <div key={folder.id}>
          {editing?.mode === 'rename' && editing.id === folder.id ? (
            <NameInput initial={folder.name} label="Folder name" indent={depth * 14} onDone={finishEditing} />
          ) : (
            <div
              className="nav-row"
              style={{ paddingLeft: 10 + depth * 14 }}
              aria-current={sameView(view, notesView({ type: 'folder', id: folder.id })) ? 'page' : undefined}
            >
              {ico(hueFor(folder.id), <FolderIcon {...ICON} />)}
              <button
                type="button"
                className="label"
                style={{ border: 0, background: 'none', padding: 0, textAlign: 'left', height: '100%' }}
                onClick={() => go(notesView({ type: 'folder', id: folder.id }))}
              >
                {folder.name}
              </button>
              <span className="row-actions">
                <button
                  type="button"
                  className="icon-btn"
                  title="New subfolder"
                  aria-label={`New folder inside ${folder.name}`}
                  onClick={() => setEditing({ mode: 'create', parentId: folder.id })}
                >
                  <Plus size={14} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Rename"
                  aria-label={`Rename ${folder.name}`}
                  onClick={() => setEditing({ mode: 'rename', id: folder.id })}
                >
                  <Pencil size={14} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Delete folder"
                  aria-label={`Delete ${folder.name}`}
                  onClick={() => void removeFolder(folder)}
                >
                  <Trash2 size={14} strokeWidth={1.5} />
                </button>
              </span>
            </div>
          )}
          {folderRows(folder.id, depth + 1)}
          {editing?.mode === 'create' && editing.parentId === folder.id && (
            <NameInput initial="" label="New folder name" indent={(depth + 1) * 14} onDone={finishEditing} />
          )}
        </div>
      ));

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-tile">
          <Mark size={24} />
        </span>
        <span className="brand-name">Nodara</span>
        <span className="brand-scope">Personal vault</span>
      </div>

      <div className="sidebar-actions">
        <div className="new-row">
          <button type="button" className="btn btn-primary" onClick={() => void newNote()}>
            <Plus {...ICON} />
            New note
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            title="Quick capture to the inbox (Ctrl Shift N)"
            aria-label="Quick capture"
            onClick={() => useStore.getState().setCaptureOpen(true)}
          >
            <Zap {...ICON} />
          </button>
        </div>
        <button type="button" className="search-trigger" onClick={() => useStore.getState().setSearchOpen(true)}>
          <Search {...ICON} />
          Search
          <span className="kbd">Ctrl K</span>
        </button>
      </div>

      <nav className="nav scroll" aria-label="Workspace">
        {row({ kind: 'home' }, ico('accent', <House {...ICON} />), 'Home')}
        {row(
          notesView({ type: 'inbox' }),
          ico('amber', <Inbox {...ICON} />),
          'Inbox',
          inboxCount > 0 && <span className="chip hue-amber num">{inboxCount}</span>,
        )}
        {row(notesView({ type: 'all' }), ico('blue', <FileText {...ICON} />), 'All notes')}
        {row(notesView({ type: 'favorites' }), ico('orange', <Star {...ICON} />), 'Favorites')}
        {row(notesView({ type: 'daily' }), ico('green', <CalendarDays {...ICON} />), 'Daily notes')}
        {row({ kind: 'graph' }, ico('violet', <Orbit {...ICON} />), 'Graph')}

        <div className="nav-group">
          <span>Folders</span>
          <button
            type="button"
            className="icon-btn"
            title="New folder"
            aria-label="New folder"
            onClick={() => setEditing({ mode: 'create', parentId: null })}
          >
            <FolderPlus size={14} strokeWidth={1.5} />
          </button>
        </div>
        {folderRows(null, 0)}
        {editing?.mode === 'create' && editing.parentId === null && (
          <NameInput initial="" label="New folder name" indent={0} onDone={finishEditing} />
        )}
        {folders.length === 0 && !editing && <p className="nav-empty">No folders yet.</p>}

        {tags.length > 0 && (
          <>
            <div className="nav-group">
              <span>Tags</span>
            </div>
            {tags.map(([tag]) => (
              <div key={tag}>{row(notesView({ type: 'tag', tag }), ico(hueFor(tag), <Hash {...ICON} />), tag)}</div>
            ))}
          </>
        )}
      </nav>

      <div className="sidebar-foot">
        {row(notesView({ type: 'trash' }), ico('red', <Trash2 {...ICON} />), 'Trash')}
        {row({ kind: 'settings', tab: 'appearance' }, ico('slate', <SettingsIcon {...ICON} />), 'Settings')}
        <div className="vault-row">
          <div>
            <strong>Encrypted</strong>
            Stored on this device
          </div>
          <button
            type="button"
            className="icon-btn"
            title="Lock vault (Ctrl Shift L)"
            aria-label="Lock vault"
            onClick={() => void useStore.getState().lock()}
          >
            <Lock {...ICON} />
          </button>
        </div>
      </div>
    </aside>
  );
}
