import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;

export interface WikiLinkOptions {
  /** Whether a note with this title exists. */
  exists(title: string): boolean;
  /** Opens the note with this title, creating it when missing. */
  open(title: string): void;
}

/**
 * Styles [[Title]] references in place and follows them on Ctrl+click.
 * The brackets stay ordinary text, so the document and its Markdown are unchanged.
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
            state.doc.descendants((node, position, parent) => {
              if (!node.isText || !node.text || parent?.type.spec.code) return;
              for (const match of node.text.matchAll(WIKILINK)) {
                const title = match[1].split('|')[0].trim();
                const from = position + match.index;
                decorations.push(
                  Decoration.inline(from, from + match[0].length, {
                    class: options.exists(title) ? 'wikilink' : 'wikilink is-missing',
                    'data-title': title,
                    title: options.exists(title) ? 'Ctrl+click to open' : 'Ctrl+click to create this note',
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
            options.open(title);
            return true;
          },
        },
      }),
    ];
  },
});
