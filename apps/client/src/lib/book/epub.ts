import { contentsOf, headingOf, type Compiled, type Part, type PartKind } from './compile';
import { escapeXml, headingHtml, notesHtml, toHtml, type HtmlOptions } from './html';
import type { Layout } from './model';
import type { ZipFile } from './zip';

export interface BookImage {
  type: string;
  bytes: Uint8Array;
}
export type BookImages = Map<string, BookImage>;

export const IMAGE_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const EPUB_TYPE: Record<PartKind, string> = {
  title: 'titlepage',
  copyright: 'copyright-page',
  dedication: 'dedication',
  epigraph: 'epigraph',
  contents: 'toc',
  part: 'part',
  chapter: 'chapter',
  page: 'chapter',
  notes: 'endnotes',
  bibliography: 'bibliography',
};

const styles = (layout: Layout): string => `body { margin: 5%; line-height: ${layout.leading}; }
h1 { margin: 2.5em 0 1.5em; text-align: center; font-size: 1.5em; line-height: 1.3; page-break-after: avoid; break-after: avoid; }
h1 .label, h1 .name { display: block; }
h1 .label:not(:last-child) { margin-bottom: 0.6em; font-size: 0.65em; font-weight: normal; }
h2, h3, h4, h5, h6 { margin: 1.6em 0 0.6em; font-size: 1.1em; line-height: 1.3; page-break-after: avoid; break-after: avoid; }
p { margin: 0${layout.paragraphs === 'spaced' ? ' 0 0.8em' : ''}; ${layout.justify ? 'text-align: justify;' : ''} ${layout.paragraphs === 'indented' ? 'text-indent: 1.3em;' : ''} }
h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p, .break + p, blockquote p, li p, td p, th p, .note, .notes p { text-indent: 0; }
.break { margin: 1.2em 0; text-align: center; text-indent: 0; }
.page-break { page-break-before: always; break-before: page; }
blockquote { margin: 1em 1.5em; }
figure { margin: 1.2em 0; text-align: center; }
img { max-width: 100%; }
table { margin: 1em 0; border-collapse: collapse; }
th, td { padding: 0.3em 0.6em; border: 1px solid #888; text-align: left; vertical-align: top; }
pre { white-space: pre-wrap; font-size: 0.9em; }
.note-ref { text-decoration: none; line-height: 0; }
.notes { margin-top: 2em; padding-top: 1em; border-top: 1px solid #888; font-size: 0.9em; }
.reference { padding-left: 1.6em; text-indent: -1.6em; text-align: left; }
.tasks { list-style: none; padding-left: 0; }
.tasks li p { display: inline; }
.title-page { margin-top: 25%; text-align: center; }
.title-page h1 { margin: 0 0 0.4em; font-size: 2em; }
.title-page p, .centred p { text-align: center; text-indent: 0; }
.title-page .author { margin-top: 3em; font-size: 1.2em; }
.centred { margin-top: 25%; font-style: italic; }
.small p { font-size: 0.85em; text-align: left; text-indent: 0; }
nav ol { list-style: none; padding-left: 0; }
nav ol ol { padding-left: 1.4em; }
nav li { margin: 0.5em 0; }
nav a { text-decoration: none; }
.cover { margin: 0; text-align: center; }
.cover img { max-height: 100vh; }
`;

const page = (language: string, title: string, type: string, body: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escapeXml(language)}" xml:lang="${escapeXml(language)}">
<head><meta charset="utf-8"/><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="book.css"/></head>
<body${type ? ` epub:type="${type}"` : ''}>
${body}</body>
</html>
`;

const FRAME: Partial<Record<PartKind, string>> = { dedication: 'centred', epigraph: 'centred', copyright: 'small' };

function sectionBody(part: Part, compiled: Compiled, options: HtmlOptions): string {
  const text = toHtml(part.blocks, part.id, options);
  if (part.kind === 'title') {
    if (part.blocks.length) return `<div class="title-page">${text}</div>\n`;
    const lines = [
      `<h1>${escapeXml(compiled.title)}</h1>`,
      compiled.subtitle && `<p>${escapeXml(compiled.subtitle)}</p>`,
      compiled.author && `<p class="author">${escapeXml(compiled.author)}</p>`,
    ];
    return `<div class="title-page">\n${lines.filter(Boolean).join('\n')}\n</div>\n`;
  }
  const frame = FRAME[part.kind];
  const inner = `${headingHtml(part)}${text}${compiled.notesId ? '' : notesHtml(part.notes, part.id, options)}`;
  return frame ? `<div class="${frame}">\n${inner}</div>\n` : inner;
}

/** The files of an EPUB 3 book, ready to be packed. */
export function epubFiles(compiled: Compiled, layout: Layout, images: BookImages, modified: Date): ZipFile[] {
  const { language, title, sections } = compiled;
  const fileOf = (id: string) => `images/${id}.${IMAGE_EXTENSION[images.get(id)!.type] ?? 'bin'}`;
  const optionsFor = (partId: string): HtmlOptions => ({
    epub: true,
    notesId: compiled.notesId,
    image: (id) => (images.has(id) ? fileOf(id) : null),
    link: (to, id) => (to === partId ? `#${id}` : `${to}.xhtml#${id}`),
  });
  const coverId = compiled.cover?.replace('nodara-image:', '') ?? null;
  const hasCover = coverId !== null && images.has(coverId);

  // Lines indented under a part need the part before them; one that comes first stands on its own.
  const lines = contentsOf(compiled);
  const link = (line: (typeof lines)[number]) => `<a href="${line.id}.xhtml">${escapeXml(headingOf(line))}</a>`;
  let list = '';
  for (let index = 0; index < lines.length; index += 1) {
    const under: string[] = [];
    const line = lines[index];
    while (line.depth === 0 && lines[index + 1]?.depth === 1) under.push(`<li>${link(lines[(index += 1)])}</li>`);
    list += `<li>${link(line)}${under.length ? `\n<ol>\n${under.join('\n')}\n</ol>` : ''}</li>\n`;
  }
  const contents = sections.find((part) => part.kind === 'contents');
  const heading = contents?.title || 'Contents';
  // A book needs something to navigate to, even while it has no chapters.
  const nav = `<nav epub:type="toc" id="toc" role="doc-toc">\n<h1>${escapeXml(heading)}</h1>\n<ol>\n${list || `<li><a href="${sections[0]?.id ?? 'nav'}.xhtml">${escapeXml(title)}</a></li>\n`}</ol>\n</nav>\n`;

  const documents = sections
    .filter((part) => part !== contents)
    .map((part) => ({ part, path: `${part.id}.xhtml`, html: page(language, headingOf({ label: part.label, title: part.title || title }), EPUB_TYPE[part.kind], sectionBody(part, compiled, optionsFor(part.id))) }));

  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="book.css" media-type="text/css"/>',
    ...(hasCover ? ['<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
    ...documents.map(({ part, path }) => `<item id="${part.id}" href="${path}" media-type="application/xhtml+xml"/>`),
    ...[...images].map(([id, { type }]) => `<item id="i-${id}" href="${fileOf(id)}" media-type="${type}"${id === coverId ? ' properties="cover-image"' : ''}/>`),
  ];
  const spine = sections.map((part) => (part === contents ? '<itemref idref="nav"/>' : `<itemref idref="${part.id}"/>`));
  const identifier = `urn:uuid:${compiled.id}`;

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${escapeXml(language)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">${identifier}</dc:identifier>
<dc:title id="title">${escapeXml(title)}</dc:title>
<meta refines="#title" property="title-type">main</meta>
${compiled.subtitle ? `<dc:title id="subtitle">${escapeXml(compiled.subtitle)}</dc:title>\n<meta refines="#subtitle" property="title-type">subtitle</meta>\n` : ''}<dc:language>${escapeXml(language)}</dc:language>
${compiled.author ? `<dc:creator id="author">${escapeXml(compiled.author)}</dc:creator>\n<meta refines="#author" property="role" scheme="marc:relators">aut</meta>\n` : ''}${compiled.description ? `<dc:description>${escapeXml(compiled.description)}</dc:description>\n` : ''}<meta property="dcterms:modified">${modified.toISOString().slice(0, 19)}Z</meta>
<meta property="schema:accessMode">textual</meta>
${images.size ? '<meta property="schema:accessMode">visual</meta>' : '<meta property="schema:accessModeSufficient">textual</meta>'}
<meta property="schema:accessibilityFeature">tableOfContents</meta>
<meta property="schema:accessibilityFeature">readingOrder</meta>
<meta property="schema:accessibilityHazard">none</meta>
${hasCover ? `<meta name="cover" content="i-${coverId}"/>\n` : ''}</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx">
${[hasCover && '<itemref idref="cover"/>', ...spine, !contents && '<itemref idref="nav" linear="no"/>'].filter(Boolean).join('\n')}
</spine>
</package>
`;

  const points = lines.length ? lines : [{ id: sections[0]?.id ?? 'nav', label: '', title, depth: 0 }];
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${identifier}"/></head>
<docTitle><text>${escapeXml(title)}</text></docTitle>
<navMap>
${points.map((line, index) => `<navPoint id="p${index + 1}" playOrder="${index + 1}"><navLabel><text>${escapeXml(headingOf(line))}</text></navLabel><content src="${line.id}.xhtml"/></navPoint>`).join('\n')}
</navMap>
</ncx>
`;

  return [
    // Readers look for this file first, uncompressed, at the very start of the archive.
    { path: 'mimetype', data: 'application/epub+zip', stored: true },
    {
      path: 'META-INF/container.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n',
    },
    { path: 'OEBPS/content.opf', data: opf },
    { path: 'OEBPS/nav.xhtml', data: page(language, heading, '', nav) },
    { path: 'OEBPS/toc.ncx', data: ncx },
    { path: 'OEBPS/book.css', data: styles(layout) },
    ...(hasCover
      ? [{ path: 'OEBPS/cover.xhtml', data: page(language, title, 'cover', `<div class="cover"><img src="${fileOf(coverId)}" alt="${escapeXml(title)}"/></div>\n`) }]
      : []),
    ...documents.map(({ path, html }) => ({ path: `OEBPS/${path}`, data: html })),
    ...[...images].map(([id, { bytes }]) => ({ path: `OEBPS/${fileOf(id)}`, data: bytes, stored: true })),
  ];
}

/** Checks the finished files the way an e-book reader meets them. Empty when all is well. */
export function checkEpub(files: ZipFile[]): string[] {
  const problems: string[] = [];
  const paths = new Set(files.map((file) => file.path));
  if (paths.size !== files.length) problems.push('Two files have the same name.');
  const documents = new Map<string, Document>();
  for (const { path, data } of files) {
    if (typeof data !== 'string' || !/\.(xhtml|opf|ncx|xml)$/.test(path)) continue;
    const document = new DOMParser().parseFromString(data, 'application/xml');
    const error = document.querySelector('parsererror');
    if (error) problems.push(`${path} is not well formed.`);
    else documents.set(path, document);
  }
  for (const [path, document] of documents) {
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    if (new Set(ids).size !== ids.length) problems.push(`${path} uses an id twice.`);
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    for (const element of document.querySelectorAll('[href], [src]')) {
      const target = element.getAttribute('href') ?? element.getAttribute('src') ?? '';
      if (/^(https?|mailto):/i.test(target)) continue;
      const [file, id] = target.split('#');
      const to = file ? folder + file : path;
      if (!paths.has(to)) problems.push(`${path} points to ${target}, which is not in the book.`);
      else if (id && !documents.get(to)?.getElementById(id) && !documents.get(to)?.querySelector(`[id="${id}"]`)) {
        problems.push(`${path} points to ${target}, which is not on that page.`);
      }
    }
  }
  const opf = documents.get('OEBPS/content.opf');
  if (opf) {
    for (const name of ['identifier', 'title', 'language']) {
      if (!opf.getElementsByTagName(`dc:${name}`)[0]?.textContent?.trim()) problems.push(`The book has no ${name}.`);
    }
    const listed = new Set([...opf.querySelectorAll('item')].map((item) => item.id));
    for (const item of opf.querySelectorAll('itemref')) {
      if (!listed.has(item.getAttribute('idref') ?? '')) problems.push('The reading order names a page that is not there.');
    }
  }
  return problems;
}
