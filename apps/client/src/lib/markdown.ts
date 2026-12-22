import { MarkdownManager } from '@tiptap/markdown';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { AnyExtension, Extensions, JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { displayTitle, docFromText, emptyDoc, firstCharacters } from './text';
import type { Note } from './types';

/** The document schema, shared by the editor and by Markdown conversion. */
export function schemaExtensions(image: AnyExtension = Image): Extensions {
  return [
    StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    image,
  ];
}

const manager = new MarkdownManager({ extensions: schemaExtensions() });

// The serializer escapes square brackets; note links must survive as [[Title]], citations as
// [@key] and notes as ^[text]. Ahead of a round bracket or a colon they would be read back as a link.
const ESCAPED_WIKILINK = /\\\[\\\[([^\n]+?)\\\]\\\](?!\()/g;
const ESCAPED_MARK = /(\^|)\\\[(@?)([^\]\n]+?)\\\](?![(:])/g;

export function toMarkdown(doc: JSONContent): string {
  return manager
    .serialize(doc)
    .replace(ESCAPED_WIKILINK, '[[$1]]')
    .replace(ESCAPED_MARK, (whole, caret: string, at: string, inside: string) => (caret || at ? `${caret}[${at}${inside}]` : whole))
    .trimEnd();
}

export function fromMarkdown(markdown: string): JSONContent {
  const doc = manager.parse(markdown);
  return doc.content?.length ? doc : emptyDoc();
}

const yamlString = (value: string): string => JSON.stringify(value);

/** A note as a Markdown file with YAML front matter. */
export function noteToMarkdownFile(note: Note): string {
  const front = [
    '---',
    `title: ${yamlString(displayTitle(note))}`,
    `tags: [${note.tags.map(yamlString).join(', ')}]`,
    `created: ${new Date(note.createdAt).toISOString()}`,
    `updated: ${new Date(note.updatedAt).toISOString()}`,
    ...(note.favorite ? ['favorite: true'] : []),
    '---',
    '',
  ];
  return `${front.join('\n')}${toMarkdown(note.doc)}\n`;
}

export interface ParsedFile {
  title: string;
  tags: string[];
  doc: JSONContent;
}

/** Reads a YAML scalar: double-quoted strings may carry escapes, the rest is taken as written. */
function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // Not valid JSON quoting; fall through and strip the quotes.
    }
  }
  return trimmed.replace(/^["']|["']$/g, '');
}

/** Reads a Markdown or text file: front matter title and tags, else the first heading, else the file name. */
export function parseMarkdownFile(fileName: string, content: string): ParsedFile {
  let body = content.replace(/^﻿/, '');
  let title = '';
  let tags: string[] = [];

  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
  if (front) {
    body = body.slice(front[0].length);
    const lines = front[1].split(/\r?\n/);
    lines.forEach((line, index) => {
      const field = /^(\w+):\s*(.*)$/.exec(line);
      if (!field) return;
      if (field[1] === 'title') title = unquote(field[2]);
      if (field[1] === 'tags') {
        const inline = /^\[(.*)\]$/.exec(field[2].trim());
        if (inline) tags = inline[1].split(',').map(unquote).filter(Boolean);
        else if (field[2].trim()) tags = field[2].split(/[,\s]+/).map(unquote).filter(Boolean);
        else {
          for (const item of lines.slice(index + 1)) {
            const entry = /^\s*-\s*(.+)$/.exec(item);
            if (!entry) break;
            tags.push(unquote(entry[1]));
          }
        }
      }
    });
  }

  if (!title) {
    const heading = /^#\s+(.+?)\s*(?:\r?\n|$)/.exec(body.trimStart());
    if (heading) {
      title = heading[1];
      body = body.trimStart().slice(heading[0].length);
    }
  }
  if (!title) title = fileName.replace(/\.(md|markdown|txt)$/i, '');

  const isMarkdown = !/\.txt$/i.test(fileName);
  const doc = isMarkdown ? fromMarkdown(body) : docFromText(body);
  return { title, tags: tags.map((tag) => tag.replace(/^#/, '')), doc };
}

/** A file name that is safe on Windows and keeps the title readable. */
export function safeFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cs}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Cut first: Windows allows no dot or space at the end, wherever the cut falls.
  const name = firstCharacters(cleaned, 96).replace(/[. ]+$/, '');
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name);
  return reserved ? `${name} note` : name || 'Untitled';
}
