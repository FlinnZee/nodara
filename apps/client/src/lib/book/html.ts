import type { JSONContent } from '@tiptap/react';
import { imageId } from '../images';
import type { FootNote, Part } from './compile';

export const escapeXml = (value: string): string =>
  value
    // Control characters are not allowed in XML at all.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export interface HtmlOptions {
  /** Where an image is found, or null when it is missing. */
  image(id: string): string | null;
  /** Namespaced attributes for e-book readers. */
  epub: boolean;
  /** The section that gathers every note, when they do not stand at the end of each chapter. */
  notesId: string | null;
  /** An address inside the book: the section it is in, and its id there. */
  link(partId: string, id: string): string;
}

const MARK_TAGS: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };
const safeLink = (href: string): string | null => (/^(https?:|mailto:)/i.test(href) ? href : null);

/** Writes blocks as XHTML, which e-books need and print reads just as well. */
export function toHtml(nodes: JSONContent[], partId: string, options: HtmlOptions): string {
  const inside = (node: JSONContent) => toHtml(node.content ?? [], partId, options);
  return nodes
    .map((node): string => {
      switch (node.type) {
        case 'text': {
          let html = escapeXml(node.text ?? '');
          for (const mark of node.marks ?? []) {
            const tag = MARK_TAGS[mark.type];
            const href = mark.type === 'link' ? safeLink(String(mark.attrs?.href ?? '')) : null;
            if (tag) html = `<${tag}>${html}</${tag}>`;
            else if (href) html = `<a href="${escapeXml(href)}">${html}</a>`;
          }
          return html;
        }
        case 'hardBreak':
          return '<br/>';
        case 'noteRef': {
          const n = node.attrs!.number;
          return `<a class="note-ref" ${options.epub ? 'epub:type="noteref" role="doc-noteref" ' : ''}id="${partId}-r${n}" href="${options.link(options.notesId ?? partId, `${partId}-n${n}`)}"><sup>${n}</sup></a>`;
        }
        case 'paragraph': {
          const reference = node.attrs?.reference === true;
          const html = inside(node);
          return html ? `<p${reference ? ' class="reference"' : ''}>${html}</p>\n` : '<p class="gap">&#160;</p>\n';
        }
        case 'heading':
        case 'sceneTitle': {
          const level = Math.min(6, Math.max(2, Number(node.attrs?.level ?? 2)));
          return `<h${level}>${inside(node)}</h${level}>\n`;
        }
        case 'sceneBreak':
          return '<p class="break">* * *</p>\n';
        case 'sceneSpace':
          return '<p class="break">&#160;</p>\n';
        case 'pageBreak':
          return '<div class="page-break"></div>\n';
        case 'noteText':
          return noteHtml(node.attrs!.number, node.content ?? [], node.attrs!.from, options);
        case 'bulletList':
          return `<ul>${inside(node)}</ul>\n`;
        case 'orderedList': {
          const start = Number(node.attrs?.start ?? 1);
          return `<ol${start === 1 ? '' : ` start="${start}"`}>${inside(node)}</ol>\n`;
        }
        case 'taskList':
          return `<ul class="tasks">${inside(node)}</ul>\n`;
        case 'taskItem':
          return `<li><span class="box">${node.attrs?.checked ? '☑' : '☐'}</span> ${inside(node)}</li>`;
        case 'listItem':
          return `<li>${inside(node)}</li>`;
        case 'blockquote':
          return `<blockquote>${inside(node)}</blockquote>\n`;
        case 'codeBlock':
          return `<pre><code>${inside(node)}</code></pre>\n`;
        case 'table':
          return `<table><tbody>${inside(node)}</tbody></table>\n`;
        case 'tableRow':
          return `<tr>${inside(node)}</tr>`;
        case 'tableHeader':
        case 'tableCell': {
          const tag = node.type === 'tableHeader' ? 'th' : 'td';
          const spans = (['colspan', 'rowspan'] as const)
            .filter((name) => Number(node.attrs?.[name] ?? 1) > 1)
            .map((name) => ` ${name}="${Number(node.attrs![name])}"`)
            .join('');
          return `<${tag}${spans}>${inside(node)}</${tag}>`;
        }
        case 'image': {
          const id = imageId(String(node.attrs?.src ?? ''));
          const src = id ? options.image(id) : null;
          if (!src) return '';
          return `<figure><img src="${escapeXml(src)}" alt="${escapeXml(String(node.attrs?.alt ?? ''))}"/></figure>\n`;
        }
        default:
          return inside(node);
      }
    })
    .join('');
}

/** One note, with a way back to where it is called from. */
function noteHtml(number: number, content: JSONContent[], from: string, options: HtmlOptions): string {
  const back = `<a href="${options.link(from, `${from}-r${number}`)}">${number}.</a>`;
  const body = `<p>${back} ${toHtml(content, from, options)}</p>`;
  const id = `${from}-n${number}`;
  return options.epub
    ? `<aside class="note" epub:type="footnote" role="doc-footnote" id="${id}">${body}</aside>\n`
    : `<div class="note" id="${id}">${body}</div>\n`;
}

export function notesHtml(notes: FootNote[], partId: string, options: HtmlOptions): string {
  if (!notes.length) return '';
  return `<div class="notes">\n${notes.map(({ number, content }) => noteHtml(number, content, partId, options)).join('')}</div>\n`;
}

/** The heading over a part, chapter or page, or nothing for the pages that carry none. */
export function headingHtml(part: Part): string {
  if (['title', 'copyright', 'dedication', 'epigraph'].includes(part.kind) || (!part.label && !part.title)) return '';
  const label = part.label && `<span class="label">${escapeXml(part.label)}</span>`;
  const title = part.title && `<span class="name">${escapeXml(part.title)}</span>`;
  return `<h1>${[label, title].filter(Boolean).join(' ')}</h1>\n`;
}
