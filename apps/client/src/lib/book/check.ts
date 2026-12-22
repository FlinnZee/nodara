import { plural } from '../text';
import { compile, isListed, type Compiled } from './compile';
import { PAGE_SIZES } from './docx';
import { AUTOMATIC, type Book, type BookItem, type Entry, type Source } from './model';
import { allLines } from './tree';

export interface Finding {
  level: 'error' | 'warning' | 'info';
  text: string;
  /** The item to open to put it right. */
  itemId?: string;
}

/** The usual measure is 45 to 90 characters; beyond these lines tire the eye. */
const NARROW = 40;
const WIDE = 95;

/** Looks a book over before it is made: what is missing, out of order or unfinished. */
export function checkBook(book: Book, items: Record<string, BookItem>, sources: Entry<Source>[], compiled: Compiled, missingImages: Set<string>): Finding[] {
  const found: Finding[] = [];
  const add = (level: Finding['level'], text: string, itemId?: string) => found.push({ level, text, itemId });
  const name = (item: BookItem) => (item.title.trim() ? `“${item.title.trim()}”` : `An untitled ${item.book.kind}`);

  if (!book.title.trim()) add('error', 'The book has no title.');
  if (!book.author.trim()) add('warning', 'The book has no author.');
  if (!compiled.sections.some((part) => part.kind === 'chapter')) add('error', 'There is nothing in the manuscript yet.');

  const inBook = allLines(book.tree).filter((line) => ['front', 'manuscript', 'back'].includes(line.section) && items[line.id]);
  let number = 0;
  for (const line of inBook) {
    const item = items[line.id];
    const { kind, role, leftOut } = item.book;
    if (leftOut) {
      add('info', `${name(item)} stays out of the book.`, item.id);
      continue;
    }
    const empty = !item.text.trim() && !JSON.stringify(item.doc).includes('nodara-image:');
    if (kind === 'chapter') {
      number += 1;
      const typed = /^(?:chapter|පරිච්ඡේදය)\s+(\d+)/i.exec(item.title.trim());
      if (typed && Number(typed[1]) !== number) add('warning', `${name(item)} stands in place ${number}.`, item.id);
      if (empty && line.children.every((child) => !items[child.id]?.text.trim())) add('warning', `Chapter ${number}${item.title.trim() ? `, ${name(item)},` : ''} is empty.`, item.id);
      if (!item.title.trim() && book.layout.chapterHead === 'title') add('warning', `Chapter ${number} has no title, and its number is not shown.`, item.id);
    } else if (kind === 'page' && empty && !AUTOMATIC.includes(role ?? 'other')) {
      add('info', `${name(item)} is empty, so it is left out.`, item.id);
    } else if (kind === 'scene' && empty) add('info', `${name(item)} is empty.`, item.id);
    const lost = [...JSON.stringify(item.doc).matchAll(/nodara-image:([\w-]+)/g)].filter((match) => missingImages.has(match[1])).length;
    if (lost) add('error', `${plural(lost, 'image')} in ${name(item)} cannot be read.`, item.id);
    const open = JSON.stringify(item.doc).split('"checked":false').length - 1;
    if (open && line.section === 'manuscript') add('info', `${name(item)} has ${plural(open, 'open checklist item')}, which will be printed.`, item.id);
  }

  const unfinished = inBook.filter((line) => line.section === 'manuscript' && ['idea', 'draft'].includes(items[line.id].book.status) && !items[line.id].book.leftOut).length;
  if (unfinished) add('info', `${plural(unfinished, 'item')} in the manuscript ${unfinished === 1 ? 'is' : 'are'} not marked as revised or final.`);

  const role = (wanted: string) => inBook.some((line) => items[line.id].book.role === wanted && !items[line.id].book.leftOut);
  if (!role('title')) add('warning', 'There is no title page. Add one under front matter.');
  if (!role('contents') && compiled.sections.filter(isListed).length > 4) add('info', 'There is no page of contents. E-books get one of their own.');

  for (const key of compiled.unknownKeys) {
    const item = Object.values(items).find((one) => one.text.toLowerCase().includes(`@${key.toLowerCase()}`));
    add('error', `[@${key}] is cited, but no source has that key.`, item?.id);
  }
  if (compiled.usedSources.size && !role('bibliography')) add('warning', 'Sources are cited, but there is no bibliography. Add one under back matter.');
  const uncited = sources.length - compiled.usedSources.size;
  if (uncited > 0 && role('bibliography')) add('info', `${plural(uncited, 'source')} ${uncited === 1 ? 'is' : 'are'} never cited, so ${uncited === 1 ? 'it stays' : 'they stay'} out of the bibliography.`);
  if (compiled.cover && missingImages.has(compiled.cover.replace('nodara-image:', ''))) add('error', 'The cover cannot be read.');
  else if (!compiled.cover) add('info', 'There is no cover. E-book shops ask for one.');

  const { margins, page, size } = book.layout;
  const width = PAGE_SIZES[page].width - margins.inner - margins.outer;
  // A letter is about half as wide as the type is high; a point is 0.353 mm.
  const letters = Math.round(width / (size * 0.353 * 0.47));
  if (Math.min(margins.top, margins.bottom, margins.inner, margins.outer) < 10) add('warning', 'A margin is under 10 mm. Printers may cut into the text.');
  if (letters < NARROW) add('warning', `Lines hold about ${letters} letters, which is short. Use smaller type or margins.`);
  if (letters > WIDE) add('warning', `Lines hold about ${letters} letters, which is long. Use larger type or margins.`);
  const rank = { error: 0, warning: 1, info: 2 };
  return found.sort((a, b) => rank[a.level] - rank[b.level]);
}

export const compileAndCheck = (book: Book, items: Record<string, BookItem>, sources: Entry<Source>[], missingImages: Set<string>) => {
  const compiled = compile(book, items, sources);
  return { compiled, findings: checkBook(book, items, sources, compiled, missingImages) };
};
