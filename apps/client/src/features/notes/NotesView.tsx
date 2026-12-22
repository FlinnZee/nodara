import { useEffect, useMemo } from 'react';
import { liveNotes, report, useStore, type SortOrder } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { backend } from '../../lib/backend';
import { folderHue, hueClass } from '../../lib/colour';
import { buildGraph } from '../../lib/graph';
import { dayKey, displayTitle, formatCount, formatWhen, plural, snippet } from '../../lib/text';
import type { Note, NoteFilter } from '../../lib/types';
import { NoteSheet } from './NoteSheet';

function matches(note: Note, filter: NoteFilter): boolean {
  if (note.book) return false;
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

const EMPTY_LIST: Record<NoteFilter['type'], string> = {
  all: 'No notes yet. Press Ctrl N to write the first one.',
  inbox: 'The inbox is clear. Captured notes wait here until you put them in a folder.',
  favorites: 'No favorites yet. Star a note to keep it here.',
  daily: "No daily notes yet. Today's is one click away.",
  trash: 'The trash is empty.',
  folder: 'This folder is empty.',
  tag: 'No notes carry this tag.',
};

const SORTS: [SortOrder, string][] = [
  ['updated', 'Last edited'],
  ['created', 'Date created'],
  ['title', 'Title'],
];

export function NotesView({ filter }: { filter: NoteFilter }) {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const selectedId = useStore((state) => state.selectedId);
  const besideId = useStore((state) => state.besideId);
  const focused = useStore((state) => state.focused);
  const sort = useStore((state) => state.prefs.sort);
  const { select, setPref, openDay } = useStore.getState();

  const listed = useMemo(
    () => sortNotes(Object.values(notes).filter((note) => matches(note, filter)), sort),
    [notes, filter, sort],
  );
  const selected = selectedId ? notes[selectedId] : undefined;
  const beside = besideId && !focused ? notes[besideId] : undefined;
  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);

  // Keep a note open whenever the list has one, so the page is never blank by accident.
  useEffect(() => {
    if (!selected && listed.length > 0) select(listed[0].id);
  }, [selected, listed, select]);

  const folder = filter.type === 'folder' ? folders.find((item) => item.id === filter.id) : undefined;
  const heading = {
    all: 'All notes',
    favorites: 'Favorites',
    daily: 'Daily notes',
    tag: filter.type === 'tag' ? filter.tag : '',
    inbox: 'Inbox',
    trash: 'Trash',
    folder: folder?.name ?? 'Folder',
  }[filter.type];

  const emptyTrash = async () => {
    const confirmed = await backend().confirm(
      `Delete ${plural(listed.length, 'note')} in the trash forever? This cannot be undone.`,
      'Delete forever',
    );
    if (confirmed) await useStore.getState().purgeNotes(listed.map((note) => note.id));
  };
  const shared = { folders, graph, live };

  return (
    <div className={`notes${beside ? ' has-beside' : ''}`}>
      {!focused && (
        <section className="list" aria-label={heading}>
          <header>
            <h1>
              {heading} <span className="count">{formatCount(listed.length)}</span>
            </h1>
            {filter.type === 'trash' ? (
              listed.length > 0 && (
                <button type="button" className="btn is-danger" onClick={() => report(emptyTrash())}>
                  Empty trash
                </button>
              )
            ) : (
              <Pop label="Sort notes" className="list-sort" align="end" trigger={SORTS.find(([id]) => id === sort)![1]}>
                {(close) => (
                  <div className="menu">
                    {SORTS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={id === sort}
                        onClick={() => {
                          setPref('sort', id);
                          close();
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </Pop>
            )}
          </header>
          <div className="rows scroll">
            {listed.map((note) => {
              const home = folders.find((item) => item.id === note.folderId);
              return (
                <button
                  key={note.id}
                  type="button"
                  className={`row ${hueClass(home ? folderHue(home) : 'grey')}`}
                  aria-current={note.id === selectedId ? 'true' : undefined}
                  onClick={(event) => (event.ctrlKey ? useStore.getState().openBeside(note.id) : select(note.id))}
                >
                  <strong>
                    <span>{displayTitle(note)}</span>
                    {note.favorite && <Icon name="star" size={12} filled />}
                  </strong>
                  <span className="row-text">{snippet(note, 110)}</span>
                  <span className="row-foot">
                    <Icon name={note.inbox ? 'inbox' : 'folder'} size={14} filled />
                    {home?.name ?? (note.inbox ? 'Inbox' : 'No folder')}
                    <time>{formatWhen(note.deletedAt ?? (sort === 'created' ? note.createdAt : note.updatedAt))}</time>
                  </span>
                </button>
              );
            })}
            {listed.length === 0 && <p className="quiet">{EMPTY_LIST[filter.type]}</p>}
            {filter.type === 'daily' && (
              <button type="button" className="text-btn" onClick={() => report(openDay(dayKey()))}>
                Open today's note
              </button>
            )}
          </div>
        </section>
      )}

      {selected ? (
        <NoteSheet key={selected.id} note={selected} {...shared} />
      ) : (
        <div className="no-sheet">
          <p>{listed.length ? 'Choose a note to open it.' : EMPTY_LIST[filter.type]}</p>
        </div>
      )}
      {beside && beside.deletedAt === null && <NoteSheet key={`beside-${beside.id}`} note={beside} {...shared} beside />}
    </div>
  );
}
