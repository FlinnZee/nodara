import { useMemo } from 'react';
import { lastChange } from '../../app/books';
import { liveNotes, report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Mark } from '../../components/Mark';
import { TaskLine } from '../../components/TaskLine';
import { folderHue, hueClass, hueFor } from '../../lib/colour';
import { buildGraph, degree } from '../../lib/graph';
import { tasksIn } from '../../lib/tasks';
import { dateOf, dayKey, displayTitle, formatCount, formatWhen, plural, snippet, wordCount } from '../../lib/text';
import { buildGraphData } from '../graph/data';
import { GraphCanvas } from '../graph/GraphCanvas';
import { ShelfBook } from '../books/BooksView';

const RECENT_CARDS = 6;
const RECENT_BOOKS = 2;
const ACTIVITY_DAYS = 14;
const TOP_TAGS = 12;
const TOP_CONNECTED = 5;
const MAX_DUE = 5;

const shortDay = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function Home() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const books = useStore((state) => state.books);
  const today = useStore((state) => state.today);
  const draft = useStore((state) => state.draft);
  const { openNote, go, capture, createNote, openDay, setDraft } = useStore.getState();

  const now = dateOf(today);
  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);
  const map = useMemo(() => buildGraphData(live, folders, graph, { includeUnlinked: false }), [live, folders, graph]);
  const folderById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);

  const stats = useMemo(() => {
    const words = live.map((note) => ({ note, count: wordCount(note.text) }));
    const longest = words.reduce<(typeof words)[number] | null>((best, item) => (!best || item.count > best.count ? item : best), null);

    // Each note counts once, on the day it was last edited.
    const days = Array.from({ length: ACTIVITY_DAYS }, (_, index) => {
      const date = dateOf(today);
      date.setDate(date.getDate() - (ACTIVITY_DAYS - 1 - index));
      return { key: dayKey(date), date, count: 0 };
    });
    const byKey = new Map(days.map((day) => [day.key, day]));
    for (const note of live) {
      const day = byKey.get(dayKey(new Date(note.updatedAt)));
      if (day) day.count += 1;
    }

    const tagCounts = new Map<string, number>();
    for (const note of live) for (const tag of note.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);

    return {
      words: words.reduce((sum, item) => sum + item.count, 0),
      longest: longest && longest.count > 0 ? longest : null,
      linked: live.filter((note) => degree(graph, note.id) > 0).length,
      inbox: live.filter((note) => note.inbox),
      days,
      busiest: Math.max(1, ...days.map((day) => day.count)),
      recentlyEdited: days.reduce((sum, day) => sum + day.count, 0),
      tags: [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_TAGS),
      connected: [...map.nodes].sort((a, b) => b.degree - a.degree).slice(0, TOP_CONNECTED),
    };
  }, [live, graph, map, today]);

  const due = useMemo(
    () =>
      live
        .flatMap(tasksIn)
        .filter((task) => !task.done && task.due !== null && task.due <= today)
        .sort((a, b) => a.due!.localeCompare(b.due!)),
    [live, today],
  );

  const shelf = useMemo(
    () =>
      Object.values(books)
        .filter((book) => book.deletedAt === null)
        .map((book) => ({ book, changed: lastChange(book, notes) }))
        .sort((a, b) => b.changed - a.changed),
    [books, notes],
  );

  const newNote = () => report(createNote().then((note) => openNote(note.id)));

  const waiting = [
    due.length > 0 && `${plural(due.length, 'task')} due`,
    stats.inbox.length > 0 && `${plural(stats.inbox.length, 'captured note')} to file`,
  ].filter(Boolean);
  const editedToday = stats.days[ACTIVITY_DAYS - 1].count;
  const mostLinks = stats.connected[0]?.degree ?? 0;

  return (
    <div className="page scroll">
      <div className="home">
        <section className="hero">
          <div className="hero-copy">
            <h1>
              {now.toLocaleDateString('en-GB', { weekday: 'long' })}
              <br />
              {now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
            </h1>
            <p className="lead">
              {live.length === 0
                ? 'Your vault is empty. Write the first note, or catch a thought below.'
                : waiting.length > 0
                  ? `${waiting.join(' and ')}.`
                  : 'Nothing is due and the inbox is clear.'}
            </p>
            <div className="button-row">
              <button type="button" className="btn btn-primary" onClick={newNote}>
                <Icon name="write" />
                New note
              </button>
              <button type="button" className="btn" onClick={() => report(openDay(dayKey()))}>
                <Icon name="daily" />
                Today's note
              </button>
              {stats.inbox.length > 0 && (
                <button type="button" className="btn" onClick={() => go({ kind: 'notes', filter: { type: 'inbox' } })}>
                  <Icon name="inbox" />
                  Sort the inbox
                </button>
              )}
            </div>
          </div>
          {/* Two or three dots do not make a map; the mark stands in until there is one. */}
          {map.edges.length > 2 ? (
            <button type="button" className="hero-map" aria-label="Open the graph" onClick={() => go({ kind: 'graph' })}>
              <GraphCanvas nodes={map.nodes} edges={map.edges} mode="galaxy" interactive={false} labels={false} label="Your linked notes, turning slowly" />
              <span>
                Open graph
                <Icon name="right" size={14} />
              </span>
            </button>
          ) : (
            <div className="hero-map">
              <Mark size={170} />
            </div>
          )}
        </section>

        <section className="figures" aria-label="Vault summary">
          <button type="button" onClick={() => go({ kind: 'notes', filter: { type: 'all' } })}>
            <strong>{formatCount(live.length)}</strong> {live.length === 1 ? 'note' : 'notes'}
            <span>{editedToday ? `${formatCount(editedToday)} edited today` : 'None edited today'}</span>
          </button>
          <button type="button" onClick={() => (stats.longest ? openNote(stats.longest.note.id) : newNote())}>
            <strong>{formatCount(stats.words)}</strong> words
            <span>{stats.longest ? `Longest: ${displayTitle(stats.longest.note)}` : 'Nothing written yet'}</span>
          </button>
          <button type="button" onClick={() => go({ kind: 'graph' })}>
            <strong>{formatCount(graph.edgeCount)}</strong> {graph.edgeCount === 1 ? 'link' : 'links'}
            <span>
              <i className="meter" style={{ ['--part' as string]: live.length ? stats.linked / live.length : 0 }} />
              {formatCount(stats.linked)} of {formatCount(live.length)} notes
            </span>
          </button>
        </section>

        <div className="home-columns">
          <div className="home-main">
            <section className="composer" aria-label="Capture">
              {draft.title && <strong>{draft.title}</strong>}
              <textarea
                aria-label="Capture a thought"
                placeholder="Catch a thought. It goes to the inbox."
                value={draft.text}
                onChange={(event) => setDraft({ text: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.ctrlKey) report(capture());
                }}
              />
              <footer>
                <kbd>Ctrl Enter</kbd>
                <button type="button" className="btn btn-primary" disabled={!draft.text.trim()} onClick={() => report(capture())}>
                  Save to inbox
                </button>
              </footer>
            </section>

            {due.length > 0 && (
              <section>
                <div className="section-head">
                  <h2>Due</h2>
                  <button type="button" className="text-btn" onClick={() => go({ kind: 'tasks' })}>
                    All tasks
                  </button>
                </div>
                <div className="due-list">
                  {due.slice(0, MAX_DUE).map((task) => (
                    <TaskLine key={`${task.noteId}-${task.index}`} task={task} />
                  ))}
                </div>
              </section>
            )}

            {shelf.length > 0 && (
              <section>
                <div className="section-head">
                  <h2>Books</h2>
                  <button type="button" className="text-btn" onClick={() => go({ kind: 'books' })}>
                    {shelf.length > RECENT_BOOKS ? `All ${formatCount(shelf.length)}` : 'All books'}
                  </button>
                </div>
                <div className="shelf is-small">
                  {shelf.slice(0, RECENT_BOOKS).map(({ book, changed }) => (
                    <ShelfBook key={book.id} book={book} changed={changed} />
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="section-head">
                <h2>Recently edited</h2>
                {live.length > RECENT_CARDS && (
                  <button type="button" className="text-btn" onClick={() => go({ kind: 'notes', filter: { type: 'all' } })}>
                    All {formatCount(live.length)}
                  </button>
                )}
              </div>
              {live.length === 0 && <p className="quiet">No notes yet. Press Ctrl N to start writing.</p>}
              <div className="note-cards">
                {live.slice(0, RECENT_CARDS).map((note) => {
                  const folder = note.folderId ? folderById.get(note.folderId) : undefined;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      className={`note-card ${hueClass(folder ? folderHue(folder) : 'grey')}`}
                      onClick={() => openNote(note.id)}
                    >
                      <strong>{displayTitle(note)}</strong>
                      <span className="note-card-text">{snippet(note, 160) || 'No more text'}</span>
                      <span className="note-card-foot">
                        <Icon name={note.inbox ? 'inbox' : 'folder'} size={15} filled />
                        {folder?.name ?? (note.inbox ? 'Inbox' : 'No folder')}
                        <time>{formatWhen(note.updatedAt)}</time>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="home-side">
            <section>
              <div className="section-head">
                <h2>Last {ACTIVITY_DAYS} days</h2>
                <span className="quiet">{plural(stats.recentlyEdited, 'note')} edited</span>
              </div>
              <div className="bars" role="group" aria-label="Notes by the day they were last edited">
                {stats.days.map((day, index) => (
                  <button
                    key={day.key}
                    type="button"
                    className={index === ACTIVITY_DAYS - 1 ? 'is-today' : undefined}
                    style={{ ['--h' as string]: day.count / stats.busiest, ['--i' as string]: index }}
                    title={`${shortDay(day.date)}: ${plural(day.count, 'note')}`}
                    aria-label={`${shortDay(day.date)}, ${plural(day.count, 'note')}. Open in the calendar`}
                    onClick={() => go({ kind: 'calendar', day: day.key })}
                  >
                    <i />
                  </button>
                ))}
              </div>
              <div className="bars-axis">
                <span>{shortDay(stats.days[0].date)}</span>
                <span>Today</span>
              </div>
            </section>

            <section>
              <div className="section-head">
                <h2>Most connected</h2>
              </div>
              {mostLinks === 0 ? (
                <p className="quiet">Wrap a note's title in double square brackets to link two notes. The most linked ones gather here.</p>
              ) : (
                <ul className="rank">
                  {stats.connected.map((node) => (
                    <li key={node.id}>
                      <button type="button" className={hueClass(node.hue)} title={plural(node.degree, 'link')} onClick={() => openNote(node.id)}>
                        <span>{node.title}</span>
                        <b>{node.degree}</b>
                        <i style={{ width: `${(node.degree / mostLinks) * 100}%` }} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {stats.tags.length > 0 && (
              <section>
                <div className="section-head">
                  <h2>Tags</h2>
                </div>
                <div className="tag-line">
                  {stats.tags.map(([tag, count]) => (
                    <button key={tag} type="button" className={`tag ${hueClass(hueFor(tag))}`} onClick={() => go({ kind: 'notes', filter: { type: 'tag', tag } })}>
                      {tag}
                      <span>{count}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
