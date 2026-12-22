import type { ExportImages } from '../export';
import { imageId } from '../images';
import { safeFileName, toMarkdown } from '../markdown';
import { displayTitle, firstCharacters } from '../text';
import type { ExportFile } from '../types';
import { reference } from './cite';
import { bookPayload, displayBook, entryPayload, ROLE_LABEL, SECTIONS, type Book, type BookItem, type Branch, type Entity, type Entry, type Section, type Source, type StoryEvent } from './model';

export interface BookRecords {
  book: Book;
  items: Record<string, BookItem>;
  entries: Entry[];
}

const FOLDER: Record<Section, string> = {
  front: '1 Front matter',
  manuscript: '2 Manuscript',
  back: '3 Back matter',
  research: 'Research',
  aside: 'Set aside',
};
/** Folders inside folders add up, and Windows still trips over very long paths. */
const NAME_LENGTH = 48;

const quote = (value: string) => JSON.stringify(value);
const nameFor = (title: string) => safeFileName(firstCharacters(title, NAME_LENGTH));

/** Points the images of a text at the files beside it, from this many folders down. */
const withImages = (markdown: string, depth: number, images: ExportImages): string =>
  markdown.replace(/\]\(nodara-image:([\w-]+)/g, (whole, id: string) => {
    const file = images.names.get(id);
    return file ? `](${'../'.repeat(depth)}images/${file}` : whole;
  });

function itemFile(item: BookItem): string {
  const { kind, role, status, summary, notes, target, leftOut } = item.book;
  const front = [
    '---',
    `title: ${quote(item.title.trim())}`,
    `kind: ${role ?? kind}`,
    `status: ${status}`,
    ...(target ? [`target: ${target}`] : []),
    ...(leftOut ? ['printed: false'] : []),
    ...(summary.trim() ? [`summary: ${quote(summary.trim())}`] : []),
    ...(notes.trim() ? [`notes: ${quote(notes.trim())}`] : []),
    '---',
    '',
  ];
  return `${front.join('\n')}${toMarkdown(item.doc)}\n`;
}

const block = (...lines: (string | false | undefined)[]) => lines.filter(Boolean).join('\n\n');

function entityText(entity: Entity, names: Map<string, string>): string {
  return block(
    `## ${entity.name.trim() || 'No name'}`,
    entity.role && `*${entity.role}*`,
    entity.image && imageId(entity.image) ? `![${entity.name}](${entity.image})` : '',
    entity.description,
    entity.background,
    entity.fields.map(({ name, value }) => `- ${name}: ${value}`).join('\n'),
    entity.relations.map(({ to, label }) => `- ${label || 'Related to'} ${names.get(to) ?? ''}`).join('\n'),
  );
}

/** A book as files other apps can read: a file for every item, in folders like the binder's. */
export function bookFiles(root: string, { book, items, entries }: BookRecords, images: ExportImages, depth: number): ExportFile[] {
  const files: ExportFile[] = [];
  const add = (branches: Branch[], path: string[]) => {
    const width = String(branches.length).length;
    branches.forEach(({ id, children }, index) => {
      const item = items[id];
      if (!item) return;
      const title = item.title.trim() || item.text.trim() ? displayTitle(item) : item.book.role ? ROLE_LABEL[item.book.role] : 'Untitled';
      const name = `${String(index + 1).padStart(width, '0')} ${nameFor(title)}`;
      files.push({ path: `${[root, ...path, name].join('/')}.md`, content: withImages(itemFile(item), depth + path.length, images) });
      add(children, [...path, name]);
    });
  };
  for (const section of SECTIONS) add(book.tree[section], [FOLDER[section]]);

  const ofType = <K extends Entry['type']>(type: K) => entries.filter((entry): entry is Extract<Entry, { type: K }> => entry.type === type);
  const entities: Entry<Entity>[] = ofType('entity');
  const events: Entry<StoryEvent>[] = [...ofType('event')].sort((a, b) => a.order - b.order);
  const sources: Entry<Source>[] = ofType('source');
  const names = new Map(entities.map((entity) => [entity.id, entity.name]));
  const page = (name: string, parts: string[]) => {
    if (parts.length) files.push({ path: `${root}/${name}.md`, content: withImages(`${[`# ${name}`, ...parts].join('\n\n')}\n`, depth, images) });
  };
  page('People and world', entities.map((entity) => entityText(entity, names)));
  page(
    'Timeline',
    events.map((event) => block(`## ${event.title.trim() || 'Untitled'}`, [event.when, event.timeline].filter(Boolean).join(', '), event.description, event.who.map((id) => names.get(id)).filter(Boolean).join(', '))),
  );
  page(
    'Sources',
    sources.map((source) => block(`## ${source.key}`, reference(source, book.citation).map((part) => (part.marks ? `*${part.text}*` : part.text)).join(''), source.notes)),
  );
  files.push({
    path: `${root}/book.json`,
    content: JSON.stringify({ format: 'nodara-book', version: 1, title: displayBook(book), book: bookPayload(book), items: Object.values(items).map(({ text: _text, ...item }) => item), entries: entries.map((entry) => ({ id: entry.id, ...(entryPayload(entry) as object) })) }, null, 2),
  });
  return files;
}
