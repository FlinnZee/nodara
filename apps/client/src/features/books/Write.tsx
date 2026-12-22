import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { addItem, openBook, type BookData } from '../../app/books';
import { liveNotes, report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { AUTOMATIC, isItem, type BookItem, type PageRole } from '../../lib/book/model';
import { manuscriptWords, netWords, wordsIn } from '../../lib/book/progress';
import { allLines, holders, linesOf } from '../../lib/book/tree';
import { toTextOnEnter } from '../../lib/focus';
import { indexTitles } from '../../lib/graph';
import { formatCount, plural } from '../../lib/text';
import type { EditorWidth } from '../../lib/types';
import { History } from '../notes/History';
import { RichPane } from '../notes/RichEditor';
import { Binder } from './Binder';
import { Inspector } from './Inspector';
import { namesOf } from './labels';

const MEASURE: Record<EditorWidth, string> = { narrow: '600px', medium: '700px', wide: '880px' };
const MarkdownEditor = lazy(() => import('../notes/MarkdownEditor').then((module) => ({ default: module.MarkdownEditor })));

const FILLED_IN: Partial<Record<PageRole, string>> = {
  title: 'Left empty, this page shows the title, subtitle and author.',
  copyright: 'Left empty, this page shows the year and the author.',
  contents: 'The chapters and their pages are listed here by themselves.',
  bibliography: 'The sources you cite are listed here by themselves.',
};

/** Where to begin: the chapter worked on last, or the first one. */
function opening({ book, items }: BookData): string | null {
  const lines = linesOf('manuscript', book.tree.manuscript).flatMap(({ id }) => items[id] ?? []);
  const written = lines.filter((item) => item.text.trim()).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return (written ?? lines.find((item) => item.book.kind !== 'part') ?? lines[0] ?? Object.values(items)[0])?.id ?? null;
}

export function Write({ data }: { data: BookData }) {
  const selectedId = useStore((state) => state.selectedId);
  const focused = useStore((state) => state.focused);
  const binder = useStore((state) => state.prefs.binder);
  const details = useStore((state) => state.prefs.itemDetails);
  const { select } = useStore.getState();
  const item = selectedId ? data.items[selectedId] : undefined;
  /** Bumped when the text changes from outside the editor, which reads it only once. */
  const [edition, setEdition] = useState(0);

  useEffect(() => {
    if (!item) select(opening(data));
  }, [item, data, select]);

  return (
    <div className={`write${binder && !focused ? ' has-binder' : ''}${details && !focused && item ? ' has-details' : ''}`}>
      {binder && !focused && <Binder data={data} selectedId={selectedId} onSelect={select} />}
      {item ? (
        <Sheet key={`${item.id} ${edition}`} data={data} item={item} onReplaced={() => setEdition(edition + 1)} />
      ) : (
        <div className="no-sheet">
          <p>This book has no pages yet.</p>
          <button type="button" className="btn btn-primary" onClick={() => report(addItem(data.book.id, 'chapter', { section: 'manuscript', parentId: null, index: 0 }).then(select))}>
            Add the first chapter
          </button>
        </div>
      )}
      {item && details && !focused && <Inspector key={item.id} data={data} item={item} onReplaced={() => setEdition(edition + 1)} />}
    </div>
  );
}

function Sheet({ data, item, onReplaced }: { data: BookData; item: BookItem; onReplaced(): void }) {
  const notes = useStore((state) => state.notes);
  const today = useStore((state) => state.today);
  const focused = useStore((state) => state.focused);
  const { binder, itemDetails, editorWidth } = useStore((state) => state.prefs);
  const { updateNote, setPref, setFocused, select, openNote, openBeside } = useStore.getState();
  const [mode, setMode] = useState<'rich' | 'markdown'>('rich');
  const [history, setHistory] = useState(false);
  const { book, items } = data;
  const { names } = useMemo(() => namesOf(data), [data]);

  // A chapter can link anything in its own book, and any note outside it.
  const linkable = useMemo(
    () => [...Object.values(items).sort((a, b) => b.updatedAt - a.updatedAt), ...liveNotes(notes)].filter((note) => note.id !== item.id),
    [items, notes, item.id],
  );
  const titles = useMemo(() => indexTitles(linkable), [linkable]);
  const noteFor = (title: string) => {
    const id = titles.get(title.toLowerCase());
    return id === undefined ? undefined : useStore.getState().notes[id];
  };
  const open = async (title: string, toSide: boolean) => {
    const found = noteFor(title);
    if (!found) {
      // What a chapter names and nothing explains yet becomes research for this book.
      select(await addItem(book.id, 'note', { section: 'research', parentId: null, index: book.tree.research.length }, { title }));
    } else if (toSide && !isItem(found)) openBeside(found.id);
    else openNote(found.id);
  };

  const sources = useMemo(() => data.sources.map((source) => ({ key: source.key, label: source.title.trim() || source.key })), [data.sources]);
  const above = holders(book.tree, item.id);
  const order = allLines(book.tree).filter((line) => items[line.id]);
  const at = order.findIndex((line) => line.id === item.id);
  const words = wordsIn(item);
  const total = useMemo(() => manuscriptWords(book.tree, items), [book.tree, items]);
  const added = netWords(book.totals, today);
  const { role } = item.book;
  const placeholder = role && AUTOMATIC.includes(role) ? FILLED_IN[role] : 'Write, or type / for blocks, [[ to link and [@ to cite';

  const header = (
    <input
      className="note-title book-title"
      aria-label="Title"
      placeholder={names[item.id]}
      value={item.title}
      onChange={(event) => updateNote(item.id, { title: event.target.value })}
      onKeyDown={toTextOnEnter}
    />
  );
  const change = (doc: BookItem['doc']) => updateNote(item.id, { doc });
  const turn = (step: 1 | -1) => {
    const next = order[at + step];
    return (
      <button type="button" className="icon-btn" disabled={!next} title={next ? names[next.id] : undefined} aria-label={step < 0 ? 'Previous' : 'Next'} onClick={() => select(next.id)}>
        <Icon name={step < 0 ? 'left' : 'right'} size={16} />
      </button>
    );
  };

  return (
    <article
      className="sheet"
      aria-label={names[item.id]}
      style={{ ['--measure' as string]: MEASURE[editorWidth] }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !history) return;
        event.preventDefault();
        setHistory(false);
      }}
    >
      <div className="sheet-bar">
        {!focused && (
          <button type="button" className="icon-btn" title="Binder" aria-label="Binder" aria-pressed={binder} onClick={() => setPref('binder', !binder)}>
            <Icon name="details" />
          </button>
        )}
        {turn(-1)}
        {turn(1)}
        <nav className="crumbs" aria-label="Where this is">
          {above.map((id) => (
            <button key={id} type="button" onClick={() => select(id)}>
              {names[id]}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        {history ? (
          <button type="button" className="btn" onClick={() => setHistory(false)}>
            Back to the text
          </button>
        ) : (
          <Segmented<'rich' | 'markdown'>
            label="Editing mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'rich', label: 'Text' },
              { value: 'markdown', label: 'Markdown' },
            ]}
          />
        )}
        <button type="button" className="icon-btn" title="Earlier versions" aria-label="Earlier versions" aria-pressed={history} onClick={() => setHistory(!history)}>
          <Icon name="history" />
        </button>
        <button type="button" className="icon-btn" title="Focus (Ctrl .)" aria-label="Focus" aria-pressed={focused} onClick={() => setFocused(!focused)}>
          <Icon name="focus" />
        </button>
        {!focused && (
          <button type="button" className="icon-btn is-mirrored" title="Status, summary and drafts" aria-label="Status, summary and drafts" aria-pressed={itemDetails} onClick={() => setPref('itemDetails', !itemDetails)}>
            <Icon name="details" />
          </button>
        )}
      </div>
      <div className="sheet-main">
        {history ? (
          <History
            note={item}
            onRestored={() => {
              setHistory(false);
              onReplaced();
            }}
          />
        ) : mode === 'rich' ? (
          <RichPane
            doc={item.doc}
            editable
            notes={linkable}
            sources={sources}
            placeholder={placeholder}
            header={header}
            onChange={change}
            noteFor={noteFor}
            open={(title, toSide) => report(open(title, toSide))}
          />
        ) : (
          <div className="sheet-scroll scroll">
            <div className="sheet-column">
              {header}
              <Suspense>
                <MarkdownEditor doc={item.doc} onChange={change} />
              </Suspense>
            </div>
          </div>
        )}
        {!history && (
          <footer className="sheet-foot book-foot">
            <button type="button" onClick={() => openBook(book.id, 'progress')} disabled={!book.modules.includes('progress')}>
              {added > 0 && `${formatCount(added)} added today. `}
              {plural(total, 'word')} in the book
              {book.targetWords ? ` of ${formatCount(book.targetWords)}` : ''}
            </button>
            <span>{plural(words, 'word')} here</span>
          </footer>
        )}
      </div>
    </article>
  );
}
