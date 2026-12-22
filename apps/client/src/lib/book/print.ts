import { backend } from '../backend';
import { contentsOf, isNumbered, startsRight, type Compiled, type Part } from './compile';
import { FONTS, PAGE_SIZES } from './docx';
import type { BookImages } from './epub';
import { escapeXml, headingHtml, notesHtml, toHtml, type HtmlOptions } from './html';
import type { Layout } from './model';

/** The printed pages of a book, counted from the first sheet. */
export interface Numbering {
  /** Sheets in all, blank ones too. */
  total: number;
  /** The first sheet of each part, by its id. */
  start: Map<string, number>;
  /** Parts with a blank sheet before them. */
  blankBefore: Set<string>;
  /** The number printed on each sheet, or an empty text. */
  folios: string[];
}

export function roman(value: number): string {
  const steps: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [size, letters] of steps) for (; value >= size; value -= size) out += letters;
  return out;
}

/** Works out where every part starts, given how many sheets each one fills. */
export function numberPages(parts: Part[], lengths: number[], layout: Layout): Numbering {
  const start = new Map<string, number>();
  const blankBefore = new Set<string>();
  const folios: string[] = [];
  let bodyFrom = 0;
  parts.forEach((part, index) => {
    if (startsRight(part, layout) && folios.length % 2 === 1) {
      blankBefore.add(part.id);
      folios.push('');
    }
    if (part.matter !== 'front' && bodyFrom === 0) bodyFrom = folios.length + 1;
    start.set(part.id, folios.length + 1);
    for (let sheet = 0; sheet < lengths[index]; sheet += 1) {
      const number = folios.length + 1;
      const shown = layout.pageNumbers !== 'none' && isNumbered(part);
      const folio = bodyFrom ? String(number - bodyFrom + 1) : layout.frontNumbers ? roman(number) : '';
      folios.push(shown ? folio : '');
    }
  });
  return { total: folios.length, start, blankBefore, folios };
}

const cssText = (value: string): string => `"${value.replace(/[\\"]/g, '\\$&').replace(/\s+/g, ' ')}"`;

/**
 * Says what stands at the top and foot of every sheet. The engine counts sheets but cannot leave a
 * heading off a chapter's first page or start counting again, so each sheet's text is looked up by
 * its number.
 */
function pageFurniture(compiled: Compiled, layout: Layout, numbering: Numbering): string {
  const heads = numbering.folios.map(() => '');
  const lines = compiled.sections.map((part) => ({ part, from: numbering.start.get(part.id)! }));
  lines.forEach(({ part, from }, index) => {
    const next = lines[index + 1];
    const to = next ? next.from - (numbering.blankBefore.has(next.part.id) ? 1 : 0) : numbering.total + 1;
    if (layout.runningHead === 'none' || part.matter === 'front') return;
    for (let sheet = from + 1; sheet < to; sheet += 1) {
      const own = layout.runningHead === 'chapter' ? part.title || part.label : compiled.title;
      heads[sheet - 1] = sheet % 2 === 0 ? compiled.author || compiled.title : own;
    }
  });
  const list = (name: string, texts: string[]) => `@counter-style ${name} { system: fixed; symbols: ${texts.map(cssText).join(' ') || '""'}; suffix: ""; }`;
  const look = 'font-size: 0.78em; color: #444;';
  const foot = (side: string) => `@bottom-${side} { content: counter(page, book-folio); font-size: 0.85em; }`;
  const outside = layout.pageNumbers === 'outside';
  return `${list('book-head', heads)}
${list('book-folio', numbering.folios)}
@page :left { @top-center { content: counter(page, book-head); ${look} } ${foot(outside ? 'left' : 'center')} }
@page :right { @top-center { content: counter(page, book-head); ${look} } ${foot(outside ? 'right' : 'center')} }`;
}

/** The look of the printed page. Everything is kept under #print-root, away from the app's own styles. */
export function printCss(compiled: Compiled, layout: Layout, numbering: Numbering | null): string {
  const { margins } = layout;
  const page = PAGE_SIZES[layout.page];
  const font = `${FONTS[layout.font].css}, 'Nirmala UI', Georgia, serif`;
  const root = '#print-root';
  const width = page.width - margins.inner - margins.outer;
  return `@page { size: ${page.width}mm ${page.height}mm; margin: ${margins.top}mm ${margins.outer}mm ${margins.bottom}mm ${margins.inner}mm; font-family: ${font}; font-size: ${layout.size}pt; }
@page :left { margin-left: ${margins.outer}mm; margin-right: ${margins.inner}mm; }
${numbering ? pageFurniture(compiled, layout, numbering) : ''}
@media screen { ${root} { display: none; } }
@media print {
  html, body { width: auto !important; height: auto !important; margin: 0 !important; overflow: visible !important; background: #fff !important; }
  body > :not(${root}) { display: none !important; }
  ${root} { display: block; color: #000; font: ${layout.size}pt/${layout.leading} ${font}; font-variant-ligatures: common-ligatures; print-color-adjust: exact; }
  ${root} * { all: revert; box-sizing: border-box; }
  ${root} section { break-before: page; }
  ${root} section:first-of-type { break-before: auto; }
  ${root} .mark { position: absolute; font-size: 1px; line-height: 1px; color: transparent; }
  ${root} p { margin: 0${layout.paragraphs === 'spaced' ? ' 0 0.7em' : ''}; orphans: 2; widows: 2; ${layout.justify ? 'text-align: justify;' : ''} ${layout.hyphens ? 'hyphens: auto;' : ''} ${layout.paragraphs === 'indented' ? 'text-indent: 1.4em;' : ''} }
  ${root} :is(h1, h2, h3, h4, h5, h6, .break) + p, ${root} :is(blockquote, li, td, th, .note, .plain) p { text-indent: 0; }
  ${root} h1 { margin: 22% 0 2.2em; font-size: 1.55em; font-weight: 600; line-height: 1.25; text-align: center; text-wrap: balance; break-after: avoid; }
  ${root} .part h1 { margin-top: 45%; font-size: 1.9em; }
  ${root} h1 :is(.label, .name) { display: block; }
  ${root} h1 .label:not(:last-child) { margin-bottom: 0.7em; font-size: 0.62em; font-weight: 400; }
  ${root} :is(h2, h3, h4, h5, h6) { margin: 1.5em 0 0.5em; font-size: 1.12em; font-weight: 600; line-height: 1.3; break-after: avoid; }
  ${root} .break { margin: 1.1em 0; text-align: center; text-indent: 0; }
  ${root} .page-break { break-before: page; }
  ${root} blockquote { margin: 0.9em 1.6em; }
  ${root} figure { margin: 1em 0; text-align: center; break-inside: avoid; }
  ${root} img { max-width: 100%; max-height: ${page.height - margins.top - margins.bottom - 20}mm; }
  ${root} table { width: 100%; margin: 1em 0; border-collapse: collapse; font-size: 0.92em; }
  ${root} :is(th, td) { padding: 0.25em 0.5em; border: 0.5pt solid #777; text-align: left; vertical-align: top; }
  ${root} :is(th, td, li) p { margin: 0; text-align: left; }
  ${root} :is(ul, ol) { margin: 0.6em 0; padding-left: 1.6em; }
  ${root} .tasks { padding-left: 0; list-style: none; }
  ${root} .tasks p { display: inline; }
  ${root} pre { margin: 0.8em 0; font: 0.85em/1.4 'Commit Mono', Consolas, monospace; white-space: pre-wrap; }
  ${root} code { font-family: 'Commit Mono', Consolas, monospace; font-size: 0.9em; }
  ${root} a { color: inherit; text-decoration: none; }
  ${root} sup { font-size: 0.68em; line-height: 0; }
  ${root} div.notes { margin-top: 1.6em; padding-top: 0.7em; font-size: 0.86em; }
  ${root} div.notes::before { content: ''; display: block; width: 25%; margin-bottom: 0.7em; border-top: 0.5pt solid #000; }
  ${root} .note { margin-bottom: 0.3em; }
  ${root} p.reference.reference { margin-bottom: 0.5em; padding-left: 1.6em; text-align: left; text-indent: -1.6em; }
  ${root} .plain p { text-align: center; hyphens: manual; }
  ${root} .title { padding-top: 38%; }
  ${root} .title h1 { margin: 0 0 0.4em; font-size: 2.1em; }
  ${root} .title .author { margin-top: 3.2em; font-size: 1.15em; }
  ${root} :is(.dedication, .epigraph) { padding-top: 45%; font-style: italic; }
  ${root} .copyright { padding-top: ${(page.height - margins.top - margins.bottom) * 0.72}mm; font-size: 0.82em; }
  ${root} .copyright p { text-align: left; }
  ${root} .line { display: flex; align-items: baseline; margin: 0.42em 0; text-align: left; text-indent: 0; break-inside: avoid; }
  ${root} .line.is-under { padding-left: 1.4em; }
  ${root} .line i { flex: 1; min-width: 1.5em; margin: 0 0.4em; border-bottom: 0.8pt dotted #888; }
  ${root} .contents { max-width: ${width}mm; }
}`;
}

/** The pages as HTML. Without a numbering, page numbers in the contents hold their room open. */
export function printHtml(compiled: Compiled, images: Map<string, string>, numbering: Numbering | null): string {
  const options: HtmlOptions = { epub: false, notesId: compiled.notesId, image: (id) => images.get(id) ?? null, link: (_part, id) => `#${id}` };
  const pageOf = (id: string) => (numbering ? numbering.folios[numbering.start.get(id)! - 1] || '' : '000');
  return compiled.sections
    .map((part) => {
      const text = toHtml(part.blocks, part.id, options);
      let body: string;
      if (part.kind === 'title') {
        body = part.blocks.length
          ? text
          : `<h1>${escapeXml(compiled.title)}</h1>${compiled.subtitle && `<p>${escapeXml(compiled.subtitle)}</p>`}${compiled.author && `<p class="author">${escapeXml(compiled.author)}</p>`}`;
      } else if (part.kind === 'contents') {
        const lines = contentsOf(compiled).map(
          (line) => `<p class="line${line.depth ? ' is-under' : ''}"><a href="#${line.id}">${escapeXml([line.label, line.title].filter(Boolean).join(': ') || 'Untitled')}</a><i></i><span>${pageOf(line.id)}</span></p>`,
        );
        body = headingHtml(part) + text + lines.join('\n');
      } else body = headingHtml(part) + text + (compiled.notesId ? '' : notesHtml(part.notes, part.id, options));
      const plain = ['title', 'dedication', 'epigraph', 'copyright'].includes(part.kind);
      const blank = numbering?.blankBefore.has(part.id) ? '<section>&#160;</section>\n' : '';
      // The link to itself makes the engine note down where the part starts.
      return `${blank}<section class="${part.kind}${plain ? ' plain' : ''}" id="${part.id}" lang="${escapeXml(compiled.language)}"><a class="mark" href="#${part.id}">.</a>${body}</section>`;
    })
    .join('\n');
}

/** Reads where each part starts from a printed PDF: the page every named place is on, counted from 1. */
export function readStarts(pdf: Uint8Array): { total: number; start: Map<string, number> } {
  // Every byte becomes one character, so places in the text are places in the file.
  const text = new TextDecoder('latin1').decode(pdf);
  const objects = new Map<string, string>();
  for (const match of text.matchAll(/(?:^|[\r\n])(\d+) 0 obj\s([\s\S]*?)(?=endobj|stream[\r\n])/g)) objects.set(match[1], match[2]);
  const pages: string[] = [];
  const visit = (id: string) => {
    const body = objects.get(id) ?? '';
    const kids = /\/Kids \[([^\]]*)\]/.exec(body);
    if (kids) for (const kid of kids[1].matchAll(/(\d+) 0 R/g)) visit(kid[1]);
    else pages.push(id);
  };
  const catalog = [...objects.values()].find((body) => /\/Type \/Catalog\b/.test(body)) ?? '';
  const top = /\/Pages (\d+) 0 R/.exec(catalog)?.[1];
  if (top) visit(top);
  const named = /\/Dests (\d+) 0 R/.exec(catalog)?.[1];
  const start = new Map<string, number>();
  for (const match of (objects.get(named ?? '') ?? '').matchAll(/\/([\w-]+) \[(\d+) 0 R/g)) start.set(match[1], pages.indexOf(match[2]) + 1);
  return { total: pages.length, start };
}

const FACES = ['400', '600', 'italic 400', 'italic 600'];

/** Lays the book out for print and has it printed twice: once to see where pages fall, once with their numbers. */
export async function makePdf(compiled: Compiled, layout: Layout, images: BookImages): Promise<{ pdf: Uint8Array; numbering: Numbering }> {
  const urls = new Map([...images].map(([id, { type, bytes }]) => [id, URL.createObjectURL(new Blob([bytes as BlobPart], { type }))]));
  const root = document.createElement('div');
  root.id = 'print-root';
  root.lang = compiled.language;
  const style = document.createElement('style');
  const title = document.title;
  const show = async (numbering: Numbering | null) => {
    style.textContent = printCss(compiled, layout, numbering);
    root.innerHTML = printHtml(compiled, urls, numbering);
    await Promise.all([...root.querySelectorAll('img')].map((image) => image.decode().catch(() => undefined)));
  };
  try {
    document.head.append(style);
    document.body.append(root);
    // The PDF takes its title from the window.
    document.title = compiled.title;
    // Nothing on screen asks for these faces, so they are fetched before printing needs them.
    await Promise.all(FACES.map((face) => document.fonts.load(`${face} 12pt ${FONTS[layout.font].css}`)));
    await show(null);
    const { total, start } = readStarts(await backend().bookPdf());
    const from = compiled.sections.map((part) => start.get(part.id) ?? 0);
    if (!compiled.sections.length || from.includes(0)) throw new Error('The pages could not be counted, so no PDF was made.');
    const numbering = numberPages(compiled.sections, from.map((page, index) => (from[index + 1] ?? total + 1) - page), layout);
    await show(numbering);
    const pdf = await backend().bookPdf();
    const printed = readStarts(pdf);
    if (printed.total !== numbering.total) throw new Error('The pages moved while they were numbered. Try again.');
    return { pdf, numbering };
  } finally {
    document.title = title;
    root.remove();
    style.remove();
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }
}
