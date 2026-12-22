import { describe, expect, it } from 'vitest';
import { fromMarkdown, toMarkdown } from '../markdown';
import type { Note } from '../types';
import { docFromText, plainText } from '../text';
import { checkBook } from './check';
import { Citations, keyFor, parseCitation, reference } from './cite';
import { compile, contentsOf, headingOf } from './compile';
import { docxFiles, imageSize } from './docx';
import { epubFiles } from './epub';
import { newSource, toBook, toEntry, type Book, type BookItem, type Entry, type Source } from './model';
import { bookMarkdown, bookText } from './plain';
import { numberPages, readStarts, roman } from './print';
import { sampleBook } from './sample.fixture';
import { crc32, zip } from './zip';

const textOf = (nodes: { text?: string }[]) => nodes.map((node) => node.text).join('');

function load(change: Partial<Book> = {}) {
  const { books, documents, entries } = sampleBook(Date.UTC(2026, 11, 22));
  const book: Book = { ...toBook(books[0]), ...change };
  const items = Object.fromEntries(
    documents.map((record) => {
      const payload = record.payload as Note;
      return [record.id, { ...record, ...payload, text: plainText(payload.doc) } as BookItem];
    }),
  );
  const sources = entries.map(toEntry).filter((entry): entry is Entry<Source> => entry?.type === 'source');
  return { book, items, sources, compiled: compile(book, items, sources) };
}

describe('citations', () => {
  const book: Source = { ...newSource('m'), authors: 'Harrow, Edith M.; Ferro, Aldo', title: 'The Salt Gates', publisher: 'Lantern Press', year: '1911' };
  const article: Source = { ...newSource('a'), kind: 'article', authors: 'Oduya, Femi', title: 'False weights', container: 'Market History', year: '2004', volume: '12', issue: '3', pages: '201-219', doi: '10.1/x' };
  const site: Source = { ...newSource('w'), kind: 'website', title: 'Salt', container: 'Museum of Trade', year: '2020', url: 'https://example.org/salt', accessed: '2026-03-05' };

  it('reads what stands between the brackets', () => {
    expect(parseCitation('one, p. 12; @two')).toEqual([{ key: 'one', at: 'p. 12' }, { key: 'two', at: '' }]);
  });

  it.each([
    ['apa', book, 'Harrow, E. M., & Ferro, A. (1911). The Salt Gates. Lantern Press.'],
    ['mla', book, 'Harrow, Edith M., and Aldo Ferro. The Salt Gates. Lantern Press, 1911.'],
    ['chicago', book, 'Harrow, Edith M., and Aldo Ferro. 1911. The Salt Gates. Lantern Press.'],
    ['ieee', book, 'E. M. Harrow and A. Ferro, The Salt Gates. Lantern Press, 1911.'],
    ['apa', article, 'Oduya, F. (2004). False weights. Market History, 12(3), 201–219. https://doi.org/10.1/x'],
    ['mla', article, 'Oduya, Femi. “False weights.” Market History, vol. 12, no. 3, 2004, pp. 201–219, https://doi.org/10.1/x.'],
    ['chicago', article, 'Oduya, Femi. 2004. “False weights.” Market History 12 (3): 201–219. https://doi.org/10.1/x.'],
    ['ieee', article, 'F. Oduya, “False weights,” Market History, vol. 12, no. 3, pp. 201–219, 2004. doi: 10.1/x.'],
    ['apa', site, 'Salt (2020). Museum of Trade. Retrieved March 5, 2026, from https://example.org/salt'],
    ['mla', site, '“Salt.” Museum of Trade, 2020, https://example.org/salt. Accessed 5 Mar. 2026.'],
  ] as const)('writes a reference in %s', (style, source, expected) => {
    expect(textOf(reference(source, style))).toBe(expected);
  });

  it('writes citations in the text, tells twins apart and reports unknown keys', () => {
    const { sources } = load();
    const twin: Entry<Source> = { ...sources[0], id: 'twin', key: 'twin', title: 'Second Survey' };
    const apa = new Citations([...sources, twin], 'apa', false);
    expect(textOf(apa.inText(parseCitation('harrow1911, p. 4; twin; oduya2004')))).toBe('(Harrow, 1911a, p. 4; Harrow, 1911b; Oduya et al., 2004)');
    expect(textOf(apa.inText(parseCitation('nobody')))).toBe('(nobody?)');
    expect([...apa.unknown]).toEqual(['nobody']);
    const ieee = new Citations(sources, 'ieee', false);
    expect(textOf(ieee.inText(parseCitation('oduya2004, p. 9; harrow1911')))).toBe('[1, p. 9], [2]');
    expect(ieee.bibliography().map(textOf)[0]).toMatch(/^\[1\] F\. Oduya, K\. Lindqvist, and A\. Ferro,/);
    const notes = new Citations(sources, 'chicago', true);
    expect(textOf(notes.inNote(parseCitation('harrow1911, p. 42')))).toBe('Harrow, Edith M. The Salt Gates: A Survey. Lantern Press, 1911, 42.');
    expect(textOf(notes.inNote(parseCitation('harrow1911, p. 57')))).toBe('Harrow, The Salt Gates, 57.');
  });

  it('gives every source a key of its own', () => {
    expect(keyFor(newSource(''), [])).toBe('source');
    expect(keyFor({ authors: 'Harrow, Edith', title: '', year: '1911' }, ['harrow1911'])).toBe('harrow1911b');
  });

  it('keeps citations and notes in Markdown and leaves other brackets alone', () => {
    const source = 'As said [@harrow1911, p. 4].^[A note.] Not \\[this\\].';
    expect(toMarkdown(fromMarkdown(source))).toBe(source);
  });

  it('does not let a bracket or a colon after a citation turn it into a link', () => {
    for (const text of ['[@smith](2020) and more', '^[note](ibid)', '[@smith]: yes', '[[Salt Road]](old)']) {
      const doc = docFromText(text);
      expect(plainText(fromMarkdown(toMarkdown(doc)))).toBe(text);
      expect(JSON.stringify(fromMarkdown(toMarkdown(doc)))).not.toContain('"link"');
    }
  });
});

describe('the finished book', () => {
  it('puts its parts in reading order and numbers the chapters', () => {
    const { compiled } = load();
    expect(compiled.sections.map((part) => `${part.matter} ${part.kind} ${headingOf(part)}`)).toEqual([
      'front title Title page',
      'front copyright Copyright',
      'front dedication Dedication',
      'front contents Contents',
      'body part Part One: The Gate',
      'body chapter Chapter 1: The Inheritance',
      'body chapter Chapter 2: The Tariff',
      'body part Part Two: The Crossing',
      'body chapter Chapter 3: The Weighing House',
      'body chapter Chapter 4: ලුණු මාවත',
      'body chapter Chapter 5',
      'back bibliography Bibliography',
      'back page Acknowledgements',
    ]);
    expect(contentsOf(compiled).map((line) => line.depth)).toEqual([0, 1, 1, 0, 1, 1, 1, 0, 0]);
  });

  it('joins scenes with a break, and numbers notes from one in each chapter', () => {
    const { compiled } = load();
    const first = compiled.sections.find((part) => part.title === 'The Inheritance')!;
    expect(first.blocks.filter((block) => block.type === 'sceneBreak')).toHaveLength(1);
    const third = compiled.sections.find((part) => part.title === 'The Weighing House')!;
    expect([first.notes, third.notes].map((notes) => notes.map((note) => note.number))).toEqual([[1], [1]]);
    expect(JSON.stringify(compiled.sections)).not.toMatch(/\[@|\^\[/);
  });

  it('gathers notes at the end and turns citations into notes when asked', () => {
    const { book } = load();
    const { compiled } = load({ citeAs: 'notes', layout: { ...book.layout, notes: 'end' } });
    const at = compiled.sections.findIndex((part) => part.kind === 'notes');
    expect(compiled.sections[at + 1].kind).toBe('bibliography');
    expect(compiled.sections[at].blocks.filter((block) => block.type === 'noteText').map((block) => block.attrs!.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it('leaves the manuscript as it was', () => {
    const { book, items, sources } = load();
    const before = JSON.stringify([book, items, sources]);
    compile(book, items, sources);
    expect(JSON.stringify([book, items, sources])).toBe(before);
  });

  it('leaves out what is set aside, research and items kept out with all below them', () => {
    const { book, items, sources } = load();
    items['i-ch1'].book.leftOut = true;
    const { sections } = compile(book, items, sources);
    const all = JSON.stringify(sections);
    expect(all).not.toContain('The trunk had been');
    expect(all).not.toContain('camel goes');
    expect(all).not.toContain('night watch');
    expect(sections.find((part) => part.title === 'The Tariff')!.label).toBe('Chapter 1');
  });

  it('writes Markdown and text with the notes', () => {
    const { compiled } = load();
    const markdown = bookMarkdown(compiled, () => null);
    expect(markdown).toContain('## Chapter 1: The Inheritance');
    expect(markdown).toMatch(/Under them lay the ledger\.\[\^s6-1\]/);
    expect(markdown).toContain('[^s6-1]: The priory kept a second copy');
    expect(markdown).toContain('(Harrow, 1911, p. 42)');
    const text = bookText(compiled);
    expect(text).toContain('Under them lay the ledger.[1]');
    expect(text).toContain('ඉල්සා සියල්ල දෙවරක් ගණන් කළාය.');
    expect(text + markdown).not.toMatch(/[\ue000\ue001]/);
  });

  it('writes an EPUB whose pages, list and order name the same files', () => {
    const { compiled, book } = load();
    const image = { type: 'image/png', bytes: new Uint8Array(4) };
    const files = epubFiles({ ...compiled, cover: 'nodara-image:c1' }, book.layout, new Map([['c1', image]]), new Date(0));
    expect(files[0]).toMatchObject({ path: 'mimetype', data: 'application/epub+zip', stored: true });
    const opf = String(files.find((file) => file.path.endsWith('.opf'))!.data);
    const paths = new Set(files.map((file) => file.path.replace('OEBPS/', '')));
    const hrefs = [...opf.matchAll(/<item id="([^"]+)" href="([^"]+)"/g)];
    expect(hrefs.every((match) => paths.has(match[2]))).toBe(true);
    const ids = new Set(hrefs.map((match) => match[1]));
    expect([...opf.matchAll(/idref="([^"]+)"/g)].every((match) => ids.has(match[1]))).toBe(true);
    expect(opf).toContain('<dc:language>en</dc:language>');
    expect(opf).toContain('properties="cover-image"');
  });

  it('writes a Word document with real footnotes, or endnotes', () => {
    const { compiled, book } = load();
    const of = (files: { path: string; data: string | Uint8Array }[], path: string) => String(files.find((file) => file.path === path)?.data ?? '');
    const files = docxFiles(compiled, book.layout, new Map(), new Date(0));
    expect(of(files, 'word/document.xml').match(/<w:footnoteReference /g)).toHaveLength(2);
    expect(of(files, 'word/footnotes.xml')).toContain('The priory kept a second copy');
    const ended = load({ layout: { ...book.layout, notes: 'end' } });
    const endFiles = docxFiles(ended.compiled, ended.book.layout, new Map(), new Date(0));
    expect(of(endFiles, 'word/endnotes.xml')).toContain('Harrow gives seven parts');
    expect(of(endFiles, 'word/document.xml')).not.toContain('Harrow gives seven parts');
  });

  it('finds what is missing or out of order', () => {
    const { book, items, sources } = load({ author: '' });
    items['i-ch3'].title = 'Chapter 7';
    items['i-ch4'].text = 'See [@gone].';
    items['i-ch4'].doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'See [@gone].' }] }] };
    const compiled = compile(book, items, sources);
    const found = checkBook(book, items, sources, compiled, new Set());
    const texts = found.map((finding) => finding.text);
    expect(found[0]).toMatchObject({ level: 'error', text: '[@gone] is cited, but no source has that key.', itemId: 'i-ch4' });
    expect(texts).toContain('The book has no author.');
    expect(texts).toContain('“Chapter 7” stands in place 3.');
    expect(texts).toContain('Chapter 5 is empty.');
  });
});

describe('printed pages', () => {
  it('starts chapters on right-hand pages and counts from the first chapter', () => {
    const { compiled, book } = load();
    const lengths = compiled.sections.map((part) => (part.kind === 'chapter' ? 2 : 1));
    const numbering = numberPages(compiled.sections, lengths, book.layout);
    for (const part of compiled.sections) if (part.kind !== 'copyright') expect(numbering.start.get(part.id)! % 2).toBe(1);
    expect(numbering.start.get('s2')).toBe(2);
    expect(numbering.folios.slice(0, 8)).toEqual(['', '', '', '', 'v', '', '1', '']);
    expect(numbering.folios).toHaveLength(numbering.total);
    const flowing = numberPages(compiled.sections, lengths, { ...book.layout, chapterStart: 'next' });
    expect(flowing.blankBefore.size).toBe(0);
  });

  it('writes roman numbers', () => {
    expect([1, 4, 9, 14, 40, 99].map(roman)).toEqual(['i', 'iv', 'ix', 'xiv', 'xl', 'xcix']);
  });

  it('reads the places in a PDF', () => {
    const pdf = '%PDF-1.4\n1 0 obj\n<</Type /Catalog\n/Pages 2 0 R\n/Dests 6 0 R>>\nendobj\n2 0 obj\n<</Type /Pages\n/Kids [3 0 R 4 0 R]>>\nendobj\n3 0 obj\n<</Type /Page>>\nendobj\n4 0 obj\n<</Type /Pages\n/Kids [5 0 R]>>\nendobj\n5 0 obj\n<</Type /Page>>\nendobj\n6 0 obj\n<</s1 [3 0 R /XYZ 0 1 0]\n/s2 [5 0 R /XYZ 0 1 0]>>\nendobj\n';
    const { total, start } = readStarts(new TextEncoder().encode(pdf));
    expect(total).toBe(2);
    expect([...start]).toEqual([['s1', 1], ['s2', 2]]);
  });
});

describe('packing', () => {
  it('computes checksums', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('packs files that unpack to the same bytes', async () => {
    const { inflateRawSync } = await import('node:zlib' as string);
    const packed = await zip([{ path: 'mimetype', data: 'plain', stored: true }, { path: 'නම.txt', data: 'words '.repeat(100) }]);
    const view = new DataView(packed.buffer);
    const read = (at: number) => {
      const size = view.getUint32(at + 18, true);
      const name = view.getUint16(at + 26, true);
      const start = at + 30 + name;
      return { name: new TextDecoder().decode(packed.subarray(at + 30, start)), data: packed.subarray(start, start + size), next: start + size };
    };
    const first = read(0);
    expect(first.name).toBe('mimetype');
    expect(new TextDecoder().decode(first.data)).toBe('plain');
    const second = read(first.next);
    expect(second.name).toBe('නම.txt');
    expect(String(inflateRawSync(second.data))).toBe('words '.repeat(100));
  });

  it('reads the size of images', () => {
    const png = new Uint8Array(24);
    new DataView(png.buffer).setUint32(16, 640);
    new DataView(png.buffer).setUint32(20, 480);
    expect(imageSize({ type: 'image/png', bytes: png })).toEqual({ width: 640, height: 480 });
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 1, 0x2c, 1, 0x90, 3]);
    expect(imageSize({ type: 'image/jpeg', bytes: jpeg })).toEqual({ width: 400, height: 300 });
    expect(imageSize({ type: 'image/jpeg', bytes: new Uint8Array(3) }).width).toBeGreaterThan(0);
  });
});
