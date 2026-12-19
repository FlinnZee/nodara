import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Redo2,
  SquareCode,
  Strikethrough,
  TextQuote,
  Undo2,
} from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { schemaExtensions } from '../../lib/markdown';
import { WikiLinks, type WikiLinkOptions } from './wikilinks';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

interface RichPaneProps extends WikiLinkOptions {
  doc: JSONContent;
  editable: boolean;
  onChange(doc: JSONContent): void;
  /** Rendered above the body, inside the same scrolling column. */
  header: ReactNode;
}

interface Tool {
  label: string;
  icon: ReactNode;
  active: boolean;
  disabled?: boolean;
  run(): void;
}

function FormatBar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      h1: current.isActive('heading', { level: 1 }),
      h2: current.isActive('heading', { level: 2 }),
      bullet: current.isActive('bulletList'),
      ordered: current.isActive('orderedList'),
      task: current.isActive('taskList'),
      quote: current.isActive('blockquote'),
      codeBlock: current.isActive('codeBlock'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  const groups: Tool[][] = [
    [
      { label: 'Bold (Ctrl B)', icon: <Bold {...ICON} />, active: active.bold, run: () => chain().toggleBold().run() },
      { label: 'Italic (Ctrl I)', icon: <Italic {...ICON} />, active: active.italic, run: () => chain().toggleItalic().run() },
      { label: 'Strikethrough', icon: <Strikethrough {...ICON} />, active: active.strike, run: () => chain().toggleStrike().run() },
      { label: 'Inline code', icon: <Code {...ICON} />, active: active.code, run: () => chain().toggleCode().run() },
    ],
    [
      { label: 'Heading 1', icon: <Heading1 {...ICON} />, active: active.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
      { label: 'Heading 2', icon: <Heading2 {...ICON} />, active: active.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    ],
    [
      { label: 'Bulleted list', icon: <List {...ICON} />, active: active.bullet, run: () => chain().toggleBulletList().run() },
      { label: 'Numbered list', icon: <ListOrdered {...ICON} />, active: active.ordered, run: () => chain().toggleOrderedList().run() },
      { label: 'Checklist', icon: <ListChecks {...ICON} />, active: active.task, run: () => chain().toggleTaskList().run() },
    ],
    [
      { label: 'Quote', icon: <TextQuote {...ICON} />, active: active.quote, run: () => chain().toggleBlockquote().run() },
      { label: 'Code block', icon: <SquareCode {...ICON} />, active: active.codeBlock, run: () => chain().toggleCodeBlock().run() },
    ],
    [
      { label: 'Undo (Ctrl Z)', icon: <Undo2 {...ICON} />, active: false, disabled: !active.canUndo, run: () => chain().undo().run() },
      { label: 'Redo (Ctrl Y)', icon: <Redo2 {...ICON} />, active: false, disabled: !active.canRedo, run: () => chain().redo().run() },
    ],
  ];

  return (
    <div className="format-bar" role="toolbar" aria-label="Formatting">
      {groups.map((tools, index) => (
        <span key={index} style={{ display: 'contents' }}>
          {index > 0 && <span className="divider" />}
          {tools.map((tool) => (
            <button
              key={tool.label}
              type="button"
              className="icon-btn"
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={tool.active}
              disabled={tool.disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={tool.run}
            >
              {tool.icon}
            </button>
          ))}
        </span>
      ))}
    </div>
  );
}

/** The rich-text view of a note. Mount with a `key` per note: content is read once. */
export function RichPane({ doc, editable, onChange, exists, open, header }: RichPaneProps) {
  // The editor is created once; the latest callbacks are reached through this ref.
  const handlers = useRef({ onChange, exists, open });
  handlers.current = { onChange, exists, open };

  const editor = useEditor({
    extensions: [
      ...schemaExtensions(),
      Placeholder.configure({ placeholder: 'Start writing. Type [[ to link another note.' }),
      WikiLinks.configure({
        exists: (title) => handlers.current.exists(title),
        open: (title) => handlers.current.open(title),
      }),
    ],
    content: doc,
    editable,
    editorProps: { attributes: { 'aria-label': 'Note body', spellcheck: 'true' } },
    onUpdate: ({ editor: current }) => handlers.current.onChange(current.getJSON()),
  });

  return (
    <>
      {editable && <FormatBar editor={editor} />}
      <div className="editor-scroll scroll">
        <div className="editor-column">
          {header}
          <div className="prose">
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
    </>
  );
}
