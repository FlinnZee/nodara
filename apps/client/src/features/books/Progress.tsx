import { useMemo } from 'react';
import { openBook, type BookData } from '../../app/books';
import { changeBook, useStore } from '../../app/store';
import { Check } from '../../components/Check';
import { manuscriptWords, netWords, progressOf, wordsBelow } from '../../lib/book/progress';
import { linesOf, within } from '../../lib/book/tree';
import { hueClass } from '../../lib/colour';
import { addDays, dateOf, formatCount, formatDateTime, plural } from '../../lib/text';
import { NumberField } from './fields';
import { namesOf, STATUS } from './labels';

const CHART_DAYS = 30;
const RECENT_SESSIONS = 8;

const shortDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const minutes = (count: number) => (count < 60 ? plural(count, 'minute') : `${Math.floor(count / 60)} h ${count % 60} min`);

export function Progress({ data }: { data: BookData }) {
  const { book, items } = data;
  const today = useStore((state) => state.today);
  const { names } = useMemo(() => namesOf(data), [data]);
  const total = manuscriptWords(book.tree, items);
  const now = progressOf(book, total, today, Date.now());
  const days = Array.from({ length: CHART_DAYS }, (_, index) => {
    const day = addDays(today, index - CHART_DAYS + 1);
    return { day, words: netWords(book.totals, day) };
  });
  const most = Math.max(1, ...days.map(({ words }) => Math.abs(words)));
  const falls = days.some(({ words }) => words < 0);
  const chapters = linesOf('manuscript', book.tree.manuscript).filter(({ id }) => items[id]?.book.kind === 'chapter');
  const longest = Math.max(1, ...chapters.map((line) => Math.max(items[line.id].book.target ?? 0, wordsBelow(within({ id: line.id, children: line.children }), items))));
  const set = (patch: Partial<typeof book>) => changeBook(book.id, () => patch);

  const outlook = (() => {
    if (book.targetWords === null) return 'Set a target to see how far there is to go.';
    if (now.left === 0) return 'The target is reached.';
    if (now.daysLeft !== null && now.daysLeft < 0) return `The day to finish was ${shortDay(book.dueDay!)}.`;
    const pace = now.finish ? `At the pace of the last two weeks you finish on ${shortDay(now.finish)}.` : '';
    const needed = now.needed !== null ? `${formatCount(now.needed)} words a day reach the target by ${shortDay(book.dueDay!)}.` : '';
    return [needed, pace].filter(Boolean).join(' ') || 'Write on a few days and an estimate appears here.';
  })();

  return (
    <div className="page scroll">
      <div className="book-page">
        <section className="figures is-book" aria-label="Where the book stands">
          <div>
            <strong>{formatCount(total)}</strong> {book.targetWords ? `of ${formatCount(book.targetWords)} words` : 'words'}
            {book.targetWords !== null && (
              <span>
                <i className="meter" style={{ ['--part' as string]: Math.min(1, total / book.targetWords) }} />
                {Math.floor((total / book.targetWords) * 100)}%
              </span>
            )}
          </div>
          <div>
            <strong>{formatCount(now.today)}</strong> today
            <span>{formatCount(now.week)} in the last seven days</span>
          </div>
          <div>
            <strong>{minutes(now.minutes)}</strong> writing
            <span>in the last seven days</span>
          </div>
          {book.streaks && (
            <div>
              <strong>{now.streak}</strong> {now.streak === 1 ? 'day' : 'days'} in a row
              <span>with words added</span>
            </div>
          )}
        </section>
        <p className="outlook">{outlook}</p>

        <section>
          <div className="section-head">
            <h2>Words by day</h2>
            <span className="quiet">Words added, less words cut</span>
          </div>
          <div className={`day-chart${falls ? ' has-falls' : ''}`} role="img" aria-label={`Words added on each of the last ${CHART_DAYS} days`}>
            {days.map(({ day, words }) => (
              <span key={day} className={words < 0 ? 'is-fall' : words === 0 ? 'is-none' : undefined} title={`${shortDay(day)}: ${words > 0 ? '+' : ''}${formatCount(words)}`}>
                <i style={{ ['--h' as string]: Math.abs(words) / most }} />
              </span>
            ))}
          </div>
          <div className="bars-axis">
            <span>{shortDay(days[0].day)}</span>
            <span>Most in a day: {formatCount(Math.max(0, ...days.map(({ words }) => words)))}</span>
            <span>Today</span>
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2>Chapters</h2>
          </div>
          {chapters.length === 0 && <p className="quiet">The manuscript has no chapters yet.</p>}
          <ul className="chapter-bars">
            {chapters.map((line) => {
              const item = items[line.id];
              const words = wordsBelow(within({ id: line.id, children: line.children }), items);
              const { target, status } = item.book;
              return (
                <li key={line.id}>
                  <button type="button" className={hueClass(STATUS[status].hue)} title={STATUS[status].label} onClick={() => openBook(book.id, 'write', line.id)}>
                    <i className="dot" />
                    <span className="label">{names[line.id]}</span>
                    <span className="chapter-bar">
                      {target && <i className="is-target" style={{ width: `${(target / longest) * 100}%` }} />}
                      <i style={{ width: `${(words / longest) * 100}%` }} />
                    </span>
                    <span className="is-number">
                      {formatCount(words)}
                      {target ? ` of ${formatCount(target)}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="progress-foot">
          <section>
            <h2>Goals</h2>
            <div className="fields">
              <NumberField label="Target for the book" unit="words" min={1} placeholder="None" value={book.targetWords} onChange={(targetWords) => set({ targetWords })} />
              <label className="field">
                <span>Finish by</span>
                <input className="input" type="date" value={book.dueDay ?? ''} onChange={(event) => set({ dueDay: event.target.value || null })} />
              </label>
            </div>
            <Check label="Count days in a row" checked={book.streaks} onChange={(streaks) => set({ streaks })} />
          </section>
          <section>
            <h2>Writing sessions</h2>
            {book.sessions.length === 0 && <p className="quiet">A session is kept each time you sit down to write. A pause of five minutes ends it.</p>}
            <ul className="sessions">
              {[...book.sessions]
                .reverse()
                .slice(0, RECENT_SESSIONS)
                .map((session) => (
                  <li key={session.from}>
                    <span>{formatDateTime(session.from)}</span>
                    <span>{minutes(Math.max(1, Math.round((session.to - session.from) / 60_000)))}</span>
                    <span className="is-number">
                      {session.words > 0 ? '+' : ''}
                      {plural(session.words, 'word')}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
