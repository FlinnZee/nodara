import { backend } from '../lib/backend';
import { bookFiles, type BookRecords } from '../lib/book/files';
import { displayBook, isItem, type Book } from '../lib/book/model';
import { attachments, imageFiles, type ExportImages } from '../lib/export';
import { safeFileName } from '../lib/markdown';
import { dayKey, plural } from '../lib/text';
import type { ExportFile } from '../lib/types';
import { finishFirst, useStore } from './store';

/** A book with everything that belongs to it, apart from what is deleted. */
export function recordsOf(book: Book): BookRecords {
  const { notes, entries } = useStore.getState();
  const items = Object.values(notes)
    .filter(isItem)
    .filter((item) => item.book.bookId === book.id && item.deletedAt === null);
  return {
    book,
    items: Object.fromEntries(items.map((item) => [item.id, item])),
    entries: Object.values(entries).filter((entry) => entry.bookId === book.id),
  };
}

/** Every book that is not deleted, each in a folder of its own. */
export function allBookFiles(root: string, images: ExportImages): ExportFile[] {
  const used = new Set<string>();
  return Object.values(useStore.getState().books)
    .filter((book) => book.deletedAt === null)
    .flatMap((book) => {
      const base = safeFileName(displayBook(book));
      let name = base;
      for (let copy = 2; used.has(name.toLowerCase()); copy += 1) name = `${base} (${copy})`;
      used.add(name.toLowerCase());
      return bookFiles(`${root}/Books/${name}`, recordsOf(book), images, 2);
    });
}

export async function exportBookFiles(id: string): Promise<void> {
  const directory = await backend().pickFolder();
  if (!directory) return;
  const { books, showToast } = useStore.getState();
  const records = recordsOf(books[id]);
  const now = new Date();
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((value) => String(value).padStart(2, '0')).join('');
  const root = `${safeFileName(displayBook(books[id]))} ${dayKey(now)} ${time}`;
  const images = await imageFiles(Object.values(records.items), records.entries);
  const written = await finishFirst(backend().exportWrite(directory, [...bookFiles(root, records, images, 0), ...attachments(root, images)]));
  const lost = images.missing ? ` ${plural(images.missing, 'image')} could not be read and stayed out.` : '';
  showToast({ message: `${plural(written, 'file')} written to “${root}”.${lost}`, failed: images.missing > 0 });
}
