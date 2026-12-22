import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';

export interface Suggestion {
  /** "/" offers blocks to insert, "[[" offers notes to link, "[@" offers sources to cite. */
  kind: 'block' | 'link' | 'cite';
  query: string;
  from: number;
  to: number;
  /** Caret position on screen. */
  left: number;
  top: number;
  bottom: number;
}

export interface SuggestOptions {
  onChange(suggestion: Suggestion | null): void;
  /** Gets keys while a suggestion is open. Returning true keeps them from the editor. */
  onKey(key: string): boolean;
}

function findTrigger(state: EditorState): Pick<Suggestion, 'kind' | 'query' | 'from' | 'to'> | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const to = $from.pos;
  const link = /\[\[([^[\]\n]{0,80})$/.exec(before);
  if (link) return { kind: 'link', query: link[1], from: to - link[0].length, to };
  // A citation may name several sources, so only the last key is replaced.
  const cite = /\[@(?:[^\]\n]*;\s*@?)?([^\]\n;,]{0,60})$/.exec(before);
  if (cite) return { kind: 'cite', query: cite[1], from: to - cite[1].length, to };
  const block = /(?:^|\s)(\/([\p{L}\p{M}\d ]{0,20}))$/u.exec(before);
  if (block) return { kind: 'block', query: block[2], from: to - block[1].length, to };
  return null;
}

/** Watches for "/", "[[" and "[@" and reports them, so React can show a menu at the caret. */
export const Suggest = Extension.create<SuggestOptions>({
  name: 'suggest',

  addOptions() {
    return { onChange: () => undefined, onKey: () => false };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    let open = false;
    /** Where the writer pressed Escape. That trigger stays quiet until the caret leaves it. */
    let dismissed = -1;
    const close = () => {
      if (open) options.onChange(null);
      open = false;
    };
    return [
      new Plugin({
        key: new PluginKey('suggest'),
        view: () => ({
          update(view, previous) {
            if (view.state.doc.eq(previous.doc) && view.state.selection.eq(previous.selection)) return;
            const found = view.editable && view.hasFocus() ? findTrigger(view.state) : null;
            if (!found) dismissed = -1;
            if (!found || found.from === dismissed) {
              close();
              return;
            }
            const caret = view.coordsAtPos(found.from);
            open = true;
            options.onChange({ ...found, left: caret.left, top: caret.top, bottom: caret.bottom });
          },
          destroy: close,
        }),
        props: {
          handleKeyDown(view, event) {
            if (!open) return false;
            if (event.key === 'Escape') {
              dismissed = findTrigger(view.state)?.from ?? -1;
              close();
              event.preventDefault();
              return true;
            }
            return options.onKey(event.key);
          },
          handleDOMEvents: {
            blur: () => {
              close();
              return false;
            },
          },
        },
      }),
    ];
  },
});
