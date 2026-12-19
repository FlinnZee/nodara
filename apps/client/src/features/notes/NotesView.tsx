import { PanelRight, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { liveNotes, useStore, type SortOrder } from '../../app/store';
import { Lattice } from '../../components/Lattice';
import { Mark } from '../../components/Mark';
import { backend } from '../../lib/backend';
import { hueClass, hueFor } from '../../lib/colour';
import { buildGraph, type LinkGraph } from '../../lib/graph';
import { displayTitle, formatCount, formatDateTime, formatWhen, plural, snippet, wordCount } from '../../lib/text';
import type { EditorWidth, Folder, Note, NoteFilter } from '../../lib/types';
import { MarkdownEditor } from './MarkdownEditor';
import { RichPane } from './RichEditor';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const MEASURE: Record<EditorWidth, string> = { narrow: '620px', medium: '720px', wide: '860px' };

function matches(note: Note, filter: NoteFilter): boolean {
  if (filter.type === 'trash') return note.deletedAt !== null;
  if (note.deletedAt !== null) return false;
  switch (filter.type) {
    case 'all':
      return true;
    case 'inbox':
      return note.inbox;
    case 'favorites':
      return note.favorite;
    case 'daily':
      return Boolean(note.daily);
    case 'folder':
      return note.folderId === filter.id;
    case 'tag':
      return note.tags.includes(filter.tag);
  }
}

function sortNotes(notes: Note[], order: SortOrder): Note[] {
  const sorted = [...notes];
  if (order === 'title') return sorted.sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)));
  if (order === 'created') return sorted.sort((a, b) => b.createdAt - a.createdAt);
  return sorted.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Folders as "Parent / Child" paths, sorted for a flat picker. */
function folderPaths(folders: Folder[]): { id: string; path: string }[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (folder: Folder): string => {
    const parent = folder.parentId ? byId.get(folder.parentId) : undefined;
    return parent ? `${pathOf(parent)} / ${folder.name}` : folder.name;
  };
  return folders.map((folder) => ({ id: folder.id, path: pathOf(folder) })).sort((a, b) => a.path.localeCompare(b.path));
}

const EMPTY_LIST: Record<NoteFilter['type'], string> = {
  all: 'No notes yet. Press Ctrl N to write the first one.',
  inbox: 'The inbox is clear. Captured notes wait here until you file them in a folder.',
  favorites: 'No favorites yet. Star a note to keep it here.',
  daily: 'No daily notes yet. Start one for today.',
  trash: 'The trash is empty.',
  folder: 'This folder is empty.',
  tag: 'No notes carry this tag.',
};

export function NotesView({ filter }: { filter: NoteFilter }) {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const selectedId = useStore((state) => state.selectedId);
  const select = useStore((state) => state.select);
  const sort = useStore((state) => state.prefs.sort);
  const inspector = useStore((state) => state.prefs.inspector);
  const setPref = useStore((state) => state.setPref);

  const listed = useMemo(
    () => sortNotes(Object.values(notes).filter((note) => matches(note, filter)), sort),
    [notes, filter, sort],
  );
  const selected = selectedId ? notes[selectedId] : undefined;
  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);

  // Keep a note open whenever the list has one, so the editor is never blank by accident.
  useEffect(() => {
    if (!selected && listed.length > 0) select(listed[0].id);
  }, [selected, listed, select]);

  const heading =
    filter.type === 'folder'
      ? (folders.find((folder) => folder.id === filter.id)?.name ?? 'Folder')
      : filter.type === 'tag'
        ? `#${filter.tag}`
        : { all: 'All notes', inbox: 'Inbox', favorites: 'Favorites', daily: 'Daily notes', trash: 'Trash' }[filter.type];

  const emptyTrash = async () => {
    const confirmed = await backend().confirm(
      `Delete ${plural(listed.length, 'note')} in the trash forever? This cannot be undone.`,
      'Delete forever',
    );
    if (confirmed) await useStore.getState().emptyTrash();
  };

  const showInspector = inspector && selected !== undefined && selected.deletedAt === null;

  return (
    <div className={`notes${showInspector ? ' has-inspector' : ''}`}>
      <section className="note-list" aria-label={heading}>
        <header className="list-head">
          <h1>{heading}</h1>
          <span className="count num">{formatCount(listed.length)}</span>
          {filter.type === 'trash' ? (
            listed.length > 0 && (
              <button type="button" className="btn btn-danger" style={{ marginLeft: 'auto' }} onClick={() => void emptyTrash()}>
                Empty trash
              </button>
            )
          ) : filter.type === 'daily' ? (
            <button
              type="button"
              className="btn"
              style={{ marginLeft: 'auto' }}
              onClick={() => void useStore.getState().openToday()}
            >
              Today
            </button>
          ) : (
            <select
              className="select select-compact"
              aria-label="Sort notes"
              value={sort}
              onChange={(event) => setPref('sort', event.target.value as SortOrder)}
            >
              <option value="updated">Last edited</option>
              <option value="created">Date created</option>
              <option value="title">Title</option>
            </select>
          )}
        </header>
        <div className="list-body scroll">
          {listed.map((note, index) => (
            <button
              key={note.id}
              type="button"
              className="note-row"
              style={{ ['--i' as string]: index }}
              aria-current={note.id === selectedId ? 'true' : undefined}
              onClick={() => select(note.id)}
            >
              <span className="title">
                <span>{displayTitle(note)}</span>
                {note.favorite && <Star size={12} strokeWidth={1.5} fill="currentColor" aria-label="Favorite" />}
              </span>
              <span className="when num">{formatWhen(note.deletedAt ?? (sort === 'created' ? note.createdAt : note.updatedAt))}</span>
              <span className="snippet">{snippet(note, 120) || 'No more text'}</span>
            </button>
          ))}
          {listed.length === 0 && <p className="empty">{EMPTY_LIST[filter.type]}</p>}
        </div>
      </section>

      {selected ? (
        <EditorPane key={selected.id} note={selected} folders={folders} graph={graph} live={live} />
      ) : (
        <div className="editor-empty">
          <Mark size={72} />
          <p>{listed.length ? 'Choose a note to open it.' : EMPTY_LIST[filter.type]}</p>
        </div>
      )}

      {showInspector && selected && <Inspector note={selected} graph={graph} live={live} folders={folders} />}
    </div>
  );
}

interface PaneProps {
  note: Note;
  folders: Folder[];
  graph: LinkGraph;
  live: Note[];
}

function EditorPane({ note, folders, live }: PaneProps) {
  const updateNote = useStore((state) => state.updateNote);
  const saveState = useStore((state) => state.saveState);
  const inspector = useStore((state) => state.prefs.inspector);
  const editorWidth = useStore((state) => state.prefs.editorWidth);
  const setPref = useStore((state) => state.setPref);
  const [mode, setMode] = useState<'rich' | 'markdown'>('rich');
  const [tagDraft, setTagDraft] = useState('');

  const trashed = note.deletedAt !== null;
  const paths = useMemo(() => folderPaths(folders), [folders]);
  const words = useMemo(() => wordCount(note.text), [note.text]);

  const titleIndex = useMemo(() => {
    const index = new Map<string, string>();
    for (const item of live) index.set(displayTitle(item).toLowerCase(), item.id);
    return index;
  }, [live]);

  const openLink = (title: string) => {
    const state = useStore.getState();
    const existing = titleIndex.get(title.toLowerCase());
    if (existing) state.openNote(existing);
    else void state.createNote({ title, folderId: note.folderId }).then((created) => state.openNote(created.id));
  };

  const addTag = () => {
    const tag = tagDraft.replace(/^#/, '').replace(/,/g, '').trim();
    setTagDraft('');
    if (tag && !note.tags.includes(tag)) updateNote(note.id, { tags: [...note.tags, tag] });
  };

  const onTagKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag();
    } else if (event.key === 'Backspace' && !tagDraft && note.tags.length) {
      updateNote(note.id, { tags: note.tags.slice(0, -1) });
    }
  };

  const purge = async () => {
    const confirmed = await backend().confirm(
      `Delete “${displayTitle(note)}” forever? This cannot be undone.`,
      'Delete forever',
    );
    if (confirmed) await useStore.getState().purgeNote(note.id);
  };

  const header = (
    <>
      <input
        className="note-title"
        aria-label="Title"
        placeholder="Untitled"
        readOnly={trashed}
        value={note.title}
        onChange={(event) => updateNote(note.id, { title: event.target.value })}
      />
      <div className="tag-row">
        {note.tags.map((tag) => (
          <span key={tag} className={`tag ${hueClass(hueFor(tag))}`}>
            {tag}
            {!trashed && (
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => updateNote(note.id, { tags: note.tags.filter((item) => item !== tag) })}
              >
                <X size={12} strokeWidth={1.5} />
              </button>
            )}
          </span>
        ))}
        {!trashed && (
          <input
            className="tag-input"
            aria-label="Add a tag"
            placeholder="Add tag"
            value={tagDraft}
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={onTagKey}
            onBlur={addTag}
          />
        )}
      </div>
    </>
  );

  return (
    <section className="editor-pane" aria-label="Note" style={{ ['--editor-measure' as string]: MEASURE[editorWidth] }}>
      {trashed ? (
        <div className="trash-banner">
          <span>In the trash since {formatDateTime(note.deletedAt!)}.</span>
          <button type="button" className="btn" onClick={() => void useStore.getState().restoreNote(note.id)}>
            <RotateCcw {...ICON} />
            Restore
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void purge()}>
            Delete forever
          </button>
        </div>
      ) : (
        <div className="editor-bar">
          <select
            className="select select-compact"
            aria-label="Folder"
            value={note.folderId ?? ''}
            onChange={(event) => updateNote(note.id, { folderId: event.target.value || null }, false)}
          >
            <option value="">{note.inbox ? 'Inbox' : 'No folder'}</option>
            {paths.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.path}
              </option>
            ))}
          </select>
          <span className="spacer" />
          <div className="segmented" role="group" aria-label="Editing mode">
            <button type="button" aria-pressed={mode === 'rich'} onClick={() => setMode('rich')}>
              Rich text
            </button>
            <button type="button" aria-pressed={mode === 'markdown'} onClick={() => setMode('markdown')}>
              Markdown
            </button>
          </div>
          <span className="divider" />
          <button
            type="button"
            className="icon-btn"
            title={note.favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-label="Favorite"
            aria-pressed={note.favorite}
            onClick={() => updateNote(note.id, { favorite: !note.favorite }, false)}
          >
            <Star {...ICON} fill={note.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Note details and links"
            aria-label="Details"
            aria-pressed={inspector}
            onClick={() => setPref('inspector', !inspector)}
          >
            <PanelRight {...ICON} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Move to trash"
            aria-label="Move to trash"
            onClick={() => void useStore.getState().trashNote(note.id)}
          >
            <Trash2 {...ICON} />
          </button>
        </div>
      )}

      {mode === 'rich' || trashed ? (
        <RichPane
          doc={note.doc}
          editable={!trashed}
          header={header}
          onChange={(doc) => updateNote(note.id, { doc })}
          exists={(title) => titleIndex.has(title.toLowerCase())}
          open={openLink}
        />
      ) : (
        <div className="editor-scroll scroll">
          <div className="editor-column">
            {header}
            <MarkdownEditor doc={note.doc} onChange={(doc) => updateNote(note.id, { doc })} />
          </div>
        </div>
      )}

      <footer className="editor-foot">
        <span className="num">{plural(words, 'word')}</span>
        <span className="num">{plural(note.text.length, 'character')}</span>
        {!trashed && (
          <span className={`state${saveState === 'error' ? ' is-error' : saveState === 'saving' ? ' is-saving' : ''}`} role="status">
            {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved. Retrying…' : 'Saved and encrypted'}
          </span>
        )}
      </footer>
    </section>
  );
}

function Inspector({ note, graph, live, folders }: PaneProps) {
  const openNote = useStore((state) => state.openNote);
  const byId = useMemo(() => new Map(live.map((item) => [item.id, item])), [live]);
  const outgoing = (graph.outgoing.get(note.id) ?? []).map((id) => byId.get(id)).filter((item) => item !== undefined);
  const incoming = (graph.incoming.get(note.id) ?? []).map((id) => byId.get(id)).filter((item) => item !== undefined);
  const missing = graph.unresolved.get(note.id) ?? [];
  const folder = folders.find((item) => item.id === note.folderId);
  const linked = outgoing.length + incoming.length > 0;

  return (
    <aside className="inspector scroll" aria-label="Note details">
      <section>
        <h2>Details</h2>
        <dl className="kv">
          <dt>Folder</dt>
          <dd>{folder?.name ?? (note.inbox ? 'Inbox' : 'None')}</dd>
          <dt>Created</dt>
          <dd className="num">{formatDateTime(note.createdAt)}</dd>
          <dt>Edited</dt>
          <dd className="num">{formatDateTime(note.updatedAt)}</dd>
          <dt>Words</dt>
          <dd className="num">{formatCount(wordCount(note.text))}</dd>
        </dl>
      </section>

      <section>
        <h2>Links from this note</h2>
        {outgoing.length + missing.length === 0 ? (
          <p className="none">None yet. Type [[ and a title to link a note.</p>
        ) : (
          <ul className="link-list">
            {outgoing.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => openNote(item.id)}>
                  {displayTitle(item)}
                </button>
              </li>
            ))}
            {missing.map((title) => (
              <li key={title}>
                <span className="missing">{title} (not created)</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Linked from</h2>
        {incoming.length === 0 ? (
          <p className="none">No other note links here.</p>
        ) : (
          <ul className="link-list">
            {incoming.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => openNote(item.id)}>
                  {displayTitle(item)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {linked && (
        <section>
          <h2>Around this note</h2>
          <Lattice notes={live} graph={graph} focusId={note.id} onOpen={openNote} />
          <button
            type="button"
            className="btn btn-quiet"
            style={{ width: '100%', marginTop: 8 }}
            onClick={() => useStore.getState().go({ kind: 'graph', focusId: note.id })}
          >
            Open in graph
          </button>
        </section>
      )}
    </aside>
  );
}
