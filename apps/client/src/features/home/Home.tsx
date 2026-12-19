import { ArrowRight, CalendarPlus, FileText, Inbox, Link2, Orbit, Plus, Type, Zap } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { liveNotes, useStore } from '../../app/store';
import { CountUp } from '../../components/CountUp';
import { Mark } from '../../components/Mark';
import { hueClass, hueFor, type Hue } from '../../lib/colour';
import { buildGraph, degree } from '../../lib/graph';
import { displayTitle, formatCount, formatWhen, longDate, plural, snippet, wordCount } from '../../lib/text';
import { GraphCanvas } from '../graph/GraphCanvas';
import { buildGraphData } from '../graph/model';

const RECENT_CARDS = 6;
const ACTIVITY_DAYS = 14;
const TOP_TAGS = 12;
const TOP_CONNECTED = 5;
const DAY_MS = 86_400_000;
const ICON = { size: 18, strokeWidth: 1.6 } as const;

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

interface StatProps {
  hue: Hue;
  icon: ReactNode;
  label: string;
  value: number;
  note: string;
  index: number;
  onClick(): void;
}

function Stat({ hue, icon, label, value, note, index, onClick }: StatProps) {
  return (
    <button type="button" className={`stat-card ${hueClass(hue)}`} style={{ ['--i' as string]: index }} onClick={onClick}>
      <span className="icon-chip">{icon}</span>
      <span className="stat-label">{label}</span>
      <span className={`stat-value num${value ? '' : ' is-zero'}`}>
        <CountUp value={value} />
      </span>
      <span className="stat-note num">{note}</span>
    </button>
  );
}

export function Home() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const openNote = useStore((state) => state.openNote);
  const go = useStore((state) => state.go);
  const capture = useStore((state) => state.capture);
  const [draft, setDraft] = useState('');

  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);
  const map = useMemo(() => buildGraphData(live, folders, graph, 'folder', false), [live, folders, graph]);
  const folderName = useMemo(() => new Map(folders.map((folder) => [folder.id, folder.name])), [folders]);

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

    // Each note counts once, on the day it was last edited.
    const days = Array.from({ length: ACTIVITY_DAYS }, (_, index) => ({
      start: startOfToday - (ACTIVITY_DAYS - 1 - index) * DAY_MS,
      count: 0,
    }));
    for (const note of live) {
      const slot = Math.floor((note.updatedAt - days[0].start) / DAY_MS);
      if (slot >= 0 && slot < ACTIVITY_DAYS) days[slot].count += 1;
    }

    const tagCounts = new Map<string, number>();
    for (const note of live) for (const tag of note.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);

    return {
      editedToday: live.filter((note) => note.updatedAt >= startOfToday).length,
      words: words.reduce((sum, item) => sum + item.count, 0),
      longest: longest && longest.count > 0 ? longest : null,
      unlinked: live.filter((note) => degree(graph, note.id) === 0).length,
      inbox: inbox.length,
      inboxAgeDays: oldestInbox === null ? null : Math.floor((now - oldestInbox) / DAY_MS),
      days,
      busiest: Math.max(1, ...days.map((day) => day.count)),
      recentlyEdited: days.reduce((sum, day) => sum + day.count, 0),
      tags: [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_TAGS),
      connected: [...map.nodes].sort((a, b) => b.degree - a.degree).slice(0, TOP_CONNECTED),
    };
  }, [live, graph, map]);

  const saveDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    await capture({ title: '', text, tags: [] });
    setDraft('');
  };

  const newNote = () => void useStore.getState().createNote().then((note) => openNote(note.id));
  const inboxNote =
    stats.inboxAgeDays === null
      ? 'Nothing to file'
      : stats.inboxAgeDays === 0
        ? 'Oldest captured today'
        : `Oldest waiting ${plural(stats.inboxAgeDays, 'day')}`;
  const mostLinks = stats.connected[0]?.degree ?? 0;

  return (
    <div className="canvas scroll">
      <div className="canvas-inner home stagger">
        <section className="hero" style={{ ['--i' as string]: 0 }}>
          <div className="hero-copy">
            <p className="hero-date">{longDate()}</p>
            <h1>
              <span className="grad-text">{greeting()}.</span>
            </h1>
            <p className="hero-line">
              {stats.inbox > 0
                ? `${plural(stats.inbox, 'captured note')} ${stats.inbox === 1 ? 'is' : 'are'} waiting in the inbox to be filed.`
                : live.length === 0
                  ? 'Your vault is empty. Write the first note, or capture a thought below.'
                  : 'The inbox is clear. Pick up where you left off.'}
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary" onClick={newNote}>
                <Plus {...ICON} />
                New note
              </button>
              <button type="button" className="btn" onClick={() => useStore.getState().setCaptureOpen(true)}>
                <Zap {...ICON} />
                Quick capture
              </button>
              <button type="button" className="btn" onClick={() => void useStore.getState().openToday()}>
                <CalendarPlus {...ICON} />
                Today's note
              </button>
              {stats.inbox > 0 && (
                <button type="button" className="btn" onClick={() => go({ kind: 'notes', filter: { type: 'inbox' } })}>
                  <Inbox {...ICON} />
                  Review inbox
                </button>
              )}
            </div>
          </div>
          <div className="hero-map">
            {map.edges.length > 0 ? (
              <>
                <GraphCanvas nodes={map.nodes} edges={map.edges} mode="3d" interactive={false} label="Your linked notes, turning slowly" />
                <button type="button" className="hero-map-link" onClick={() => go({ kind: 'graph' })}>
                  <Orbit size={15} strokeWidth={1.6} />
                  Open graph
                  <ArrowRight size={15} strokeWidth={1.6} />
                </button>
              </>
            ) : (
              <Mark size={190} alive />
            )}
          </div>
        </section>

        <section className="stat-row" aria-label="Vault summary" style={{ ['--i' as string]: 1 }}>
          <Stat
            index={0}
            hue="blue"
            icon={<FileText {...ICON} />}
            label="Notes"
            value={live.length}
            note={`${formatCount(stats.editedToday)} edited today`}
            onClick={() => go({ kind: 'notes', filter: { type: 'all' } })}
          />
          <Stat
            index={1}
            hue="green"
            icon={<Type {...ICON} />}
            label="Words written"
            value={stats.words}
            note={
              stats.longest
                ? `Longest: ${displayTitle(stats.longest.note).slice(0, 20)}, ${formatCount(stats.longest.count)}`
                : 'Nothing written yet'
            }
            onClick={() => (stats.longest ? openNote(stats.longest.note.id) : newNote())}
          />
          <Stat
            index={2}
            hue="violet"
            icon={<Link2 {...ICON} />}
            label="Links between notes"
            value={graph.edgeCount}
            note={stats.unlinked ? `${plural(stats.unlinked, 'note')} not linked yet` : 'Every note is linked'}
            onClick={() => go({ kind: 'graph' })}
          />
          <Stat
            index={3}
            hue="amber"
            icon={<Inbox {...ICON} />}
            label="In the inbox"
            value={stats.inbox}
            note={inboxNote}
            onClick={() => go({ kind: 'notes', filter: { type: 'inbox' } })}
          />
        </section>

        <div className="home-columns" style={{ ['--i' as string]: 2 }}>
          <div className="home-main">
            <section className="panel composer" aria-label="Capture">
              <span className="icon-chip hue-orange">
                <Zap {...ICON} />
              </span>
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
                <button type="button" className="btn btn-primary" disabled={!draft.trim()} onClick={() => void saveDraft()}>
                  Save to inbox
                </button>
              </div>
            </section>

            <section>
              <div className="section-head">
                <h2>Recently edited</h2>
                {live.length > RECENT_CARDS && (
                  <button type="button" className="btn-text" onClick={() => go({ kind: 'notes', filter: { type: 'all' } })}>
                    View all {formatCount(live.length)}
                  </button>
                )}
              </div>
              {live.length === 0 ? (
                <p className="empty">No notes yet. Capture a thought above, or press Ctrl N to start writing.</p>
              ) : (
                <div className="note-cards">
                  {live.slice(0, RECENT_CARDS).map((note, index) => (
                    <button
                      key={note.id}
                      type="button"
                      className={`note-card ${hueClass(note.folderId ? hueFor(note.folderId) : 'slate')}`}
                      style={{ ['--i' as string]: index }}
                      onClick={() => openNote(note.id)}
                    >
                      <span className="title">{displayTitle(note)}</span>
                      <span className="snippet">{snippet(note, 160) || 'No more text'}</span>
                      <span className="meta">
                        {note.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className={`chip ${hueClass(hueFor(tag))}`}>
                            {tag}
                          </span>
                        ))}
                        <span className="where">
                          {note.folderId ? folderName.get(note.folderId) : note.inbox ? 'Inbox' : ''}
                        </span>
                        <span className="when num">{formatWhen(note.updatedAt)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="home-side">
            <section className="panel side-card">
              <div className="section-head">
                <h2>Last {ACTIVITY_DAYS} days</h2>
                <span className="meta num">{plural(stats.recentlyEdited, 'note')} edited</span>
              </div>
              <div className="bars" role="img" aria-label={`Notes by the day they were last edited, over ${ACTIVITY_DAYS} days`}>
                {stats.days.map((day, index) => (
                  <span
                    key={day.start}
                    className={index === ACTIVITY_DAYS - 1 ? 'is-today' : undefined}
                    style={{ ['--h' as string]: day.count / stats.busiest, ['--i' as string]: index }}
                    title={`${new Date(day.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${plural(day.count, 'note')}`}
                  />
                ))}
              </div>
              <div className="bars-axis">
                <span>{new Date(stats.days[0].start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                <span>Today</span>
              </div>
            </section>

            <section className="panel side-card">
              <div className="section-head">
                <h2>Most connected</h2>
                {mostLinks > 0 && (
                  <button type="button" className="btn-text" onClick={() => go({ kind: 'graph' })}>
                    Open graph
                  </button>
                )}
              </div>
              {mostLinks === 0 ? (
                <p className="side-empty">
                  Wrap a note's title in double square brackets to link two notes. The most linked notes gather here.
                </p>
              ) : (
                <ul className="rank">
                  {stats.connected.map((node) => (
                    <li key={node.id}>
                      <button type="button" className={hueClass(node.hue)} onClick={() => openNote(node.id)}>
                        <span className="name">{node.title}</span>
                        <span className="links num">{node.degree}</span>
                        <span className="track">
                          <i style={{ width: `${(node.degree / mostLinks) * 100}%` }} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {stats.tags.length > 0 && (
              <section className="panel side-card">
                <div className="section-head">
                  <h2>Tags</h2>
                </div>
                <div className="tag-cloud">
                  {stats.tags.map(([tag, count]) => (
                    <button
                      key={tag}
                      type="button"
                      className={`chip ${hueClass(hueFor(tag))}`}
                      onClick={() => go({ kind: 'notes', filter: { type: 'tag', tag } })}
                    >
                      {tag}
                      <span className="num">{count}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
