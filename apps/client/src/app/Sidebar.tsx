import { useMemo, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Pop } from '../components/Pop';
import { backend } from '../lib/backend';
import { folderHue, hueClass, hueFor, HUES } from '../lib/colour';
import { tasksIn } from '../lib/tasks';
import type { Folder, NoteFilter, View } from '../lib/types';
import { newNoteHere } from './commands';
import { isCovered, liveNotes, report, useStore } from './store';

const MAX_TAGS = 10;
const INDENT = 14;

function sameView(a: View, b: View): boolean {
  // An open book is still in Books.
  if (b.kind === 'books') return a.kind === 'books' || a.kind === 'book';
  if (a.kind !== b.kind) return false;
  if (a.kind !== 'notes' || b.kind !== 'notes') return true;
  const [x, y] = [a.filter, b.filter];
  if (x.type !== y.type) return false;
  if (x.type === 'folder' && y.type === 'folder') return x.id === y.id;
  if (x.type === 'tag' && y.type === 'tag') return x.tag === y.tag;
  return true;
}

const notesView = (filter: NoteFilter): View => ({ kind: 'notes', filter });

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
      className="nav-input"
      style={{ marginLeft: indent, width: `calc(100% - ${indent}px)` }}
      aria-label={label}
      placeholder={label}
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
  const covered = useStore(isCovered);
  const { go } = useStore.getState();
  const [editing, setEditing] = useState<Editing>(null);

  const live = useMemo(() => liveNotes(notes), [notes]);
  const inboxCount = live.filter((note) => note.inbox).length;
  const today = useStore((state) => state.today);
  const dueCount = useMemo(
    () => live.flatMap(tasksIn).filter((task) => !task.done && task.due !== null && task.due <= today).length,
    [live, today],
  );
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of live) for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_TAGS);
  }, [live]);

  const row = (target: View, icon: IconName, label: string, extra?: ReactNode) => {
    const here = sameView(view, target);
    return (
      <button type="button" className="nav-row" aria-current={here ? 'page' : undefined} onClick={() => go(target)}>
        <Icon name={icon} filled={here} />
        <span className="label">{label}</span>
        {extra}
      </button>
    );
  };
  const count = (value: number) => value > 0 && <span className="nav-count">{value}</span>;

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
    else await state.updateFolder(current.id, { name: value });
  };

  const folderRow = (folder: Folder, depth: number) => {
    const target = notesView({ type: 'folder', id: folder.id });
    const here = sameView(view, target);
    return (
      <div className={`nav-row is-folder ${hueClass(folderHue(folder))}`} style={{ paddingLeft: 10 + depth * INDENT }} aria-current={here ? 'page' : undefined}>
        <Icon name="folder" filled />
        <button type="button" className="label" onClick={() => go(target)}>
          {folder.name}
        </button>
        <Pop label={`Options for ${folder.name}`} className="nav-more" trigger={<Icon name="more" size={18} />}>
          {(close) => {
            const act = (action: () => void) => () => {
              close();
              action();
            };
            return (
              <div className="menu">
                <div className="swatches" role="group" aria-label="Folder colour">
                  {HUES.map((hue) => (
                    <button
                      key={hue}
                      type="button"
                      className={`swatch ${hueClass(hue)}`}
                      aria-label={hue}
                      aria-pressed={folderHue(folder) === hue}
                      onClick={() => report(useStore.getState().updateFolder(folder.id, { colour: hue }))}
                    />
                  ))}
                </div>
                <button type="button" onClick={act(() => setEditing({ mode: 'create', parentId: folder.id }))}>
                  New folder inside
                </button>
                <button type="button" onClick={act(() => setEditing({ mode: 'rename', id: folder.id }))}>
                  Rename
                </button>
                <button type="button" className="is-danger" onClick={act(() => report(removeFolder(folder)))}>
                  Delete folder
                </button>
              </div>
            );
          }}
        </Pop>
      </div>
    );
  };

  const folderRows = (parentId: string | null, depth: number): ReactNode =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder) => (
        <div key={folder.id}>
          {editing?.mode === 'rename' && editing.id === folder.id ? (
            <NameInput initial={folder.name} label="Folder name" indent={depth * INDENT} onDone={(value) => report(finishEditing(value))} />
          ) : (
            folderRow(folder, depth)
          )}
          {folderRows(folder.id, depth + 1)}
          {editing?.mode === 'create' && editing.parentId === folder.id && (
            <NameInput initial="" label="New folder name" indent={(depth + 1) * INDENT} onDone={(value) => report(finishEditing(value))} />
          )}
        </div>
      ));

  return (
    <aside className="sidebar" inert={covered}>
      <div className="sidebar-actions">
        <div className="new-row">
          <button type="button" className="btn btn-spark" title="New note (Ctrl N)" onClick={() => report(newNoteHere())}>
            <Icon name="write" />
            New note
          </button>
          <button
            type="button"
            className="frame-btn"
            title="Quick capture to the inbox (Ctrl Shift N)"
            aria-label="Quick capture"
            onClick={() => useStore.getState().setCaptureOpen(true)}
          >
            <Icon name="capture" />
          </button>
        </div>
        <button type="button" className="search-trigger" onClick={() => useStore.getState().setSearchOpen(true)}>
          <Icon name="search" size={16} />
          Search
          <kbd>Ctrl K</kbd>
        </button>
      </div>

      <nav className="nav scroll" aria-label="Workspace">
        {row({ kind: 'home' }, 'home', 'Home')}
        {row(notesView({ type: 'inbox' }), 'inbox', 'Inbox', count(inboxCount))}
        {row(notesView({ type: 'all' }), 'notes', 'All notes')}
        {row(notesView({ type: 'favorites' }), 'star', 'Favorites')}
        {row(notesView({ type: 'daily' }), 'daily', 'Daily notes')}
        {row({ kind: 'tasks' }, 'done', 'Tasks', count(dueCount))}
        {row({ kind: 'calendar' }, 'calendar', 'Calendar')}
        {row({ kind: 'graph' }, 'graph', 'Graph')}
        {row({ kind: 'books' }, 'books', 'Books')}

        <div className="nav-group">
          <span>Folders</span>
          <button type="button" className="nav-more" title="New folder" aria-label="New folder" onClick={() => setEditing({ mode: 'create', parentId: null })}>
            <Icon name="folderPlus" size={17} />
          </button>
        </div>
        {folderRows(null, 0)}
        {editing?.mode === 'create' && editing.parentId === null && (
          <NameInput initial="" label="New folder name" indent={0} onDone={(value) => report(finishEditing(value))} />
        )}
        {folders.length === 0 && !editing && <p className="nav-empty">No folders yet.</p>}

        {tags.length > 0 && (
          <>
            <div className="nav-group">
              <span>Tags</span>
            </div>
            {tags.map(([tag, uses]) => (
              <button
                key={tag}
                type="button"
                className={`nav-row is-tag ${hueClass(hueFor(tag))}`}
                aria-current={sameView(view, notesView({ type: 'tag', tag })) ? 'page' : undefined}
                onClick={() => go(notesView({ type: 'tag', tag }))}
              >
                <Icon name="tag" size={16} />
                <span className="label">{tag}</span>
                <span className="nav-quiet">{uses}</span>
              </button>
            ))}
          </>
        )}
      </nav>

      <div className="sidebar-foot">
        {row(notesView({ type: 'trash' }), 'trash', 'Trash')}
        {row({ kind: 'settings', tab: 'appearance' }, 'settings', 'Settings')}
        <button type="button" className="nav-row" title="Lock the vault (Ctrl Shift L)" onClick={() => report(useStore.getState().lock())}>
          <Icon name="lock" />
          <span className="label">Lock vault</span>
        </button>
      </div>
    </aside>
  );
}
