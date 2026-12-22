import type { JSONContent } from '@tiptap/react';
import type { Note } from './types';

const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'horizontalRule']);
const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;
const DAY_MS = 86_400_000;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export const newId = (): string => crypto.randomUUID();

/** What went wrong, in words. The native core rejects with plain strings. */
export const messageOf = (failure: unknown): string => (failure instanceof Error ? failure.message : String(failure));

/** Whether [[title]] can point at a note with this title: brackets end a link and a bar starts its label. */
export const canLink = (title: string): boolean => !/[[\]|\n]/.test(title);

export const emptyDoc = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });

export function docFromText(text: string): JSONContent {
  const paragraphs = text.split(/\r?\n/).map((line) =>
    line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
  );
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
}

function collect(node: JSONContent, out: string[]): void {
  if (node.type === 'text') {
    out.push(node.text ?? '');
    return;
  }
  if (node.type === 'hardBreak') {
    out.push('\n');
    return;
  }
  for (const child of node.content ?? []) collect(child, out);
  if (node.type && BLOCKS.has(node.type)) out.push('\n');
}

/** The document as plain text, one block per line. */
export function plainText(doc: JSONContent): string {
  const out: string[] = [];
  collect(doc, out);
  return out.join('').replace(/\n{2,}/g, '\n').trim();
}

/** Text as it reads aloud: [[Title]] and [[Title|label]] without their brackets. */
export const readable = (text: string): string =>
  text.replace(/\[\[(?:[^[\]\n|]*\|)?([^[\]\n]*)\]\]/g, '$1');

/** One line of body text for lists. An untitled note already shows its first line as the title. */
export function snippet(note: Pick<Note, 'title' | 'text'>, length = 140): string {
  const body = note.title.trim() ? note.text : note.text.split('\n').slice(1).join('\n');
  const line = readable(body)
    .replace(/\s*@\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(/\n/g, ' ');
  if (line.length <= length) return line;
  // End on a whole word; text without spaces is cut where the room ends.
  return `${line.slice(0, length + 1).replace(/\s+\S*$/, '').slice(0, length)}...`;
}

export function wordCount(text: string): number {
  // Sinhala vowel signs are marks, and invisible joiners hold some of its letters together.
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}\u200c\u200d'’-]*/gu)?.length ?? 0;
}

/** Titles referenced as [[Title]] or [[Title|label]], in order, without duplicates. */
export function extractLinks(text: string): string[] {
  const titles = new Set<string>();
  for (const match of text.matchAll(WIKILINK)) {
    const title = match[1].split('|')[0].trim();
    if (title) titles.add(title);
  }
  return [...titles];
}

/** The start of a text, never ending in half an emoji or between a letter and its vowel sign. */
export const firstCharacters = (text: string, count: number): string =>
  Array.from(graphemes.segment(text.slice(0, count * 12)), (part) => part.segment).slice(0, count).join('');

export function displayTitle(note: Pick<Note, 'title' | 'text'>): string {
  const title = note.title.trim();
  if (title) return title;
  const firstLine = note.text.split('\n', 1)[0].trim();
  return firstCharacters(firstLine, 80) || 'Untitled';
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The local day a number of days away from another, as YYYY-MM-DD. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return dayKey(new Date(year, month - 1, date + days));
}

export const dateOf = (day: string): Date => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
};

/** A due day in words: "Today", "Tomorrow", "Friday", "24 Dec". */
export function dueLabel(day: string, today: string = dayKey()): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  const date = dateOf(day);
  if (day > today && day < addDays(today, 7)) return date.toLocaleDateString('en-GB', { weekday: 'long' });
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' });
}

export function longDate(date: Date = new Date()): string {
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Recency in words: "Just now", "9 min", "14:02", "Yesterday", "12 Dec", "12 Dec 2025". */
export function formatWhen(timestamp: number, now: number = Date.now()): string {
  const elapsed = now - timestamp;
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} min`;
  const then = new Date(timestamp);
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (timestamp >= startOfToday) {
    return then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  if (timestamp >= startOfToday - DAY_MS) return 'Yesterday';
  const sameYear = then.getFullYear() === today.getFullYear();
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' });
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const formatCount = (value: number): string => value.toLocaleString('en-GB');

export const plural = (count: number, one: string, many: string = `${one}s`): string =>
  `${formatCount(count)} ${count === 1 ? one : many}`;
