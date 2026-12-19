import { useMemo, useState } from 'react';
import { liveNotes, useStore } from '../../app/store';
import { Lattice } from '../../components/Lattice';
import { buildGraph, degree } from '../../lib/graph';
import { displayTitle, formatCount, formatWhen, longDate, plural, snippet, wordCount } from '../../lib/text';

const RECENT_ROWS = 5;
const DAY_MS = 86_400_000;

export function Home() {
  const notes = useStore((state) => state.notes);
  const openNote = useStore((state) => state.openNote);
  const go = useStore((state) => state.go);
  const capture = useStore((state) => state.capture);
  const [draft, setDraft] = useState('');

  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);
  const stats = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date().setHours(0, 0, 0, 0);
    const words = live.map((note) => ({ note, count: wordCount(note.text) }));
    const longest = words.reduce<(typeof words)[number] | null>(
      (best, item) => (!best || item.count > best.count ? item : best),
      null,
    );
    const inbox = live.filter((note) => note.inbox);
    const oldestInbox = inbox.reduce<number | null>(
      (oldest, note) => (oldest === null || note.createdAt < oldest ? note.createdAt : oldest),
      null,
    );
    return {
      editedToday: live.filter((note) => note.updatedAt >= startOfToday).length,
      words: words.reduce((sum, item) => sum + item.count, 0),
      longest: longest && longest.count > 0 ? longest : null,
      unlinked: live.filter((note) => degree(graph, note.id) === 0).length,
      inbox: inbox.length,
      inboxAgeDays: oldestInbox === null ? null : Math.floor((now - oldestInbox) / DAY_MS),
    };
  }, [live, graph]);

  const saveDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    await capture({ title: '', text, tags: [] });
    setDraft('');
  };

  const inboxNote =
    stats.inboxAgeDays === null
      ? 'Nothing to file'
      : stats.inboxAgeDays === 0
        ? 'Oldest captured today'
        : `Oldest waiting ${plural(stats.inboxAgeDays, 'day')}`;

  return (
    <div className="canvas scroll">
      <div className="canvas-inner">
        <div className="title-row">
          <div>
            <h1>Home</h1>
            <p className="subline">
              {longDate()}.{' '}
              {stats.inbox > 0 ? (
                <>
                  {plural(stats.inbox, 'captured note')} {stats.inbox === 1 ? 'is' : 'are'} waiting to be filed.{' '}
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => go({ kind: 'notes', filter: { type: 'inbox' } })}
                  >
                    Review inbox
                  </button>
                </>
              ) : (
                'The inbox is clear.'
              )}
            </p>
          </div>
        </div>

        <div className="home-grid">
          <section className="panel stat-strip" aria-label="Vault summary">
            <div className="stat">
              <p className="stat-label">Notes</p>
              <p className={`stat-value num${live.length ? '' : ' is-zero'}`}>{formatCount(live.length)}</p>
              <p className="stat-note num">{formatCount(stats.editedToday)} edited today</p>
            </div>
            <div className="stat">
              <p className="stat-label">Words written</p>
              <p className={`stat-value num${stats.words ? '' : ' is-zero'}`}>{formatCount(stats.words)}</p>
              <p className="stat-note num">
                {stats.longest
                  ? `Longest: ${displayTitle(stats.longest.note).slice(0, 22)}, ${formatCount(stats.longest.count)}`
                  : 'Nothing written yet'}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">Links between notes</p>
              <p className={`stat-value num${graph.edgeCount ? '' : ' is-zero'}`}>{formatCount(graph.edgeCount)}</p>
              <p className="stat-note num">
                {stats.unlinked ? `${plural(stats.unlinked, 'note')} not linked yet` : 'Every note is linked'}
              </p>
            </div>
            <div className="stat">
              <p className="stat-label">In the inbox</p>
              <p className={`stat-value num${stats.inbox ? '' : ' is-zero'}`}>{formatCount(stats.inbox)}</p>
              <p className="stat-note num">{inboxNote}</p>
            </div>
          </section>

          <div className="home-left">
            <section className="panel composer" aria-label="Capture">
              <textarea
                aria-label="Capture a thought"
                placeholder="Capture a thought. It goes to the inbox."
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.ctrlKey) void saveDraft();
                }}
              />
              <div className="composer-foot">
                <span className="kbd">Ctrl Enter to save</span>
                <button type="button" className="btn btn-quiet" disabled={!draft.trim()} onClick={() => void saveDraft()}>
                  Save to inbox
                </button>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Recently edited</h2>
                {live.length > RECENT_ROWS && (
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => go({ kind: 'notes', filter: { type: 'all' } })}
                  >
                    View all {formatCount(live.length)}
                  </button>
                )}
              </div>
              <ul className="row-list">
                {live.slice(0, RECENT_ROWS).map((note) => (
                  <li key={note.id}>
                    <button type="button" className="recent-row" onClick={() => openNote(note.id)}>
                      <span className="title">{displayTitle(note)}</span>
                      <span className="when num">{formatWhen(note.updatedAt)}</span>
                      <span className="snippet">{snippet(note) || 'No more text'}</span>
                    </button>
                  </li>
                ))}
                {live.length === 0 && (
                  <li className="empty">No notes yet. Capture a thought above, or press Ctrl N to start writing.</li>
                )}
              </ul>
            </section>
          </div>

          <div className="home-right">
            <section className="panel lattice-card">
              <div className="panel-head">
                <h2>Connections</h2>
                <span className="meta num">{plural(graph.edgeCount, 'link')}</span>
              </div>
              <Lattice notes={live} graph={graph} onOpen={openNote} showList={graph.edgeCount > 0} />
              {graph.edgeCount === 0 && (
                <p className="lattice-caption">
                  Wrap a note's title in double square brackets to link two notes. Linked notes gather here around
                  the one with the most connections.
                </p>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
