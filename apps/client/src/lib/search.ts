import { displayTitle, readable } from './text';
import type { Folder, Note } from './types';

const DAY_MS = 86_400_000;

export interface ParsedQuery {
  terms: string[];
  tags: string[];
  folder: string | null;
  favorite: boolean;
  inbox: boolean;
  modifiedWithinDays: number | null;
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

export interface SearchHit {
  note: Note;
  snippet: Snippet | null;
  score: number;
}

/**
 * Splits a query into free-text terms and filters.
 * Filters: `tag:research`, `folder:university`, `is:favorite`, `is:inbox`, `modified:7d`.
 * Quote a phrase to keep its spaces: `"salt road"`.
 */
export function parseQuery(input: string): ParsedQuery {
  const query: ParsedQuery = {
    terms: [],
    tags: [],
    folder: null,
    favorite: false,
    inbox: false,
    modifiedWithinDays: null,
  };
  for (const match of input.matchAll(/(\w+):"([^"]+)"|"([^"]+)"|(\S+)/g)) {
    const token = match[1] ? `${match[1]}:${match[2]}` : (match[3] ?? match[4]);
    const lower = token.toLowerCase();
    const days = /^modified:(\d+)d$/.exec(lower);
    if (lower.startsWith('tag:') && lower.length > 4) query.tags.push(lower.slice(4).replace(/^#/, ''));
    else if (lower.startsWith('folder:') && lower.length > 7) query.folder = lower.slice(7);
    else if (lower === 'is:favorite' || lower === 'is:favourite') query.favorite = true;
    else if (lower === 'is:inbox') query.inbox = true;
    else if (days) query.modifiedWithinDays = Number(days[1]);
    else query.terms.push(lower);
  }
  return query;
}

/** Matches a term in any case, with or without the invisible joiners Sinhala letters are typed with. */
export function patternFor(term: string): RegExp {
  const letters = Array.from(term.normalize().replace(/[\u200c\u200d]/g, ''));
  return new RegExp(letters.map((letter) => letter.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&')).join('[\\u200c\\u200d]*'), 'iu');
}

function snippetFor(text: string, pattern: RegExp): Snippet | null {
  const found = pattern.exec(text);
  if (!found) return null;
  const at = found.index;
  const past = at + found[0].length;
  const line = text.lastIndexOf('\n', at) + 1;
  const start = Math.max(line, at - 48);
  const lineEnd = text.indexOf('\n', at);
  const end = Math.min(lineEnd < 0 ? text.length : lineEnd, past + 96);
  return {
    before: (start > line ? '…' : '') + text.slice(start, at),
    match: found[0],
    after: text.slice(past, end) + (end < text.length && end !== lineEnd ? '…' : ''),
  };
}

/** How well a title and text match, or null when a term is in neither. Titles count most. */
export function matchText(patterns: RegExp[], title: string, text: string, tags: string[] = []): Pick<SearchHit, 'score' | 'snippet'> | null {
  let score = 0;
  for (const pattern of patterns) {
    const at = title.search(pattern);
    const inBody = pattern.test(text);
    if (at < 0 && !inBody && !tags.some((tag) => pattern.test(tag))) return null;
    if (at >= 0) score += at === 0 ? 15 : 10;
    if (inBody) score += 1;
  }
  return { score, snippet: patterns.map((pattern) => snippetFor(readable(text), pattern)).find(Boolean) ?? null };
}

/** Searches live notes. Every term and filter must match; title matches rank first. */
export function searchNotes(notes: Note[], folders: Folder[], input: string, now: number = Date.now()): SearchHit[] {
  const query = parseQuery(input);
  const hasFilter =
    query.tags.length > 0 || query.folder !== null || query.favorite || query.inbox || query.modifiedWithinDays !== null;
  if (!query.terms.length && !hasFilter) return [];

  const folderIds =
    query.folder === null
      ? null
      : new Set(folders.filter((f) => f.name.toLowerCase().includes(query.folder!)).map((f) => f.id));

  const patterns = query.terms.map(patternFor);
  const hits: SearchHit[] = [];
  for (const note of notes) {
    if (note.deletedAt !== null) continue;
    if (query.favorite && !note.favorite) continue;
    if (query.inbox && !note.inbox) continue;
    if (folderIds && (!note.folderId || !folderIds.has(note.folderId))) continue;
    if (query.modifiedWithinDays !== null && now - note.updatedAt > query.modifiedWithinDays * DAY_MS) continue;
    const tags = note.tags.map((tag) => tag.toLowerCase());
    if (!query.tags.every((tag) => tags.includes(tag))) continue;

    const found = matchText(patterns, displayTitle(note), note.text, tags);
    if (found) hits.push({ note, ...found });
  }
  return hits.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt);
}
