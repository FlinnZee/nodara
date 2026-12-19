import type { JSONContent } from '@tiptap/react';
import type { Note } from './types';

const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'horizontalRule']);
const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;
const DAY_MS = 86_400_000;

export const newId = (): string => crypto.randomUUID();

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

/** One line of body text for lists. An untitled note already shows its first line as the title. */
export function snippet(note: Pick<Note, 'title' | 'text'>, length = 140): string {
  const body = note.title.trim() ? note.text : note.text.split('\n').slice(1).join('\n');
  return body.replace(/\n/g, ' ').slice(0, length);
}

export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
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

export function displayTitle(note: Pick<Note, 'title' | 'text'>): string {
  const title = note.title.trim();
  if (title) return title;
  const firstLine = note.text.split('\n', 1)[0].trim();
  return firstLine ? firstLine.slice(0, 80) : 'Untitled';
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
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
