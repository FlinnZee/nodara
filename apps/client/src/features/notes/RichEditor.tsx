import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useStore } from '../../app/store';
import { Icon, type IconName } from '../../components/Icon';
import { IMAGE_TYPES, storeImage } from '../../lib/images';
import { schemaExtensions } from '../../lib/markdown';
import { addDays, canLink, dayKey, displayTitle, messageOf, snippet } from '../../lib/text';
import type { Note } from '../../lib/types';
import { Suggest, type Suggestion } from './suggest';
import { VaultImage } from './VaultImage';
import { WikiLinks, type WikiLinkOptions } from './wikilinks';

const PREVIEW_DELAY_MS = 320;
const MAX_NOTES = 7;

interface RichPaneProps extends Pick<WikiLinkOptions, 'open'> {
  doc: JSONContent;
  editable: boolean;
  /** Notes that can be linked, most recent first. */
  notes: Note[];
  /** The note a link with this title leads to. */
  noteFor(title: string): Note | undefined;
  onChange(doc: JSONContent): void;
  /** Rendered above the body, inside the same scrolling column. */
  header: ReactNode;
}

interface Choice {
  label: string;
  words?: string;
  hint?: string;
  run(editor: Editor, range: { from: number; to: number }): void;
}

async function insertImages(editor: Editor, files: File[], at?: number): Promise<void> {
  for (const file of files) {
    try {
      const src = await storeImage(file);
      const content = { type: 'image', attrs: { src, alt: file.name.replace(/\.\w+$/, '') } };
      if (at === undefined) editor.chain().focus().insertContent(content).run();
      else editor.chain().focus().insertContentAt(at, content).run();
    } catch (failure) {
      useStore.getState().showToast({ message: messageOf(failure), failed: true });
    }
  }
}

function pickImages(editor: Editor): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = IMAGE_TYPES.join(',');
  input.onchange = () => void insertImages(editor, [...(input.files ?? [])]);
  input.click();
}

const imageFiles = (list: FileList | undefined | null) => [...(list ?? [])].filter((file) => IMAGE_TYPES.includes(file.type));

function blockChoices(): Choice[] {
  const today = dayKey();
  const due = (label: string, day: string): Choice => ({
    label,
    words: 'date deadline task',
    hint: day,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertContent(`@${day} `).run(),
  });
  return [
    { label: 'Heading', words: 'h1 title', hint: '#', run: (editor, range) => editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run() },
    { label: 'Smaller heading', words: 'h2 subheading', hint: '##', run: (editor, range) => editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run() },
    { label: 'Checklist', words: 'todo task', hint: '[ ]', run: (editor, range) => editor.chain().focus().deleteRange(range).toggleTaskList().run() },
    { label: 'Bulleted list', words: 'ul', hint: '-', run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBulletList().run() },
    { label: 'Numbered list', words: 'ol', hint: '1.', run: (editor, range) => editor.chain().focus().deleteRange(range).toggleOrderedList().run() },
    due('Due today', today),
    due('Due tomorrow', addDays(today, 1)),
    due('Due in a week', addDays(today, 7)),
    {
      label: 'Link to a note',
      words: 'wiki connect',
      hint: '[[',
      run: (editor, range) => editor.chain().focus().deleteRange(range).insertContent('[[').run(),
    },
    {
      label: 'Table',
      words: 'grid rows columns',
      run: (editor, range) => editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      label: 'Image',
      words: 'picture photo',
      run: (editor, range) => {
        editor.chain().focus().deleteRange(range).run();
        pickImages(editor);
      },
    },
    { label: 'Quote', words: 'blockquote', hint: '>', run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBlockquote().run() },
    { label: 'Code', words: 'pre block', hint: '```', run: (editor, range) => editor.chain().focus().deleteRange(range).toggleCodeBlock().run() },
    { label: 'Divider', words: 'rule line hr', hint: '---', run: (editor, range) => editor.chain().focus().deleteRange(range).setHorizontalRule().run() },
  ];
}

function choicesFor(suggestion: Suggestion, notes: Note[]): Choice[] {
  const query = suggestion.query.trim().toLowerCase();
  if (suggestion.kind === 'block') {
    return blockChoices().filter((choice) => `${choice.label} ${choice.words ?? ''}`.toLowerCase().includes(query));
  }
  const link = (title: string): Choice['run'] => (editor, range) =>
    editor.chain().focus().insertContentAt(range, `[[${title}]] `).run();
  const titles = notes.map(displayTitle).filter(canLink);
  const starts = titles.filter((title) => title.toLowerCase().startsWith(query));
  const holds = titles.filter((title) => !title.toLowerCase().startsWith(query) && title.toLowerCase().includes(query));
  const found = [...new Set([...starts, ...holds])].slice(0, MAX_NOTES).map((title): Choice => ({ label: title, run: link(title) }));
  const typed = suggestion.query.trim();
  if (typed && canLink(typed) && !titles.some((title) => title.toLowerCase() === query)) {
    found.push({ label: typed, hint: 'New note', run: link(typed) });
  }
  return found;
}

function SuggestMenu({ suggestion, choices, index, onPick, onHover }: {
  suggestion: Suggestion;
  choices: Choice[];
  index: number;
  onPick(choice: Choice): void;
  onHover(index: number): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  const above = suggestion.bottom + 300 > window.innerHeight;
  return (
    <ul
      ref={list}
      className="suggest scroll"
      role="listbox"
      aria-label={suggestion.kind === 'block' ? 'Insert' : 'Link to'}
      style={{
        left: Math.min(suggestion.left, window.innerWidth - 300),
        ...(above ? { bottom: window.innerHeight - suggestion.top + 6 } : { top: suggestion.bottom + 6 }),
      }}
    >
      {choices.map((choice, position) => (
        <li key={`${choice.label}-${choice.hint ?? ''}`}>
          <button
            type="button"
            role="option"
            aria-selected={position === index}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => onHover(position)}
            onClick={() => onPick(choice)}
          >
            {choice.label}
            {choice.hint && <span>{choice.hint}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Tool {
  label: string;
  face: ReactNode;
  on?: boolean;
  off?: boolean;
  run(): void;
}

function FormatBar({ editor }: { editor: Editor }) {
  const now = useEditorState({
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
      table: current.isActive('table'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  const icon = (name: IconName) => <Icon name={name} />;
  const tools: Tool[] = [
    { label: 'Bold (Ctrl B)', face: <b>B</b>, on: now.bold, run: () => chain().toggleBold().run() },
    { label: 'Italic (Ctrl I)', face: <em>I</em>, on: now.italic, run: () => chain().toggleItalic().run() },
    { label: 'Strikethrough', face: <s>S</s>, on: now.strike, run: () => chain().toggleStrike().run() },
    { label: 'Heading', face: <span className="face-h1">H</span>, on: now.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
    { label: 'Smaller heading', face: <span className="face-h2">H</span>, on: now.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    { label: 'Bulleted list', face: icon('bullets'), on: now.bullet, run: () => chain().toggleBulletList().run() },
    { label: 'Numbered list', face: icon('numbers'), on: now.ordered, run: () => chain().toggleOrderedList().run() },
    { label: 'Checklist', face: icon('tasks'), on: now.task, run: () => chain().toggleTaskList().run() },
    { label: 'Quote', face: icon('quote'), on: now.quote, run: () => chain().toggleBlockquote().run() },
    { label: 'Inline code', face: icon('code'), on: now.code, run: () => chain().toggleCode().run() },
    { label: 'Link to a note', face: icon('link'), run: () => chain().insertContent('[[').run() },
    { label: 'Table', face: icon('table'), on: now.table, run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { label: 'Image', face: icon('image'), run: () => pickImages(editor) },
    { label: 'Undo (Ctrl Z)', face: icon('undo'), off: !now.canUndo, run: () => chain().undo().run() },
    { label: 'Redo (Ctrl Y)', face: icon('redo'), off: !now.canRedo, run: () => chain().redo().run() },
  ];
  const tableTools: [string, () => void][] = [
    ['Add row', () => chain().addRowAfter().run()],
    ['Add column', () => chain().addColumnAfter().run()],
    ['Remove row', () => chain().deleteRow().run()],
    ['Remove column', () => chain().deleteColumn().run()],
    ['Remove table', () => chain().deleteTable().run()],
  ];

  return (
    <div className="format-bar" role="toolbar" aria-label="Formatting">
      {tools.map((tool) => (
        <button
          key={tool.label}
          type="button"
          title={tool.label}
          aria-label={tool.label}
          aria-pressed={tool.on}
          disabled={tool.off}
          onMouseDown={(event) => event.preventDefault()}
          onClick={tool.run}
        >
          {tool.face}
        </button>
      ))}
      {now.table && (
        <span className="table-tools">
          {tableTools.map(([label, run]) => (
            <button key={label} type="button" onMouseDown={(event) => event.preventDefault()} onClick={run}>
              {label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

/**
 * The editor keeps an empty line under a table, image or list to write on. Giving it one from the
 * start means that opening a note and clicking in it does not count as an edit.
 */
function withLastLine(doc: JSONContent): JSONContent {
  const blocks = doc.content ?? [];
  return blocks.at(-1)?.type === 'paragraph' ? doc : { ...doc, content: [...blocks, { type: 'paragraph' }] };
}

/** The rich-text view of a note. Mount with a `key` per note: content is read once. */
export function RichPane({ doc, editable, notes, noteFor, onChange, open, header }: RichPaneProps) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<{ title: string; note?: Note; left: number; top: number } | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const choices = suggestion ? choicesFor(suggestion, notes) : [];

  // The editor is created once; the latest callbacks are reached through this ref.
  const handlers = useRef({ onChange, noteFor, open, onKey: (_key: string) => false as boolean });
  handlers.current = {
    onChange,
    noteFor,
    open,
    onKey: (key) => {
      if (!choices.length) return false;
      if (key === 'ArrowDown') setIndex((index + 1) % choices.length);
      else if (key === 'ArrowUp') setIndex((index - 1 + choices.length) % choices.length);
      else if (key === 'Enter' || key === 'Tab') pick(choices[index] ?? choices[0]);
      else return false;
      return true;
    },
  };

  const editor = useEditor({
    extensions: [
      ...schemaExtensions(VaultImage),
      Placeholder.configure({ placeholder: 'Write, or type / for blocks and [[ to link a note' }),
      WikiLinks.configure({
        exists: (title) => handlers.current.noteFor(title) !== undefined,
        open: (title, beside) => handlers.current.open(title, beside),
      }),
      Suggest.configure({
        onChange: (next) => {
          setSuggestion(next);
          setIndex(0);
        },
        onKey: (key) => handlers.current.onKey(key),
      }),
    ],
    content: withLastLine(doc),
    editable,
    editorProps: {
      attributes: { 'aria-label': 'Note body', spellcheck: 'true' },
      handlePaste: (_view, event) => {
        // Spreadsheet cells arrive as text with a picture of them; the text is what was meant.
        if (event.clipboardData?.getData('text/plain')) return false;
        const files = imageFiles(event.clipboardData?.files);
        if (files.length) void insertImages(editor, files);
        return files.length > 0;
      },
      handleDrop: (view, event) => {
        const files = imageFiles(event.dataTransfer?.files);
        if (!files.length) return false;
        void insertImages(editor, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onUpdate: ({ editor: current }) => handlers.current.onChange(current.getJSON()),
  });

  // The editor reads its options once, and a note can come back from the trash while it is open.
  useEffect(() => editor.setEditable(editable, false), [editor, editable]);

  const pick = (choice: Choice) => {
    if (suggestion) choice.run(editor, { from: suggestion.from, to: suggestion.to });
  };

  const onMouseOver = (event: MouseEvent) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>('.wikilink');
    clearTimeout(previewTimer.current);
    if (!link) {
      setPreview(null);
      return;
    }
    const title = link.dataset.title ?? '';
    previewTimer.current = setTimeout(() => {
      const box = link.getBoundingClientRect();
      setPreview({ title, note: noteFor(title), left: Math.min(box.left, window.innerWidth - 340), top: box.bottom + 8 });
    }, PREVIEW_DELAY_MS);
  };
  useEffect(() => () => clearTimeout(previewTimer.current), []);

  return (
    <>
      {editable && <FormatBar editor={editor} />}
      <div className="sheet-scroll scroll" onScroll={() => setPreview(null)}>
        <div className="sheet-column">
          {header}
          <div
            className="prose"
            onMouseOver={onMouseOver}
            onMouseLeave={() => {
              clearTimeout(previewTimer.current);
              setPreview(null);
            }}
          >
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
      {suggestion && choices.length > 0 && (
        <SuggestMenu suggestion={suggestion} choices={choices} index={index} onPick={pick} onHover={setIndex} />
      )}
      {preview && (
        <div className="link-preview" style={{ left: preview.left, top: preview.top }}>
          <strong>{preview.title}</strong>
          <p>{preview.note ? snippet(preview.note, 220) || 'This note is empty.' : 'No note has this title yet.'}</p>
          <small>{preview.note ? 'Ctrl click to open. Ctrl Shift click to open beside.' : 'Ctrl click to create it.'}</small>
        </div>
      )}
    </>
  );
}
