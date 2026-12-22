import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { dayKey, dueLabel } from '../../lib/text';

const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;
const BOOK_MARK = /\[@([^\]\n]+)\]|\^\[([^\]\n]+)\]/g;
const DUE = /@(\d{4}-\d{2}-\d{2})\b/g;

export interface WikiLinkOptions {
  /** Whether a note with this title exists. */
  exists(title: string): boolean;
  /** Opens the note with this title, creating it when missing. */
  open(title: string, beside: boolean): void;
  /** In a book: whether every source a citation names exists. Without it, citations are plain text. */
  cited?(inside: string): boolean;
}

/**
 * Styles [[Title]] references and @due dates in place, and follows links on Ctrl+click.
 * Both stay ordinary text, so the document and its Markdown are unchanged.
 */
export const WikiLinks = Extension.create<WikiLinkOptions>({
  name: 'wikiLinks',

  addOptions() {
    return { exists: () => false, open: () => undefined };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin({
        key: new PluginKey('wikiLinks'),
        props: {
          decorations(state) {
            const decorations: Decoration[] = [];
            const today = dayKey();
            state.doc.descendants((node, position, parent) => {
              if (!node.isText || !node.text || parent?.type.spec.code) return;
              for (const match of node.text.matchAll(WIKILINK)) {
                const title = match[1].split('|')[0].trim();
                const from = position + match.index;
                const to = from + match[0].length;
                decorations.push(
                  Decoration.inline(from, to, {
                    class: options.exists(title) ? 'wikilink' : 'wikilink is-missing',
                    'data-title': title,
                  }),
                  Decoration.inline(from, from + 2, { class: 'bracket' }),
                  Decoration.inline(to - 2, to, { class: 'bracket' }),
                );
              }
              for (const match of options.cited ? node.text.matchAll(BOOK_MARK) : []) {
                const from = position + match.index;
                const known = match[1] === undefined || options.cited!(match[1]);
                decorations.push(Decoration.inline(from, from + match[0].length, { class: match[1] === undefined ? 'footnote' : known ? 'cite' : 'cite is-missing' }));
              }
              for (const match of node.text.matchAll(DUE)) {
                const from = position + match.index;
                decorations.push(
                  Decoration.inline(from, from + match[0].length, {
                    class: match[1] < today ? 'due is-late' : 'due',
                    title: `Due ${dueLabel(match[1], today)}`,
                  }),
                );
              }
            });
            return DecorationSet.create(state.doc, decorations);
          },
          handleClick(_view, _position, event) {
            if (!event.ctrlKey) return false;
            const link = (event.target as HTMLElement).closest<HTMLElement>('.wikilink');
            const title = link?.dataset.title;
            if (!title) return false;
            options.open(title, event.shiftKey);
            return true;
          },
        },
      }),
    ];
  },
});
