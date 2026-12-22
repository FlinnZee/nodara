import type { JSONContent } from '@tiptap/react';
import { toMarkdown } from '../markdown';
import { plainText } from '../text';
import { contentsOf, headingOf, type Compiled, type Part } from './compile';

/** Stand-ins the Markdown writer leaves alone. They are swapped for note marks at the end. */
const OPEN = '\ue000';
const CLOSE = '\ue001';

/** The compiled blocks as nodes the Markdown writer knows, one level of heading further down. */
function known(nodes: JSONContent[], noteName: (number: number) => string): JSONContent[] {
  return nodes.flatMap((node): JSONContent[] => {
    const content = node.content ? { content: known(node.content, noteName) } : {};
    if (node.type === 'noteRef') return [{ type: 'text', text: `${OPEN}${noteName(node.attrs!.number)}${CLOSE}` }];
    if (node.type === 'sceneBreak' || node.type === 'sceneSpace' || node.type === 'pageBreak') return [{ type: 'horizontalRule' }];
    if (node.type === 'heading' || node.type === 'sceneTitle') return [{ type: 'heading', attrs: { level: Math.min(6, Number(node.attrs?.level ?? 2) + 1) }, ...content }];
    if (node.type === 'noteText') return [{ type: 'paragraph', ...content }];
    return [{ ...node, ...content }];
  });
}

const titleLines = (compiled: Compiled) => [compiled.title, compiled.subtitle, compiled.author].filter(Boolean);
const hasNotesList = (part: Part) => part.kind === 'notes';

/** The whole book as one Markdown file, with footnotes as [^1]. `image` gives the file an image is in. */
export function bookMarkdown(compiled: Compiled, image: (id: string) => string | null): string {
  const write = (nodes: JSONContent[], name: (number: number) => string) =>
    toMarkdown({ type: 'doc', content: known(nodes, name) }).replace(new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`, 'g'), '[^$1]');
  const front = ['---', `title: ${JSON.stringify(compiled.title)}`];
  if (compiled.subtitle) front.push(`subtitle: ${JSON.stringify(compiled.subtitle)}`);
  if (compiled.author) front.push(`author: ${JSON.stringify(compiled.author)}`);
  front.push(`lang: ${compiled.language}`, '---');
  const out = [front.join('\n')];
  for (const part of compiled.sections) {
    // The title is in the front matter, and Markdown readers gather the notes themselves.
    if (hasNotesList(part) || (part.kind === 'title' && part.blocks.length === 0)) continue;
    const name = (number: number) => (compiled.notesId ? String(number) : `${part.id}-${number}`);
    const heading = ['title', 'copyright', 'dedication', 'epigraph'].includes(part.kind) ? '' : `${part.kind === 'part' ? '#' : '##'} ${headingOf(part)}`;
    const body = part.kind === 'contents' ? contentsOf(compiled).map((line) => `${'  '.repeat(line.depth)}- ${headingOf(line)}`).join('\n') : '';
    const notes = part.notes.map((note) => `[^${name(note.number)}]: ${write([{ type: 'paragraph', content: note.content }], name)}`);
    out.push(...[heading, write(part.blocks, name), body, notes.join('\n')].filter(Boolean));
  }
  return `${out.join('\n\n')}\n`.replace(/\]\(nodara-image:([\w-]+)/g, (whole, id: string) => {
    const file = image(id);
    return file ? `](${file}` : whole;
  });
}

/** The whole book as plain text. */
export function bookText(compiled: Compiled): string {
  const text = (nodes: JSONContent[]) =>
    nodes
      .map((node) => {
        const [first] = known([node], (number) => `[${number}]`);
        if (first.type === 'horizontalRule') return '* * *';
        const value = plainText({ type: 'doc', content: [first] }).replaceAll(OPEN, '').replaceAll(CLOSE, '');
        return node.type === 'noteText' ? `[${node.attrs!.number}] ${value}` : value;
      })
      .join('\n\n');
  const out = [titleLines(compiled).join('\n')];
  for (const part of compiled.sections) {
    if (part.kind === 'title' && part.blocks.length === 0) continue;
    const heading = ['title', 'copyright', 'dedication', 'epigraph'].includes(part.kind) ? '' : headingOf(part);
    const body = part.kind === 'contents' ? contentsOf(compiled).map((line) => `${'    '.repeat(line.depth)}${headingOf(line)}`).join('\n') : '';
    const notes = compiled.notesId ? '' : part.notes.map((note) => `[${note.number}] ${plainText({ type: 'doc', content: [{ type: 'paragraph', content: note.content }] })}`).join('\n');
    out.push([heading, text(part.blocks), body, notes].filter(Boolean).join('\n\n'));
  }
  return `${out.join('\n\n\n')}\n`;
}
