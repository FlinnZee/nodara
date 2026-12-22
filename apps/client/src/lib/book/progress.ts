import { addDays, dateOf, wordCount } from '../text';
import type { Note } from '../types';
import type { Book, BookItem, Tree, WritingSession } from './model';
import { linesOf } from './tree';

/** A pause longer than this ends a writing session. */
const SESSION_GAP_MS = 5 * 60_000;
const MAX_SESSIONS = 600;
const PACE_DAYS = 14;

/** [@key, p. 12]: a reference, not the writer's words. */
const CITATION = /\[@[^\]\n]+\]/g;

const counts = new WeakMap<object, number>();

/** Words in an item. Counted once for each state of its text. */
export function wordsIn(note: Pick<Note, 'doc' | 'text'>): number {
  let count = counts.get(note.doc);
  if (count === undefined) {
    count = wordCount(note.text.replace(CITATION, ''));
    counts.set(note.doc, count);
  }
  return count;
}

/** Words in the manuscript itself: not the front and back matter, the research or what is set aside. */
export function manuscriptWords(tree: Tree, items: Record<string, Pick<Note, 'doc' | 'text'> | undefined>): number {
  return linesOf('manuscript', tree.manuscript).reduce((sum, { id }) => sum + (items[id] ? wordsIn(items[id]) : 0), 0);
}

/**
 * Notes a change to the manuscript: today's total, and the session it belongs to when somebody is
 * writing. Null when the number of words stayed the same.
 */
export function recordWriting(
  book: Book,
  total: number,
  today: string,
  now: number,
  writing: boolean,
): Pick<Book, 'totals' | 'sessions'> | null {
  const before = latestTotal(book.totals, today);
  if (total === before) return null;
  const totals = { ...book.totals, [today]: total };
  if (!writing) return { totals, sessions: book.sessions };
  const words = total - before;
  const last = book.sessions.at(-1);
  const goesOn = last && now >= last.to && now - last.to < SESSION_GAP_MS;
  const session: WritingSession = goesOn ? { from: last.from, to: now, words: last.words + words } : { from: now, to: now, words };
  return { totals, sessions: [...(goesOn ? book.sessions.slice(0, -1) : book.sessions), session].slice(-MAX_SESSIONS) };
}

/** The total as it stood at the end of a day. */
function latestTotal(totals: Record<string, number>, day: string): number {
  let best = '';
  for (const key of Object.keys(totals)) if (key <= day && key > best) best = key;
  return best ? totals[best] : 0;
}

/** Words added on a day, less words taken away. */
export const netWords = (totals: Record<string, number>, day: string): number =>
  latestTotal(totals, day) - latestTotal(totals, addDays(day, -1));

export interface Progress {
  total: number;
  today: number;
  week: number;
  /** Words still to write, or null without a target. */
  left: number | null;
  /** Average words a day over the last two weeks, or since the first day when that is shorter. */
  pace: number;
  /** The day the target is reached at this pace. */
  finish: string | null;
  /** Words a day that would reach the target on the due day. */
  needed: number | null;
  daysLeft: number | null;
  /** Days in a row with words added, up to today or yesterday. */
  streak: number;
  /** Minutes spent writing over the last seven days. */
  minutes: number;
}

const daysBetween = (from: string, to: string): number =>
  Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

export function progressOf(book: Book, total: number, today: string, now: number): Progress {
  const net = (day: string) => netWords(book.totals, day);
  const first = Object.keys(book.totals).sort()[0] ?? today;
  const days = Math.min(PACE_DAYS, daysBetween(first, today) + 1);
  const added = latestTotal(book.totals, today) - latestTotal(book.totals, addDays(today, -days));
  const pace = Math.max(0, added / days);
  const left = book.targetWords === null ? null : Math.max(0, book.targetWords - total);
  const daysLeft = book.dueDay === null ? null : daysBetween(today, book.dueDay);

  let streak = 0;
  for (let day = net(today) > 0 ? today : addDays(today, -1); net(day) > 0; day = addDays(day, -1)) streak += 1;

  const weekAgo = now - 7 * 86_400_000;
  const spent = book.sessions.filter((session) => session.to >= weekAgo).reduce((sum, session) => sum + session.to - session.from, 0);
  return {
    total,
    today: net(today),
    week: latestTotal(book.totals, today) - latestTotal(book.totals, addDays(today, -7)),
    left,
    pace,
    finish: left && pace >= 1 ? addDays(today, Math.ceil(left / pace)) : null,
    needed: left && daysLeft !== null && daysLeft >= 0 ? Math.ceil(left / (daysLeft + 1)) : null,
    daysLeft,
    streak,
    minutes: Math.round(spent / 60_000),
  };
}

/** Words in an item and everything below it. */
export function wordsBelow(ids: string[], items: Record<string, BookItem | Note | undefined>): number {
  return ids.reduce((sum, id) => sum + (items[id] ? wordsIn(items[id]) : 0), 0);
}
