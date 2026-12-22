import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import type { JSONContent } from '@tiptap/react';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { beforeSaving } from '../../app/store';
import { fromMarkdown, toMarkdown } from '../../lib/markdown';
import { REACH, takeTyping } from '../../lib/typing';

const PARSE_DELAY_MS = 300;

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--accent-text)' },
  { tag: [tags.monospace, tags.quote], color: 'var(--muted)' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.meta], color: 'var(--muted)' },
]);

interface MarkdownEditorProps {
  doc: JSONContent;
  onChange(doc: JSONContent): void;
}

/**
 * The Markdown view of a note. It edits the same document as the rich editor:
 * the source is parsed back into the canonical document as the writer types.
 */
export function MarkdownEditor({ doc, onChange }: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const initial = useRef(doc);
  const emit = useRef(onChange);
  emit.current = onChange;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dirty = false;
    const commit = () => {
      clearTimeout(timer);
      if (!dirty) return;
      dirty = false;
      emit.current(fromMarkdown(view.state.doc.toString()));
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: toMarkdown(initial.current),
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          markdown(),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          placeholder('Write Markdown'),
          EditorView.contentAttributes.of({ 'aria-label': 'Note body as Markdown', spellcheck: 'true' }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            dirty = true;
            clearTimeout(timer);
            timer = setTimeout(commit, PARSE_DELAY_MS);
          }),
        ],
      }),
    });
    view.focus();
    takeTyping(view.contentDOM, () => {
      const { from, to } = view.state.selection.main;
      return {
        before: view.state.sliceDoc(Math.max(0, from - REACH), from),
        selected: to > from,
        apply: ({ remove, insert }) => {
          const start = from - remove;
          view.dispatch({
            changes: { from: start, to, insert },
            selection: { anchor: start + insert.length },
            userEvent: insert ? 'input.type' : 'delete.backward',
            scrollIntoView: true,
          });
        },
      };
    });
    const release = beforeSaving(commit);
    return () => {
      release();
      // Leaving Markdown mode must not drop the last keystrokes.
      commit();
      view.destroy();
    };
  }, []);

  return <div className="source" ref={host} />;
}
