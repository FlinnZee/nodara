import type { JSONContent } from '@tiptap/react';
import type { CitationStyle, Entry, Source, SourceKind } from './model';

/** [@key], [@key, p. 12] or [@one; @two] in the text, and ^[a note]. */
export const MARKS = /\[@([^\]\n]+)\]|\^\[([^\]\n]+)\]/g;

export interface Citation {
  key: string;
  /** The place in the source, as written: "p. 12". */
  at: string;
}

export function parseCitation(inside: string): Citation[] {
  return inside
    .split(';')
    .map((part) => part.trim().replace(/^@/, ''))
    .filter(Boolean)
    .map((part) => {
      const comma = part.indexOf(',');
      return comma < 0 ? { key: part, at: '' } : { key: part.slice(0, comma).trim(), at: part.slice(comma + 1).trim() };
    });
}

export const SOURCE_KIND: Record<SourceKind, string> = {
  book: 'Book',
  chapter: 'Chapter in a book',
  article: 'Paper or article',
  website: 'Website',
  interview: 'Interview',
  document: 'Document',
};

interface Name {
  last: string;
  first: string;
}

/** "Marren, Ilsa; Priory of Saint Anne": a name without a comma is taken whole, as for an organisation. */
export function parseNames(authors: string): Name[] {
  return authors
    .split(';')
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      const comma = name.indexOf(',');
      return comma < 0 ? { last: name, first: '' } : { last: name.slice(0, comma).trim(), first: name.slice(comma + 1).trim() };
    });
}

const initials = (first: string): string =>
  first
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => `${Array.from(part)[0]}.`)
    .join(' ');

type Inline = JSONContent[];
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const italic = (value: string): JSONContent => ({ type: 'text', text: value, marks: [{ type: 'italic' }] });

/** Puts pieces together, leaving out the empty ones, and never doubles a full stop. */
function join(...pieces: (JSONContent | string | false | '')[]): Inline {
  const out: Inline = [];
  for (const piece of pieces) {
    if (!piece) continue;
    const node = typeof piece === 'string' ? text(piece) : piece;
    if (!node.text) continue;
    const before = out.at(-1);
    const value = before && /[.?!]$/.test(before.text ?? '') && node.text.startsWith('.') ? node.text.slice(1) : node.text;
    if (!value) continue;
    if (before && !before.marks && !node.marks) before.text += value;
    else out.push({ ...node, text: value });
  }
  return out;
}

const web = (source: Source): string =>
  source.doi ? `https://doi.org/${source.doi.replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, '')}` : source.url;

const pageLabel = (pages: string): string => (/[-–,]/.test(pages) ? 'pp. ' : 'p. ') + pages.replace(/(\d)\s*-\s*(\d)/g, '$1–$2');
const span = (pages: string): string => pages.replace(/(\d)\s*-\s*(\d)/g, '$1–$2');
/** "p. 12" becomes "12" where a style leaves the abbreviation out. */
const bare = (at: string): string => at.replace(/^pp?\.\s*/i, '');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dayParts(day: string): { day: number; month: string; year: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? { year: match[1], month: MONTHS[Number(match[2]) - 1] ?? '', day: Number(match[3]) } : null;
}

const list = (names: string[], and: string, comma: boolean): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}${comma ? ',' : ''} ${and} ${names.at(-1)}`;

/** The authors at the head of a reference. */
function headNames(source: Source, style: CitationStyle): string {
  const names = parseNames(source.authors);
  if (!names.length) return '';
  const reversed = ({ last, first }: Name) => (first ? `${last}, ${first}` : last);
  const straight = ({ last, first }: Name) => (first ? `${first} ${last}` : last);
  if (style === 'apa') return list(names.map(({ last, first }) => (first ? `${last}, ${initials(first)}` : last)), '&', true);
  if (style === 'ieee') return list(names.map(({ last, first }) => (first ? `${initials(first)} ${last}` : last)), 'and', names.length > 2);
  if (style === 'mla' && names.length > 2) return `${reversed(names[0])}, et al.`;
  return list([reversed(names[0]), ...names.slice(1).map(straight)], 'and', true);
}

/** The authors as a citation in the text names them. */
function shortNames(source: Source, style: CitationStyle): string {
  const names = parseNames(source.authors).map((name) => name.last);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ${style === 'apa' ? '&' : 'and'} ${names[1]}`;
  return `${names[0]} et al.`;
}

const isPiece = (source: Source): boolean => source.kind === 'article' || source.kind === 'chapter' || source.kind === 'website';

/** A source as it stands in the bibliography. `asNotes`: citations are notes, which changes Chicago's order. */
export function reference(source: Source, style: CitationStyle, asNotes = false): Inline {
  const names = headNames(source, style);
  const dot = (value: string) => value && (/[.?!]$/.test(value) ? value : `${value}.`);
  const year = source.year;
  const link = web(source);
  const read = dayParts(source.accessed);
  const title = source.title || 'Untitled';
  const { container, publisher, volume, issue, pages, kind } = source;

  if (style === 'apa') {
    const start = names ? `${dot(names)} (${year || 'n.d.'}). ` : '';
    const undated = names ? '' : ` (${year || 'n.d.'})`;
    const end = link && (kind === 'website' && read ? ` Retrieved ${read.month} ${read.day}, ${read.year}, from ${link}` : ` ${link}`);
    if (kind === 'article') {
      return join(start, title, undated, '. ', container && italic(container), volume && ', ', volume && italic(volume), issue && `(${issue})`, pages && `, ${span(pages)}`, '.', end);
    }
    if (kind === 'chapter') {
      return join(start, title, undated, '. In ', italic(container || 'Untitled'), pages && ` (${pageLabel(pages)})`, '. ', publisher && `${dot(publisher)}`, end);
    }
    const about = kind === 'interview' ? ' [Interview]' : '';
    return join(start, italic(title), undated, about, '.', container && ` ${dot(container)}`, publisher && ` ${dot(publisher)}`, end);
  }

  if (style === 'mla') {
    const start = names && `${dot(names)} `;
    const accessed = read && kind === 'website' ? ` Accessed ${read.day} ${read.month.length > 4 ? `${read.month.slice(0, 3)}.` : read.month} ${read.year}.` : '';
    const parts = [publisher, volume && `vol. ${volume}`, issue && `no. ${issue}`, year, pages && pageLabel(pages), link].filter(Boolean).join(', ');
    if (isPiece(source)) return join(start, `“${dot(title)}” `, container && italic(container), container && parts && ', ', parts, '.', accessed);
    const about = kind === 'interview' ? ' Interview.' : '';
    return join(start, italic(title), '.', about, container && ` ${container},`, parts && ` ${parts}`, parts && '.', accessed);
  }

  if (style === 'chicago') {
    const dated = !asNotes;
    const start = join(names && `${dot(names)} `, dated && `${year ? dot(year) : 'n.d.'} `);
    const accessed = !source.doi && read && kind === 'website' ? ` Accessed ${read.month} ${read.day}, ${read.year}.` : '';
    const end = `${accessed}${link && ` ${link}.`}`;
    if (kind === 'article') {
      const where = dated
        ? `${volume && ` ${volume}`}${issue && ` (${issue})`}`
        : `${volume && ` ${volume}`}${issue && `, no. ${issue}`}${year && ` (${year})`}`;
      return join(...start, `“${dot(title)}” `, container && italic(container), where, pages && `: ${span(pages)}`, '.', end);
    }
    if (kind === 'chapter' || kind === 'website') {
      const house = dated ? publisher : [publisher, year].filter(Boolean).join(', ');
      const within = kind === 'chapter' ? 'In ' : '';
      return join(...start, `“${dot(title)}” `, container && within, container && italic(container), container && pages && `, ${span(pages)}`, container && '.', house && ` ${dot(house)}`, end);
    }
    const house = [container, publisher, !dated && year].filter(Boolean).join(', ');
    return join(...start, italic(title), '.', kind === 'interview' && ' Interview.', house && ` ${dot(house)}`, end);
  }

  const start = names && `${names}, `;
  const online = link && !source.doi && (read ? ` Accessed: ${read.month.slice(0, 3)}. ${read.day}, ${read.year}. [Online]. Available: ${link}` : ` [Online]. Available: ${link}`);
  const doi = source.doi && ` doi: ${web(source).replace('https://doi.org/', '')}.`;
  if (isPiece(source)) {
    const rest = [volume && `vol. ${volume}`, issue && `no. ${issue}`, pages && pageLabel(pages), publisher, year].filter(Boolean).join(', ');
    return join(start, `“${title},” `, kind === 'chapter' && container && 'in ', container && italic(container), container && rest && ', ', rest, '.', doi, online);
  }
  const rest = [container, publisher, year].filter(Boolean).join(', ');
  return join(start, italic(title), kind === 'interview' && ' [Interview]', '.', rest && ` ${dot(rest)}`, doi, online);
}

/** Collects the sources a book cites, in the order they first appear, and writes the citations out. */
export class Citations {
  private readonly byKey: Map<string, Entry<Source>>;
  private readonly cited: Entry<Source>[] = [];
  readonly unknown = new Set<string>();

  constructor(
    private readonly sources: Entry<Source>[],
    private readonly style: CitationStyle,
    private readonly asNotes: boolean,
  ) {
    this.byKey = new Map(sources.map((source) => [source.key.toLowerCase(), source]));
  }

  private find(key: string): { source: Entry<Source>; first: boolean } | null {
    const source = this.byKey.get(key.toLowerCase());
    if (!source) {
      this.unknown.add(key);
      return null;
    }
    const first = !this.cited.includes(source);
    if (first) this.cited.push(source);
    return { source, first };
  }

  /** Two works by the same authors in one year are told apart as 2020a and 2020b. */
  private yearOf(source: Source): string {
    const twins = this.sources.filter((other) => other.year === source.year && shortNames(other, this.style) === shortNames(source, this.style));
    const at = twins.indexOf(source as Entry<Source>);
    return (source.year || 'n.d.') + (twins.length > 1 && source.authors ? String.fromCharCode(97 + at) : '');
  }

  /** What stands in the text, as in (Marren, 2020, p. 12) or [3, p. 12]. */
  inText(citations: Citation[]): Inline {
    const parts = citations.map(({ key, at }): Inline => {
      const found = this.find(key);
      if (!found) return [text(`${key}?`)];
      const { source } = found;
      const title = isPiece(source) ? text(`“${source.title}”`) : italic(source.title || 'Untitled');
      const who = shortNames(source, this.style) || title;
      if (this.style === 'apa') return join(who, `, ${this.yearOf(source)}`, at && `, ${at}`);
      if (this.style === 'mla') return join(who, at && ` ${bare(at)}`);
      if (this.style === 'chicago') return join(who, ` ${this.yearOf(source)}`, at && `, ${bare(at)}`);
      return [text(`[${this.cited.indexOf(source) + 1}${at && `, ${at}`}]`)];
    });
    if (this.style === 'ieee') return join(...parts.flatMap((part, index) => (index ? [text(', '), ...part] : part)));
    return join('(', ...parts.flatMap((part, index) => (index ? [text('; '), ...part] : part)), ')');
  }

  /** What stands in a note: the source in full the first time, and in short after that. */
  inNote(citations: Citation[]): Inline {
    const parts = citations.map(({ key, at }): Inline => {
      const found = this.find(key);
      if (!found) return [text(`${key}?`)];
      const { source, first } = found;
      if (!first) {
        const short = source.title.split(/[:.?]/)[0].split(' ').slice(0, 5).join(' ');
        const who = shortNames(source, this.style);
        return join(who && `${who}, `, isPiece(source) ? `“${short}”` : italic(short), at && `, ${bare(at)}`);
      }
      const full = reference(source, this.style, true).map((node) => ({ ...node }));
      const last = full.at(-1);
      if (last?.text) last.text = last.text.replace(/\.$/, '');
      return join(...full, at && `, ${bare(at)}`);
    });
    return join(...parts.flatMap((part, index) => (index ? [text('; '), ...part] : part)), '.');
  }

  /** The bibliography: by author, or numbered in the order of citing for IEEE. */
  bibliography(): Inline[] {
    if (this.style === 'ieee') return this.cited.map((source, index) => join(`[${index + 1}] `, ...reference(source, 'ieee')));
    const sortKey = (source: Source) => `${source.authors || source.title} ${source.year} ${source.title}`;
    return [...this.cited]
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
      .map((source) => reference({ ...source, year: this.style === 'mla' || this.asNotes || !source.year ? source.year : this.yearOf(source) }, this.style, this.asNotes));
  }

  get used(): Entry<Source>[] {
    return this.cited;
  }
}

/** A key nothing else uses: "marren2020", then "marren2020b". */
export function keyFor(source: Pick<Source, 'authors' | 'title' | 'year'>, taken: string[]): string {
  const word = parseNames(source.authors)[0]?.last || source.title.split(/\s+/).find((part) => part.length > 3) || 'source';
  const base = word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '') + source.year.replace(/\D/g, '');
  const used = new Set(taken.map((key) => key.toLowerCase()));
  if (!used.has(base)) return base;
  for (let index = 1; ; index += 1) {
    const key = base + (index < 26 ? String.fromCharCode(97 + index) : index);
    if (!used.has(key)) return key;
  }
}
