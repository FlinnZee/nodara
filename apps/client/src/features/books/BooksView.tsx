import { useMemo, useState } from 'react';
import { attempt, createBook, lastChange, openBook, purgeBook, restoreBook, trashBook } from '../../app/books';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { backend } from '../../lib/backend';
import { displayBook, isItem, KINDS, TEMPLATES, type Book, type BookKind, type TemplateId } from '../../lib/book/model';
import { manuscriptWords } from '../../lib/book/progress';
import { HUES } from '../../lib/colour';
import { displayTitle, formatCount, formatWhen, plural } from '../../lib/text';
import { BookFields, CoverFields, type About } from './BookFields';
import { Cover } from './Cover';
import { ChooseField } from './fields';

/** Every book in the vault, and where a new one begins. */
export function BooksView({ adding = false }: { adding?: boolean }) {
  const books = useStore((state) => state.books);
  const { go } = useStore.getState();
  const notes = useStore((state) => state.notes);
  const all = useMemo(
    () =>
      Object.values(books)
        .map((book) => ({ book, changed: lastChange(book, notes) }))
        .sort((a, b) => b.changed - a.changed),
    [books, notes],
  );
  const live = all.filter(({ book }) => book.deletedAt === null);
  const deleted = all.filter(({ book }) => book.deletedAt !== null);

  const purge = async (book: Book) => {
    const sure = await backend().confirm(`Delete “${displayBook(book)}” forever, with its chapters, people, sources and drafts? This cannot be undone.`, 'Delete forever');
    if (sure) await purgeBook(book.id);
  };

  if (adding) return <NewBook onDone={() => go({ kind: 'books' })} />;
  return (
    <div className="page scroll">
      <div className="book-page">
        <header className="page-head">
          <h1>Books</h1>
          {live.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => go({ kind: 'books', adding: true })}>
              <Icon name="plus" size={16} />
              New book
            </button>
          )}
        </header>
        {live.length === 0 && (
          <div className="shelf-empty">
            <p className="lead">Plan, write and publish a whole book here: a novel, a thesis, a memoir, poems. Everything in it stays in your encrypted vault.</p>
            <button type="button" className="btn btn-primary is-large" onClick={() => go({ kind: 'books', adding: true })}>
              Start a book
            </button>
          </div>
        )}
        <div className="shelf">
          {live.map(({ book, changed }) => (
            <ShelfBook key={book.id} book={book} changed={changed} />
          ))}
        </div>
        {deleted.length > 0 && (
          <section className="shelf-deleted">
            <h2>Deleted</h2>
            <ul>
              {deleted.map(({ book }) => (
                <li key={book.id}>
                  <span>{displayBook(book)}</span>
                  <span className="quiet">{formatWhen(book.deletedAt!)}</span>
                  <button type="button" className="btn" onClick={() => report(restoreBook(book.id))}>
                    Restore
                  </button>
                  <button type="button" className="btn is-danger" onClick={() => report(purge(book))}>
                    Delete forever
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/** A book on the shelf: its cover, how far it is, and the chapter to go on with. */
export function ShelfBook({ book, changed }: { book: Book; changed: number }) {
  const notes = useStore((state) => state.notes);
  const { words, last } = useMemo(() => {
    const items = Object.values(notes)
      .filter(isItem)
      .filter((item) => item.book.bookId === book.id && item.deletedAt === null);
    return {
      words: manuscriptWords(book.tree, notes),
      last: items.filter((item) => item.text.trim() && ['chapter', 'scene'].includes(item.book.kind)).sort((a, b) => b.updatedAt - a.updatedAt)[0],
    };
  }, [notes, book]);
  return (
    <article className="shelf-book">
      <button type="button" className="shelf-cover" aria-label={`Open ${displayBook(book)}`} onClick={() => openBook(book.id)}>
        <Cover book={book} />
      </button>
      <div>
        <h2>
          <button type="button" onClick={() => openBook(book.id)}>
            {displayBook(book)}
          </button>
        </h2>
        <p className="quiet">
          {KINDS[book.kind].label}, edited {formatWhen(changed).replace(/^(Just|Yesterday)/, (word) => word.toLowerCase())}
        </p>
        <p className="shelf-words">
          {book.targetWords !== null && <i className="meter" style={{ ['--part' as string]: Math.min(1, words / book.targetWords) }} />}
          {book.targetWords === null ? plural(words, 'word') : `${formatCount(words)} of ${formatCount(book.targetWords)} words`}
        </p>
        <div className="shelf-actions">
          <button type="button" className="btn" onClick={() => openBook(book.id, 'write', last?.id)}>
            {last ? `Go on with ${displayTitle(last)}` : 'Start writing'}
          </button>
          <Pop label={`Options for ${displayBook(book)}`} trigger={<Icon name="more" />}>
            {(close) => {
              const act = (action: () => void) => () => {
                close();
                action();
              };
              return (
                <div className="menu">
                  <button type="button" onClick={act(() => openBook(book.id, 'publish'))}>
                    Publish
                  </button>
                  <button type="button" onClick={act(() => openBook(book.id, 'settings'))}>
                    Book settings
                  </button>
                  <button type="button" className="is-danger" onClick={act(() => report(trashBook(book.id)))}>
                    Delete
                  </button>
                </div>
              );
            }}
          </Pop>
        </div>
      </div>
    </article>
  );
}

function NewBook({ onDone }: { onDone(): void }) {
  const count = useStore((state) => Object.keys(state.books).length);
  const lastAuthor = useStore((state) => Object.values(state.books).sort((a, b) => b.createdAt - a.createdAt)[0]?.author ?? '');
  const [kind, setKind] = useState<BookKind>('novel');
  const [template, setTemplate] = useState<TemplateId>(KINDS.novel.template);
  const [about, setAbout] = useState<About>({
    title: '',
    subtitle: '',
    author: lastAuthor,
    description: '',
    language: 'en',
    publishing: 'undecided',
    cover: null,
    hue: HUES[count % HUES.length],
    targetWords: null,
    dueDay: null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (patch: Partial<About>) => setAbout((now) => ({ ...now, ...patch }));

  const create = async () => {
    setBusy(true);
    const failure = await attempt(createBook({ ...about, title: about.title.trim(), kind }, template).then((book) => openBook(book.id)));
    // The screen is gone once the book is open.
    if (!failure) return;
    setError(failure);
    setBusy(false);
  };

  return (
    <div className="page scroll">
      <form
        className="book-page new-book"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <header className="page-head">
          <h1>New book</h1>
        </header>
        <div className="new-book-columns">
          <div>
            <div className="kinds" role="radiogroup" aria-label="Kind of book">
              {(Object.keys(KINDS) as BookKind[]).map((value) => (
                <label key={value} className="kind">
                  <input
                    type="radio"
                    name="kind"
                    checked={kind === value}
                    onChange={() => {
                      setKind(value);
                      setTemplate(KINDS[value].template);
                    }}
                  />
                  <strong>{KINDS[value].label}</strong>
                  <span>{KINDS[value].about}</span>
                </label>
              ))}
            </div>
            <div className="fields">
              <ChooseField<TemplateId> label="Start with" value={template} options={(Object.keys(TEMPLATES) as TemplateId[]).map((value) => ({ value, label: TEMPLATES[value].label }))} onChange={setTemplate} />
            </div>
            <BookFields value={about} onChange={change} autoFocus />
          </div>
          <aside className="new-book-cover">
            <Cover book={about} />
            <CoverFields value={about} onChange={change} />
          </aside>
        </div>
        {error && <p className="error">{error}</p>}
        <footer className="button-row">
          <button type="submit" className="btn btn-primary is-large" disabled={busy}>
            {busy ? 'Setting it up' : 'Create the book'}
          </button>
          <button type="button" className="btn is-large" disabled={busy} onClick={onDone}>
            Cancel
          </button>
        </footer>
      </form>
    </div>
  );
}
