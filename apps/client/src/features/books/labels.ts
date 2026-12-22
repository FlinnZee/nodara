import type { BookData } from '../../app/books';
import type { Hue } from '../../lib/colour';
import { wordsFor } from '../../lib/book/compile';
import { KINDS, ROLE_LABEL, type BookItem, type DraftStatus, type EntityKind, type ItemKind, type Section, type StoryEvent } from '../../lib/book/model';
import { linesOf } from '../../lib/book/tree';
import { displayTitle } from '../../lib/text';
import type { Pickable } from './fields';

export const STATUS: Record<DraftStatus, { label: string; hue: Hue }> = {
  idea: { label: 'Idea', hue: 'grey' },
  draft: { label: 'Draft', hue: 'yellow' },
  revised: { label: 'Revised', hue: 'blue' },
  final: { label: 'Final', hue: 'green' },
};

export const SECTION_LABEL: Record<Section, string> = {
  front: 'Front matter',
  manuscript: 'Manuscript',
  back: 'Back matter',
  research: 'Research',
  aside: 'Set aside',
};

export const ENTITY_LABEL: Record<EntityKind, { one: string; many: string }> = {
  person: { one: 'Person', many: 'People' },
  group: { one: 'Group', many: 'Groups' },
  subject: { one: 'Subject', many: 'Subjects' },
  place: { one: 'Place', many: 'Places' },
  organisation: { one: 'Organisation', many: 'Organisations' },
  culture: { one: 'Culture', many: 'Cultures' },
  system: { one: 'System', many: 'Systems' },
  rule: { one: 'Rule', many: 'Rules' },
  term: { one: 'Term', many: 'Terms' },
  history: { one: 'History', many: 'History' },
};

export function kindLabel(data: Pick<BookData, 'book'>, kind: ItemKind): string {
  if (kind === 'page') return 'Page';
  if (kind === 'note') return 'Research note';
  return KINDS[data.book.kind].words[kind];
}

/**
 * What to call every item: its title, or its number when it has none. Chapters are counted as they
 * will be in the finished book.
 */
export function namesOf({ book, items }: Pick<BookData, 'book' | 'items'>): { names: Record<string, string>; numbers: Record<string, number> } {
  const names: Record<string, string> = {};
  const numbers: Record<string, number> = {};
  const words = wordsFor(book.language);
  const word = book.layout.chapterWord.trim() || (book.language.startsWith('en') ? KINDS[book.kind].words.chapter : words.chapter);
  let chapters = 0;
  let parts = 0;
  for (const { id } of linesOf('manuscript', book.tree.manuscript)) {
    const item = items[id];
    if (!item || item.book.leftOut) continue;
    if (item.book.kind === 'part') {
      parts += 1;
      if (book.layout.restartNumbers) chapters = 0;
      names[id] = item.title.trim() || `${words.part} ${parts}`;
    } else if (item.book.kind === 'chapter') {
      chapters += 1;
      numbers[id] = chapters;
      names[id] = item.title.trim() || `${word} ${chapters}`;
    }
  }
  for (const item of Object.values(items)) names[item.id] ??= nameOf(item, { book });
  return { names, numbers };
}

/** What to call an item that has no number. */
export function nameOf(item: BookItem, data: Pick<BookData, 'book'>): string {
  if (item.title.trim() || item.text.trim()) return displayTitle(item);
  return item.book.role ? ROLE_LABEL[item.book.role] : `Untitled ${kindLabel(data, item.book.kind).toLowerCase()}`;
}

export const personHue = (kind: EntityKind): Hue => (kind === 'person' ? 'red' : kind === 'group' ? 'plum' : kind === 'place' ? 'teal' : 'orange');

/** Every chapter and scene, to pick from. */
export const chapterPicks = (data: BookData, names: Record<string, string>): Pickable[] =>
  linesOf('manuscript', data.book.tree.manuscript).flatMap(({ id }) => {
    const item = data.items[id];
    return item && item.book.kind !== 'part' ? [{ id, label: names[id], hue: STATUS[item.book.status].hue }] : [];
  });

/** The chapters an event belongs to, in the order the book tells them. */
export function tellingOrder(data: BookData): (event: StoryEvent) => number {
  const place = new Map(linesOf('manuscript', data.book.tree.manuscript).map(({ id }, index) => [id, index]));
  return (event) => Math.min(...event.items.map((id) => place.get(id) ?? Infinity), Infinity);
}

const LETTER = /[\p{L}\p{M}\p{N}]/u;

/** Whether a name stands in a text as a word of its own. */
export function isNamed(name: string, text: string): boolean {
  const wanted = name.trim().toLowerCase();
  if (wanted.length < 2) return false;
  const low = text.toLowerCase();
  for (let at = low.indexOf(wanted); at >= 0; at = low.indexOf(wanted, at + 1)) {
    if (!LETTER.test(low[at - 1] ?? ' ') && !LETTER.test(low[at + wanted.length] ?? ' ')) return true;
  }
  return false;
}
