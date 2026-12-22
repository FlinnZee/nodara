import type { JSONContent } from '@tiptap/react';
import { imageId } from '../images';
import { contentsOf, headingOf, isNumbered, startsRight, type Compiled, type FootNote, type Part } from './compile';
import { IMAGE_EXTENSION, type BookImages } from './epub';
import { escapeXml } from './html';
import type { BookFont, Layout, PageSize } from './model';
import type { ZipFile } from './zip';

/** Width and height in millimetres. */
export const PAGE_SIZES: Record<PageSize, { label: string; width: number; height: number }> = {
  '5x8': { label: '5 × 8 in', width: 127, height: 203.2 },
  a5: { label: 'A5', width: 148, height: 210 },
  '5.5x8.5': { label: '5.5 × 8.5 in', width: 139.7, height: 215.9 },
  '6x9': { label: '6 × 9 in', width: 152.4, height: 228.6 },
  a4: { label: 'A4', width: 210, height: 297 },
  letter: { label: 'US Letter', width: 215.9, height: 279.4 },
};

/** `css` is what the app prints with; `word` is a typeface Word finds on Windows. */
export const FONTS: Record<BookFont, { label: string; css: string; word: string }> = {
  literata: { label: 'Literata', css: "'Literata Variable'", word: 'Georgia' },
  georgia: { label: 'Georgia', css: 'Georgia', word: 'Georgia' },
  times: { label: 'Times New Roman', css: "'Times New Roman'", word: 'Times New Roman' },
  cambria: { label: 'Cambria', css: 'Cambria', word: 'Cambria' },
  onest: { label: 'Onest', css: "'Onest Variable'", word: 'Segoe UI' },
  nirmala: { label: 'Nirmala UI', css: "'Nirmala UI'", word: 'Nirmala UI' },
};

const TWIPS_PER_MM = 1440 / 25.4;
const EMU_PER_MM = 36_000;
const EMU_PER_PIXEL = 9525;
const mm = (value: number) => Math.round(value * TWIPS_PER_MM);

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** The size of an image in pixels, read from its first bytes. */
export function imageSize({ type, bytes }: { type: string; bytes: Uint8Array }): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fallback = { width: 600, height: 400 };
  try {
    if (type === 'image/png') return { width: view.getUint32(16), height: view.getUint32(20) };
    if (type === 'image/gif') return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    if (type === 'image/webp') {
      const kind = String.fromCharCode(...bytes.subarray(12, 16));
      const three = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
      if (kind === 'VP8X') return { width: three(24) + 1, height: three(27) + 1 };
      if (kind === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    // JPEG: walk the segments to the frame header.
    for (let at = 2; at < bytes.length; ) {
      const marker = view.getUint16(at);
      if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
        return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      }
      at += 2 + view.getUint16(at + 2);
    }
  } catch {
    // Cut short or unusual; the picture still shows, in an ordinary shape.
  }
  return fallback;
}

/** Builds the parts of a Word document. */
class Writer {
  readonly links: string[] = [];
  readonly notes: { id: number; xml: string }[] = [];
  /** One numbering for each list, so each starts again at its own first number. */
  readonly lists: { ordered: boolean; start: number }[] = [];
  private drawings = 0;

  constructor(
    private readonly compiled: Compiled,
    private readonly layout: Layout,
    private readonly images: BookImages,
  ) {}

  private get noteTag(): 'footnote' | 'endnote' {
    return this.compiled.notesId ? 'endnote' : 'footnote';
  }

  private linkId(target: string): string {
    let at = this.links.indexOf(target);
    if (at < 0) at = this.links.push(target) - 1;
    return `link${at + 1}`;
  }

  inline(nodes: JSONContent[] = [], notes: FootNote[]): string {
    return nodes
      .map((node): string => {
        if (node.type === 'hardBreak') return '<w:r><w:br/></w:r>';
        if (node.type === 'noteRef') {
          const note = notes.find((item) => item.number === node.attrs!.number);
          const id = this.notes.length + 1;
          const entry = { id, xml: '' };
          this.notes.push(entry);
          const tag = this.noteTag;
          entry.xml = `<w:${tag} w:id="${id}"><w:p><w:pPr><w:pStyle w:val="NoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="NoteReference"/></w:rPr><w:${tag}Ref/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${this.inline(note?.content, [])}</w:p></w:${tag}>`;
          return `<w:r><w:rPr><w:rStyle w:val="NoteReference"/></w:rPr><w:${tag}Reference w:id="${id}"/></w:r>`;
        }
        if (node.type === 'image') return this.image(node);
        if (node.type !== 'text') return this.inline(node.content, notes);
        const marks = new Set((node.marks ?? []).map((mark) => mark.type));
        const href = String(node.marks?.find((mark) => mark.type === 'link')?.attrs?.href ?? '');
        const isLink = /^(https?:|mailto:)/i.test(href);
        // Word reads these in the order its schema sets.
        const looks = [
          isLink ? '<w:rStyle w:val="Hyperlink"/>' : marks.has('code') ? '<w:rStyle w:val="CodeText"/>' : '',
          marks.has('bold') ? '<w:b/><w:bCs/>' : '',
          marks.has('italic') ? '<w:i/><w:iCs/>' : '',
          marks.has('strike') ? '<w:strike/>' : '',
          marks.has('underline') ? '<w:u w:val="single"/>' : '',
        ].join('');
        const lines = (node.text ?? '').split('\n').map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`);
        const run = `<w:r>${looks ? `<w:rPr>${looks}</w:rPr>` : ''}${lines.join('<w:br/>')}</w:r>`;
        return isLink ? `<w:hyperlink r:id="${this.linkId(href)}">${run}</w:hyperlink>` : run;
      })
      .join('');
  }

  private image(node: JSONContent): string {
    const id = imageId(String(node.attrs?.src ?? ''));
    const image = id ? this.images.get(id) : undefined;
    if (!id || !image) return '';
    const page = PAGE_SIZES[this.layout.page];
    const { margins } = this.layout;
    const size = imageSize(image);
    const room = { width: (page.width - margins.inner - margins.outer) * EMU_PER_MM, height: (page.height - margins.top - margins.bottom) * 0.85 * EMU_PER_MM };
    const scale = Math.min(1, room.width / (size.width * EMU_PER_PIXEL), room.height / (size.height * EMU_PER_PIXEL));
    const extent = `cx="${Math.round(size.width * EMU_PER_PIXEL * scale)}" cy="${Math.round(size.height * EMU_PER_PIXEL * scale)}"`;
    this.drawings += 1;
    const about = `id="${this.drawings}" name="Picture ${this.drawings}" descr="${escapeXml(String(node.attrs?.alt ?? ''))}"`;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${extent}/><wp:docPr ${about}/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr ${about}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img-${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  paragraph(style: string, runs: string, extra = ''): string {
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${runs}</w:p>`;
  }

  blocks(nodes: JSONContent[], notes: FootNote[], base = 'BodyText', list?: { id: number; level: number }): string {
    // The first paragraph after a heading or a break starts at the margin.
    let first = base === 'BodyText';
    return nodes
      .map((node, index): string => {
        const opening = first;
        first = false;
        const numbered = list && index === 0 ? `<w:numPr><w:ilvl w:val="${list.level}"/><w:numId w:val="${list.id}"/></w:numPr>` : '';
        const indent = list && index > 0 ? `<w:ind w:left="${(list.level + 1) * 360}"/>` : '';
        switch (node.type) {
          case 'paragraph':
            if (node.attrs?.reference) return this.paragraph('Reference', this.inline(node.content, notes));
            return this.paragraph(list ? 'ListText' : opening ? 'FirstParagraph' : base, this.inline(node.content, notes), numbered || indent);
          case 'heading':
          case 'sceneTitle':
            first = base === 'BodyText';
            return this.paragraph(`Heading${Math.min(4, Number(node.attrs?.level ?? 2))}`, this.inline(node.content, notes));
          case 'sceneBreak':
          case 'sceneSpace':
            first = base === 'BodyText';
            return this.paragraph('SceneBreak', node.type === 'sceneBreak' ? '<w:r><w:t>* * *</w:t></w:r>' : '');
          case 'pageBreak':
            first = base === 'BodyText';
            return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
          case 'image':
            return this.paragraph('Picture', this.inline([node], notes));
          case 'blockquote':
            return this.blocks(node.content ?? [], notes, 'BlockQuote');
          case 'codeBlock':
            return this.paragraph('CodeBlock', this.inline(node.content, notes));
          case 'bulletList':
          case 'orderedList': {
            this.lists.push({ ordered: node.type === 'orderedList', start: Number(node.attrs?.start ?? 1) });
            const id = this.lists.length;
            const level = list ? list.level + 1 : 0;
            return (node.content ?? []).map((item) => this.blocks(item.content ?? [], notes, base, { id, level: Math.min(8, level) })).join('');
          }
          case 'taskList':
            return (node.content ?? [])
              .map((item) => {
                const box = `<w:r><w:t xml:space="preserve">${item.attrs?.checked ? '☑' : '☐'} </w:t></w:r>`;
                const [head, ...rest] = item.content ?? [];
                return this.paragraph('ListText', box + this.inline(head?.content, notes)) + this.blocks(rest, notes, 'ListText');
              })
              .join('');
          case 'table':
            return this.table(node, notes);
          default:
            return node.content ? this.blocks(node.content, notes, base) : '';
        }
      })
      .join('');
  }

  private table(node: JSONContent, notes: FootNote[]): string {
    const rows = node.content ?? [];
    const spanOf = (cell: JSONContent, name: string) => Math.max(1, Number(cell.attrs?.[name] ?? 1));
    const columns = Math.max(1, ...rows.map((row) => (row.content ?? []).reduce((sum, cell) => sum + spanOf(cell, 'colspan'), 0)));
    const page = PAGE_SIZES[this.layout.page];
    const width = Math.floor(mm(page.width - this.layout.margins.inner - this.layout.margins.outer) / columns);
    /** Rows a cell above still reaches down over, by column. */
    const reach = new Map<number, { rows: number; columns: number }>();
    const body = rows.map((row) => {
      let column = 0;
      let xml = '';
      const covered = () => {
        for (let above = reach.get(column); above && above.rows > 0; above = reach.get(column)) {
          above.rows -= 1;
          xml += `<w:tc><w:tcPr><w:tcW w:w="${width * above.columns}" w:type="dxa"/>${above.columns > 1 ? `<w:gridSpan w:val="${above.columns}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
          column += above.columns;
        }
      };
      for (const cell of row.content ?? []) {
        covered();
        const wide = spanOf(cell, 'colspan');
        const tall = spanOf(cell, 'rowspan');
        if (tall > 1) reach.set(column, { rows: tall - 1, columns: wide });
        const style = cell.type === 'tableHeader' ? 'TableHeading' : 'TableText';
        const inside = this.blocks(cell.content ?? [], notes, style);
        xml += `<w:tc><w:tcPr><w:tcW w:w="${width * wide}" w:type="dxa"/>${wide > 1 ? `<w:gridSpan w:val="${wide}"/>` : ''}${tall > 1 ? '<w:vMerge w:val="restart"/>' : ''}</w:tcPr>${inside.endsWith('</w:p>') ? inside : `${inside}<w:p/>`}</w:tc>`;
        column += wide;
      }
      covered();
      return `<w:tr>${xml}</w:tr>`;
    });
    const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="888888"/>`).join('');
    const grid = `<w:gridCol w:w="${width}"/>`.repeat(columns);
    return `<w:tbl><w:tblPr><w:tblW w:w="${width * columns}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body.join('')}</w:tbl>${this.paragraph('FirstParagraph', '')}`;
  }
}

const run = (value: string) => `<w:r><w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r>`;
const field = (code: string, result: string, dirty = false) =>
  `<w:r><w:fldChar w:fldCharType="begin"${dirty ? ' w:dirty="true"' : ''}/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

function stylesXml(compiled: Compiled, layout: Layout): string {
  const font = FONTS[layout.font].word;
  const size = Math.round(layout.size * 2);
  const line = Math.round(layout.leading * 240 * 0.86);
  const spaced = layout.paragraphs === 'spaced';
  const justify = layout.justify ? '<w:jc w:val="both"/>' : '';
  const style = (id: string, name: string, paragraph: string, text = '', based = 'Normal', next = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${based}"/>`}${next ? `<w:next w:val="${next}"/>` : ''}<w:qFormat/><w:pPr>${paragraph}</w:pPr>${text ? `<w:rPr>${text}</w:rPr>` : ''}</w:style>`;
  const sized = (factor: number) => `<w:sz w:val="${Math.round(size * factor)}"/><w:szCs w:val="${Math.round(size * factor)}"/>`;
  const heading = (level: number, factor: number, paragraph: string) =>
    style(`Heading${level}`, `heading ${level}`, `<w:keepNext/><w:keepLines/>${paragraph}<w:outlineLvl w:val="${level - 1}"/>`, `<w:b/><w:bCs/>${sized(factor)}`, 'Normal', 'FirstParagraph');
  const after = spaced ? Math.round(layout.size * 12) : 0;
  return `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${compiled.language.startsWith('si') ? 'Nirmala UI' : font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="${escapeXml(compiled.language)}" w:bidi="${escapeXml(compiled.language === 'si' ? 'si-LK' : compiled.language)}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
${style('Normal', 'Normal', '').replace('w:styleId', 'w:default="1" w:styleId')}
${style('BodyText', 'Body Text', `<w:spacing w:after="${after}"/>${spaced ? '' : '<w:ind w:firstLine="280"/>'}${justify}`)}
${style('FirstParagraph', 'First Paragraph', '<w:ind w:firstLine="0"/>', '', 'BodyText', 'BodyText')}
${heading(1, 1.5, '<w:spacing w:before="1800" w:after="600"/><w:jc w:val="center"/>')}
${heading(2, 1.15, '<w:spacing w:before="360" w:after="120"/>')}
${heading(3, 1.05, '<w:spacing w:before="280" w:after="100"/>')}
${heading(4, 1, '<w:spacing w:before="240" w:after="80"/>')}
${style('Label', 'Chapter Label', '<w:keepNext/><w:spacing w:before="1800" w:after="120"/><w:jc w:val="center"/>', '<w:color w:val="555555"/>')}
${style('BookTitle', 'Title', '<w:spacing w:before="3000" w:after="200"/><w:jc w:val="center"/>', `<w:b/><w:bCs/>${sized(2.2)}`)}
${style('Centred', 'Centred', '<w:jc w:val="center"/>', sized(1.1))}
${style('Dedication', 'Dedication', '<w:spacing w:before="2400"/><w:jc w:val="center"/>', '<w:i/><w:iCs/>')}
${style('Small', 'Copyright', '', sized(0.85))}
${style('SceneBreak', 'Scene Break', '<w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/>')}
${style('BlockQuote', 'Quote', '<w:spacing w:after="120"/><w:ind w:left="480" w:right="480"/>')}
${style('CodeBlock', 'Code', '<w:spacing w:before="120" w:after="120"/>', `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>${sized(0.88)}`)}
${style('ListText', 'List Paragraph', '<w:spacing w:after="60"/>')}
${style('Picture', 'Picture', '<w:keepNext/><w:spacing w:before="200" w:after="200"/><w:jc w:val="center"/>')}
${style('TableText', 'Table Text', '<w:spacing w:before="40" w:after="40"/>', sized(0.92))}
${style('TableHeading', 'Table Heading', '<w:spacing w:before="40" w:after="40"/>', `<w:b/><w:bCs/>${sized(0.92)}`)}
${style('Reference', 'Bibliography', '<w:spacing w:after="120"/><w:ind w:left="480" w:hanging="480"/>')}
${style('NoteText', 'footnote text', '', sized(0.85))}
${style('Header', 'header', '<w:jc w:val="center"/>', `<w:color w:val="555555"/>${sized(0.8)}`)}
${style('Footer', 'footer', '<w:jc w:val="center"/>', sized(0.85))}
${style('TOC1', 'toc 1', `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${mm(PAGE_SIZES[layout.page].width - layout.margins.inner - layout.margins.outer)}"/></w:tabs><w:spacing w:after="80"/>`)}
<w:style w:type="character" w:styleId="NoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="CodeText"><w:name w:val="Code Text"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F4E99"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;
}

/** The files of a Word document, ready to be packed. */
export function docxFiles(compiled: Compiled, layout: Layout, images: BookImages, now: Date): ZipFile[] {
  const writer = new Writer(compiled, layout, images);
  const page = PAGE_SIZES[layout.page];
  const { margins } = layout;
  // Word gathers endnotes at the end by itself, so the section made for them is left out.
  const sections = compiled.sections.filter((part) => part.kind !== 'notes');

  const heading = (part: Part): string => {
    const name = escapeXml(`mark_${part.id}`);
    const id = sections.indexOf(part) + 1;
    const marked = (runs: string) => `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${runs}<w:bookmarkEnd w:id="${id}"/>`;
    if (part.label && part.title) {
      return writer.paragraph('Label', run(part.label)) + writer.paragraph('Heading1', marked(run(part.title)), '<w:spacing w:before="0"/>');
    }
    return writer.paragraph('Heading1', marked(run(part.label || part.title || 'Untitled')));
  };

  const contents = (): string => {
    const lines = contentsOf(compiled).filter((line) => line.id !== compiled.notesId);
    const entries = lines.map((line) => `<w:hyperlink w:anchor="mark_${line.id}">${run(headingOf(line))}</w:hyperlink>`);
    if (!entries.length) return '';
    // One field over all its lines: Word refreshes it, with page numbers, when asked to.
    const [begin, end] = field('TOC \\o "1-1" \\h \\z', '\u0000', true).split('\u0000');
    return entries.map((entry, index) => writer.paragraph('TOC1', (index === 0 ? begin : '') + entry + (index === entries.length - 1 ? end : ''))).join('');
  };

  const bodyOf = (part: Part): string => {
    const text = (base: string) => writer.blocks(part.blocks, part.notes, base);
    if (part.kind === 'title') {
      if (part.blocks.length) return text('Centred');
      return [
        writer.paragraph('BookTitle', run(compiled.title)),
        compiled.subtitle && writer.paragraph('Centred', run(compiled.subtitle)),
        compiled.author && writer.paragraph('Centred', run(compiled.author), '<w:spacing w:before="900"/>'),
      ]
        .filter(Boolean)
        .join('');
    }
    if (part.kind === 'copyright') return text('Small');
    if (part.kind === 'dedication' || part.kind === 'epigraph') return text('Dedication');
    if (part.kind === 'contents') return writer.paragraph('Heading1', run(part.title)) + text('BodyText') + contents();
    return heading(part) + text('BodyText');
  };

  const sectionProps = (part: Part | null, starts: boolean, last: boolean): string => {
    const matter = part?.matter === 'front' ? 'front' : 'main';
    const numbered = (!part || isNumbered(part)) && layout.pageNumbers !== 'none' && (matter === 'main' || layout.frontNumbers);
    const references = [
      ...(matter === 'main' && layout.runningHead !== 'none' ? ['<w:headerReference w:type="default" r:id="head-odd"/>', '<w:headerReference w:type="even" r:id="head-even"/>'] : ['<w:headerReference w:type="default" r:id="none"/>', '<w:headerReference w:type="even" r:id="none"/>']),
      '<w:headerReference w:type="first" r:id="none"/>',
      ...(numbered ? ['<w:footerReference w:type="default" r:id="foot-odd"/>', '<w:footerReference w:type="even" r:id="foot-even"/>', '<w:footerReference w:type="first" r:id="foot-odd"/>'] : ['<w:footerReference w:type="default" r:id="no-foot"/>', '<w:footerReference w:type="even" r:id="no-foot"/>', '<w:footerReference w:type="first" r:id="no-foot"/>']),
    ].join('');
    const type = part && startsRight(part, layout) ? 'oddPage' : 'nextPage';
    const number = matter === 'front' ? `<w:pgNumType w:fmt="lowerRoman"${starts ? ' w:start="1"' : ''}/>` : starts ? '<w:pgNumType w:start="1"/>' : '';
    const props = `<w:sectPr>${references}<w:type w:val="${type}"/><w:pgSz w:w="${mm(page.width)}" w:h="${mm(page.height)}"/><w:pgMar w:top="${mm(margins.top)}" w:right="${mm(margins.outer)}" w:bottom="${mm(margins.bottom)}" w:left="${mm(margins.inner)}" w:header="${mm(margins.top / 2)}" w:footer="${mm(margins.bottom / 2)}" w:gutter="0"/>${number}<w:titlePg/></w:sectPr>`;
    // The paragraph that carries a section's settings takes no room of its own.
    return last ? props : `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${props}</w:pPr></w:p>`;
  };

  let started = false;
  const body = sections.map((part, index) => {
    const front = part.matter === 'front';
    const starts = front ? index === 0 : !started;
    if (!front) started = true;
    return bodyOf(part) + sectionProps(part, starts, index === sections.length - 1);
  });
  const documentXml = `${HEAD}<w:document ${NS}><w:body>${body.join('') || sectionProps(null, true, true)}</w:body></w:document>`;

  const tag = compiled.notesId ? 'endnote' : 'footnote';
  const separators = `<w:${tag} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${tag}><w:${tag} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${tag}>`;
  const notesXml = `${HEAD}<w:${tag}s ${NS}>${separators}${writer.notes.map((note) => note.xml).join('')}</w:${tag}s>`;

  const bullets = ['•', '◦', '▪'];
  const numbering = writer.lists.map(({ ordered, start }, index) => {
    const levels = Array.from({ length: 9 }, (_, level) => {
      const look = ordered ? `<w:numFmt w:val="${['decimal', 'lowerLetter', 'lowerRoman'][level % 3]}"/><w:lvlText w:val="%${level + 1}."/>` : `<w:numFmt w:val="bullet"/><w:lvlText w:val="${bullets[level % 3]}"/>`;
      return `<w:lvl w:ilvl="${level}"><w:start w:val="${ordered ? start : 1}"/>${look}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(level + 1) * 360}" w:hanging="300"/></w:pPr></w:lvl>`;
    });
    return `<w:abstractNum w:abstractNumId="${index + 1}"><w:multiLevelType w:val="hybridMultilevel"/>${levels.join('')}</w:abstractNum>`;
  });
  const numbers = writer.lists.map((_, index) => `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${index + 1}"/></w:num>`);

  const header = (value: string) => `${HEAD}<w:hdr ${NS}>${writer.paragraph('Header', value)}</w:hdr>`;
  const footer = (side: string) => `${HEAD}<w:ftr ${NS}>${side ? writer.paragraph('Footer', field('PAGE', '<w:r><w:t>1</w:t></w:r>'), `<w:jc w:val="${side}"/>`) : writer.paragraph('Footer', '')}</w:ftr>`;
  const outside = layout.pageNumbers === 'outside';
  const rightHead = layout.runningHead === 'chapter' ? field('STYLEREF "heading 1"', run('')) : run(compiled.title);

  const parts: { name: string; id: string; type: string; content: string; xml: string }[] = [
    { name: 'styles.xml', id: 'styles', type: 'styles', content: 'wordprocessingml.styles', xml: stylesXml(compiled, layout) },
    { name: 'numbering.xml', id: 'numbering', type: 'numbering', content: 'wordprocessingml.numbering', xml: `${HEAD}<w:numbering ${NS}>${numbering.join('')}${numbers.join('')}</w:numbering>` },
    {
      name: 'settings.xml',
      id: 'settings',
      type: 'settings',
      content: 'wordprocessingml.settings',
      xml: `${HEAD}<w:settings ${NS}><w:mirrorMargins/>${layout.hyphens ? '<w:autoHyphenation/>' : ''}<w:evenAndOddHeaders/><w:${tag}Pr><w:${tag} w:id="-1"/><w:${tag} w:id="0"/></w:${tag}Pr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    },
    { name: `${tag}s.xml`, id: 'notes', type: `${tag}s`, content: `wordprocessingml.${tag}s`, xml: notesXml },
    { name: 'head-odd.xml', id: 'head-odd', type: 'header', content: 'wordprocessingml.header', xml: header(rightHead) },
    { name: 'head-even.xml', id: 'head-even', type: 'header', content: 'wordprocessingml.header', xml: header(run(compiled.author || compiled.title)) },
    { name: 'head-none.xml', id: 'none', type: 'header', content: 'wordprocessingml.header', xml: header('') },
    { name: 'foot-odd.xml', id: 'foot-odd', type: 'footer', content: 'wordprocessingml.footer', xml: footer(outside ? 'right' : 'center') },
    { name: 'foot-even.xml', id: 'foot-even', type: 'footer', content: 'wordprocessingml.footer', xml: footer(outside ? 'left' : 'center') },
    { name: 'foot-none.xml', id: 'no-foot', type: 'footer', content: 'wordprocessingml.footer', xml: footer('') },
  ];
  const media = [...images].filter(([id]) => documentXml.includes(`"img-${id}"`) || notesXml.includes(`"img-${id}"`));
  const fileOf = (id: string, type: string) => `media/${id}.${IMAGE_EXTENSION[type] ?? 'bin'}`;
  const relations = [
    ...parts.map((part) => `<Relationship Id="${part.id}" Type="${REL}/${part.type}" Target="${part.name}"/>`),
    ...media.map(([id, { type }]) => `<Relationship Id="img-${id}" Type="${REL}/image" Target="${fileOf(id, type)}"/>`),
  ];
  const outward = writer.links.map((target, index) => `<Relationship Id="link${index + 1}" Type="${REL}/hyperlink" Target="${escapeXml(target)}" TargetMode="External"/>`);
  const relsXml = (list: string[]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join('')}</Relationships>`;
  const types = [
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    ...Object.entries(IMAGE_EXTENSION).map(([type, extension]) => `<Default Extension="${extension}" ContentType="${type}"/>`),
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    ...parts.map((part) => `<Override PartName="/word/${part.name}" ContentType="application/vnd.openxmlformats-officedocument.${part.content}+xml"/>`),
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
  ];
  const stamp = `${now.toISOString().slice(0, 19)}Z`;
  const core = `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(compiled.title)}</dc:title><dc:creator>${escapeXml(compiled.author)}</dc:creator><dc:description>${escapeXml(compiled.description)}</dc:description><dc:language>${escapeXml(compiled.language)}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`;

  return [
    { path: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${types.join('')}</Types>` },
    {
      path: '_rels/.rels',
      data: relsXml([
        `<Relationship Id="doc" Type="${REL}/officeDocument" Target="word/document.xml"/>`,
        '<Relationship Id="core" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      ]),
    },
    { path: 'word/document.xml', data: documentXml },
    { path: 'word/_rels/document.xml.rels', data: relsXml([...relations, ...outward]) },
    // Links and pictures inside notes are looked up beside the notes, not the document.
    { path: `word/_rels/${tag}s.xml.rels`, data: relsXml([...outward, ...relations.filter((item) => item.includes('Id="img-'))]) },
    ...parts.map((part) => ({ path: `word/${part.name}`, data: part.xml })),
    { path: 'docProps/core.xml', data: core },
    ...media.map(([id, { type, bytes }]) => ({ path: `word/${fileOf(id, type)}`, data: bytes, stored: true })),
  ];
}
