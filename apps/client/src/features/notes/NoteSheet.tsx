import { lazy, Suspense, useMemo, useState, type KeyboardEvent } from 'react';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { Segmented } from '../../components/Segmented';
import { backend } from '../../lib/backend';
import { folderHue, hueClass, hueFor } from '../../lib/colour';
import { toTextOnEnter } from '../../lib/focus';
import { indexTitles, type LinkGraph } from '../../lib/graph';
import { displayTitle, formatDateTime, plural, wordCount } from '../../lib/text';
import type { EditorWidth, Folder, Note } from '../../lib/types';
import { Details } from './Details';
import { History } from './History';
import { RichPane } from './RichEditor';

const MEASURE: Record<EditorWidth, string> = { narrow: '600px', medium: '700px', wide: '880px' };

/** Folders as "Parent / Child" paths, sorted for a flat picker. */
function folderPaths(folders: Folder[]): { folder: Folder; path: string }[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (folder: Folder): string => {
    const parent = folder.parentId ? byId.get(folder.parentId) : undefined;
    return parent ? `${pathOf(parent)} / ${folder.name}` : folder.name;
  };
  return folders.map((folder) => ({ folder, path: pathOf(folder) })).sort((a, b) => a.path.localeCompare(b.path));
}

export interface SheetProps {
  note: Note;
  folders: Folder[];
  graph: LinkGraph;
  live: Note[];
}

// Loaded on first use: most notes are written in the text view.
const MarkdownEditor = lazy(() => import('./MarkdownEditor').then((module) => ({ default: module.MarkdownEditor })));

/** One open note: its bar of actions, the text, and its details beside it. */
export function NoteSheet({ note, folders, graph, live, beside = false }: SheetProps & { beside?: boolean }) {
  const details = useStore((state) => state.prefs.inspector);
  const editorWidth = useStore((state) => state.prefs.editorWidth);
  const focused = useStore((state) => state.focused);
  const hasBeside = useStore((state) => state.besideId !== null && !state.focused);
  const { updateNote, setPref, openNote, openBeside, setFocused, trashNote } = useStore.getState();
  const [mode, setMode] = useState<'rich' | 'markdown'>('rich');
  const [history, setHistory] = useState(false);
  /** Bumped when the document changes from outside the editor, which reads it only once. */
  const [edition, setEdition] = useState(0);
  const [tagDraft, setTagDraft] = useState('');

  const trashed = note.deletedAt !== null;
  const paths = useMemo(() => folderPaths(folders), [folders]);
  const words = useMemo(() => wordCount(note.text), [note.text]);
  const home = paths.find(({ folder }) => folder.id === note.folderId);
  const linkable = useMemo(() => live.filter((item) => item.id !== note.id), [live, note.id]);

  const titles = useMemo(() => indexTitles(live), [live]);
  const noteFor = (title: string) => {
    const id = titles.get(title.toLowerCase());
    return id === undefined ? undefined : useStore.getState().notes[id];
  };

  const openLink = async (title: string, toSide: boolean) => {
    const state = useStore.getState();
    const { id } = noteFor(title) ?? (await state.createNote({ title, folderId: note.folderId }));
    if (toSide) openBeside(id);
    else openNote(id);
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
    if (confirmed) await useStore.getState().purgeNotes([note.id]);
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
        onKeyDown={toTextOnEnter}
      />
      <div className="tags">
        {note.tags.map((tag) => (
          <span key={tag} className={`tag ${hueClass(hueFor(tag))}`}>
            {tag}
            {!trashed && (
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => updateNote(note.id, { tags: note.tags.filter((item) => item !== tag) })}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </span>
        ))}
        {!trashed && (
          <input
            aria-label="Add a tag"
            placeholder="Add a tag"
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
    <article
      className={`sheet${beside ? ' is-beside' : ''}`}
      aria-label={displayTitle(note)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !history) return;
        event.preventDefault();
        setHistory(false);
      }}
      style={{ ['--measure' as string]: MEASURE[editorWidth] }}
    >
      {trashed ? (
        <div className="sheet-bar is-trash">
          <span>In the trash since {formatDateTime(note.deletedAt!)}</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => report(useStore.getState().restoreNote(note.id))}>
            Restore
          </button>
          <button type="button" className="btn is-danger" onClick={() => report(purge())}>
            Delete forever
          </button>
        </div>
      ) : (
        <div className="sheet-bar">
          <Pop
            label="Move to a folder"
            className={`sheet-home ${hueClass(home ? folderHue(home.folder) : 'grey')}`}
            trigger={
              <>
                <i className="dot" />
                <span>{home?.path ?? (note.inbox ? 'Inbox' : 'No folder')}</span>
              </>
            }
          >
            {(close) => (
              <div className="menu scroll">
                {[{ folder: null, path: 'No folder' }, ...paths].map(({ folder, path }) => (
                  <button
                    key={folder?.id ?? 'none'}
                    type="button"
                    className={hueClass(folder ? folderHue(folder) : 'grey')}
                    aria-pressed={(folder?.id ?? null) === note.folderId}
                    onClick={() => {
                      updateNote(note.id, { folderId: folder?.id ?? null, inbox: false }, false);
                      close();
                    }}
                  >
                    <i className="dot" />
                    {path}
                  </button>
                ))}
              </div>
            )}
          </Pop>
          <span className="spacer" />
          {history ? (
            <button type="button" className="btn" onClick={() => setHistory(false)}>
              Back to the note
            </button>
          ) : (
            <Segmented<'rich' | 'markdown'>
              label="Editing mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'rich', label: 'Text' },
                { value: 'markdown', label: 'Markdown' },
              ]}
            />
          )}
          <button
            type="button"
            className="icon-btn"
            title={note.favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-label="Favorite"
            aria-pressed={note.favorite}
            onClick={() => updateNote(note.id, { favorite: !note.favorite }, false)}
          >
            <Icon name="star" filled={note.favorite} />
          </button>
          <button type="button" className="icon-btn" title="Earlier versions" aria-label="Earlier versions" aria-pressed={history} onClick={() => setHistory(!history)}>
            <Icon name="history" />
          </button>
          {!beside && (
            <>
              {!hasBeside && (
                <Pop label="Open another note beside this one" trigger={<Icon name="beside" />} align="end">
                  {(close) => (
                    <div className="menu scroll">
                      {linkable.slice(0, 12).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            close();
                            openBeside(item.id);
                          }}
                        >
                          <span className="label">{displayTitle(item)}</span>
                        </button>
                      ))}
                      {linkable.length === 0 && <p className="quiet">There is no other note yet.</p>}
                    </div>
                  )}
                </Pop>
              )}
              <button type="button" className="icon-btn" title="Focus (Ctrl .)" aria-label="Focus" aria-pressed={focused} onClick={() => setFocused(!focused)}>
                <Icon name="focus" />
              </button>
              {!hasBeside && (
                <button type="button" className="icon-btn is-mirrored" title="Outline and links" aria-label="Outline and links" aria-pressed={details} onClick={() => setPref('inspector', !details)}>
                  <Icon name="details" />
                </button>
              )}
            </>
          )}
          <button type="button" className="icon-btn" title="Move to trash" aria-label="Move to trash" onClick={() => report(trashNote(note.id))}>
            <Icon name="trash" />
          </button>
          {beside && (
            <button type="button" className="icon-btn" title="Close this note" aria-label="Close this note" onClick={() => openBeside(null)}>
              <Icon name="close" />
            </button>
          )}
        </div>
      )}

      <div className="sheet-body">
        <div className="sheet-main">
          {history ? (
            <History
              note={note}
              onRestored={() => {
                setHistory(false);
                setEdition(edition + 1);
              }}
            />
          ) : mode === 'rich' || trashed ? (
            <RichPane
              key={edition}
              doc={note.doc}
              editable={!trashed}
              notes={linkable}
              header={header}
              onChange={(doc) => updateNote(note.id, { doc })}
              noteFor={noteFor}
              open={(title, toSide) => report(openLink(title, toSide))}
            />
          ) : (
            <div className="sheet-scroll scroll">
              <div className="sheet-column">
                {header}
                <Suspense>
                  <MarkdownEditor key={edition} doc={note.doc} onChange={(doc) => updateNote(note.id, { doc })} />
                </Suspense>
              </div>
            </div>
          )}
          {!history && (
            <footer className="sheet-foot">
              {plural(words, 'word')}
              {words > 0 && `, about ${plural(Math.max(1, Math.round(words / 230)), 'minute')} to read`}
            </footer>
          )}
        </div>
        {details && !focused && !trashed && !hasBeside && <Details note={note} graph={graph} live={live} folders={folders} />}
      </div>
    </article>
  );
}
