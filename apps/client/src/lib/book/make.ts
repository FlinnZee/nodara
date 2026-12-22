import { backend, type FileKind } from '../backend';
import { bookImages, type Compiled } from './compile';
import { docxFiles } from './docx';
import { checkEpub, epubFiles, IMAGE_EXTENSION, type BookImages } from './epub';
import type { Layout } from './model';
import { bookMarkdown, bookText } from './plain';
import { makePdf, type Numbering } from './print';
import { zip } from './zip';

export type Format = 'pdf' | 'docx' | 'epub' | 'markdown' | 'text';

export const FORMATS: Record<Format, { label: string; about: string; file: FileKind }> = {
  pdf: { label: 'PDF', about: 'Finished pages for printing or sharing.', file: { name: 'PDF', extensions: ['pdf'] } },
  docx: { label: 'Word', about: 'For editors and publishers who work in Word.', file: { name: 'Word document', extensions: ['docx'] } },
  epub: { label: 'EPUB', about: 'For e-book readers and e-book shops.', file: { name: 'EPUB book', extensions: ['epub'] } },
  markdown: { label: 'Markdown', about: 'Plain text with simple marks, and images beside it in a zip.', file: { name: 'Markdown', extensions: ['md'] } },
  text: { label: 'Plain text', about: 'Only the words.', file: { name: 'Text', extensions: ['txt'] } },
};

/** Reads the images a book shows. The ones that cannot be read are named, not skipped in silence. */
export async function loadBookImages(compiled: Compiled): Promise<{ images: BookImages; missing: Set<string> }> {
  const images: BookImages = new Map();
  const missing = new Set<string>();
  for (const id of bookImages(compiled)) {
    try {
      const image = await backend().attachmentLoad(id);
      if (IMAGE_EXTENSION[image.type]) images.set(id, image);
      else missing.add(id);
    } catch {
      missing.add(id);
    }
  }
  return { images, missing };
}

export interface Made {
  bytes: Uint8Array;
  /** Differs from the format's own when images have to travel with the text. */
  extension: string;
  numbering?: Numbering;
}

export async function makeBook(format: Format, compiled: Compiled, layout: Layout): Promise<Made> {
  const { images } = await loadBookImages(compiled);
  const encoder = new TextEncoder();
  const now = new Date();
  switch (format) {
    case 'pdf': {
      const { pdf, numbering } = await makePdf(compiled, layout, images);
      return { bytes: pdf, extension: 'pdf', numbering };
    }
    case 'docx':
      return { bytes: await zip(docxFiles(compiled, layout, images, now), now), extension: 'docx' };
    case 'epub': {
      const files = epubFiles(compiled, layout, images, now);
      const problems = checkEpub(files);
      if (problems.length) throw new Error(`The EPUB did not pass its check. ${problems[0]}`);
      return { bytes: await zip(files, now), extension: 'epub' };
    }
    case 'markdown': {
      const fileOf = (id: string) => (images.has(id) ? `images/${id}.${IMAGE_EXTENSION[images.get(id)!.type]}` : null);
      const text = bookMarkdown(compiled, fileOf);
      const shown = [...images].filter(([id]) => text.includes(fileOf(id)!));
      if (!shown.length) return { bytes: encoder.encode(text), extension: 'md' };
      const pictures = shown.map(([id, { bytes }]) => ({ path: fileOf(id)!, data: bytes, stored: true }));
      return { bytes: await zip([{ path: 'book.md', data: text }, ...pictures], now), extension: 'zip' };
    }
    case 'text':
      // Windows apps read the mark at the start as "this is UTF-8", which Sinhala needs.
      return { bytes: encoder.encode(`\ufeff${bookText(compiled).replace(/\n/g, '\r\n')}`), extension: 'txt' };
  }
}
