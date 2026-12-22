import type { JSONContent } from '@tiptap/react';
import { canLink, displayTitle, extractLinks } from './text';
import type { Note } from './types';

const MIN_TITLE = 4;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches the title as whole words. */
function mentionPattern(title: string): RegExp | null {
  const trimmed = title.trim();
  if (trimmed.length < MIN_TITLE || trimmed === 'Untitled' || !canLink(trimmed)) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}\\[|])${escape(trimmed)}(?![\\p{L}\\p{N}\\]|])`, 'giu');
}

/** The first match in a text that does not touch an existing [[link]]. */
function mentionIn(text: string, pattern: RegExp): RegExpExecArray | null {
  const links = [...text.matchAll(/\[\[[^[\]\n]*\]\]/g)].map((link) => [link.index, link.index + link[0].length]);
  for (const match of text.matchAll(pattern)) {
    const end = match.index + match[0].length;
    if (!links.some(([from, to]) => match.index < to && end > from)) return match;
  }
  return null;
}

/** The first text in a document that mentions the title and can hold a link: code cannot. */
function findMention(node: JSONContent, pattern: RegExp): { node: JSONContent; match: RegExpExecArray } | null {
  if (node.type === 'codeBlock' || node.marks?.some((mark) => mark.type === 'code')) return null;
  if (node.type === 'text' && node.text) {
    const match = mentionIn(node.text, pattern);
    return match && { node, match };
  }
  for (const child of node.content ?? []) {
    const found = findMention(child, pattern);
    if (found) return found;
  }
  return null;
}

/** Notes that name `target` in plain text without linking to it. */
export function unlinkedMentions(target: Note, notes: Note[]): Note[] {
  const pattern = mentionPattern(target.title);
  if (!pattern) return [];
  const key = displayTitle(target).toLowerCase();
  return notes.filter(
    (note) =>
      note.id !== target.id &&
      mentionIn(note.text, pattern) !== null &&
      !extractLinks(note.text).some((title) => title.toLowerCase() === key) &&
      findMention(note.doc, pattern) !== null,
  );
}

/** Turns the first plain mention of `title` in a document into a [[link]]. */
export function linkFirstMention(doc: JSONContent, title: string): JSONContent {
  const pattern = mentionPattern(title);
  const copy = structuredClone(doc);
  const found = pattern && findMention(copy, pattern);
  if (!found) return doc;
  const { node, match } = found;
  // Keep the writer's own capitalisation: links match titles without regard to case.
  node.text = `${match.input.slice(0, match.index)}[[${match[0]}]]${match.input.slice(match.index + match[0].length)}`;
  return copy;
}
