import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { findCommands } from '../../app/commands';
import { liveNotes, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { useReturnFocus } from '../../lib/focus';
import { searchNotes, type Snippet } from '../../lib/search';
import { searchBooks } from '../books/find';
import { displayTitle, formatWhen, plural, snippet } from '../../lib/text';

const MAX_NOTES = 30;
const MAX_IN_BOOKS = 20;
const MAX_COMMANDS = 6;

interface Entry {
  key: string;
  content: ReactNode;
  run(beside: boolean): void;
}

const Marked = ({ snippet: { before, match, after } }: { snippet: Snippet }) => (
  <>
    {before}
    <mark>{match}</mark>
    {after}
  </>
);

export function SearchPalette() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const books = useStore((state) => state.books);
  const records = useStore((state) => state.entries);
  const { openNote, openBeside, setSearchOpen } = useStore.getState();
  useReturnFocus();
  const close = () => setSearchOpen(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const live = useMemo(() => liveNotes(notes), [notes]);
  const onlyCommands = query.startsWith('>');
  const text = onlyCommands ? query.slice(1).trim() : query.trim();

  const hits = useMemo(() => (onlyCommands ? [] : searchNotes(live, folders, text)), [live, folders, text, onlyCommands]);
  const inBooks = useMemo(() => (onlyCommands ? [] : searchBooks(books, notes, records, text)), [books, notes, records, text, onlyCommands]);
  const found = text && !onlyCommands ? hits.slice(0, MAX_NOTES) : onlyCommands ? [] : live.slice(0, 6).map((note) => ({ note, snippet: null }));
  const actions = useMemo(
    () => (onlyCommands ? findCommands(text) : text ? findCommands(text).slice(0, MAX_COMMANDS) : findCommands('').slice(0, 4)),
    [text, onlyCommands],
  );

  const noteEntries = found.map(
    (hit): Entry => ({
      key: hit.note.id,
      run: (beside) => (beside ? openBeside(hit.note.id) : openNote(hit.note.id)),
      content: (
        <>
          <strong>{displayTitle(hit.note)}</strong>
          <time>{formatWhen(hit.note.updatedAt)}</time>
          <span>
            {hit.snippet ? <Marked snippet={hit.snippet} /> : snippet(hit.note, 120)}
          </span>
        </>
      ),
    }),
  );
  const bookEntries = inBooks.slice(0, MAX_IN_BOOKS).map(
    (hit): Entry => ({
      key: hit.id,
      run: () => {
        close();
        hit.open();
      },
      content: (
        <>
          <strong>{hit.title}</strong>
          <time>{hit.where}</time>
          {hit.snippet && (
            <span>
              <Marked snippet={hit.snippet} />
            </span>
          )}
        </>
      ),
    }),
  );
  const actionEntries = actions.map(
    (command): Entry => ({
      key: `do-${command.id}`,
      run: () => {
        close();
        command.run();
      },
      content: (
        <>
          <strong>{command.label}</strong>
          {command.keys && <kbd>{command.keys}</kbd>}
        </>
      ),
    }),
  );
  const entries = [...noteEntries, ...bookEntries, ...actionEntries];

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex(Math.min(index + 1, entries.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex(Math.max(index - 1, 0));
    } else if (event.key === 'Enter') entries[index]?.run(event.shiftKey);
  };

  const group = (label: string, items: Entry[], offset: number) =>
    items.length > 0 && (
      <section role="group" aria-label={label}>
        <h2>{label}</h2>
        {items.map((entry, position) => (
          <button
            key={entry.key}
            id={`hit-${offset + position}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={offset + position === index}
            onMouseMove={() => setIndex(offset + position)}
            onClick={(event) => entry.run(event.shiftKey)}
          >
            {entry.content}
          </button>
        ))}
      </section>
    );

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="Search or run a command" onKeyDown={onKeyDown}>
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            role="combobox"
            aria-expanded="true"
            aria-controls="hits"
            aria-activedescendant={entries.length ? `hit-${index}` : undefined}
            aria-label="Search or run a command"
            placeholder="Search notes and books, or type > for commands"
            autoFocus
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {text && !onlyCommands && <span className="quiet">{plural(hits.length + inBooks.length, 'result')}</span>}
        </div>
        <div className="palette-list scroll" ref={list} id="hits" role="listbox" aria-label="Results">
          {group(text ? 'Notes' : 'Recent', noteEntries, 0)}
          {group('In your books', bookEntries, noteEntries.length)}
          {group('Commands', actionEntries, noteEntries.length + bookEntries.length)}
          {entries.length === 0 && <p className="quiet">Nothing matches. Try fewer words, or remove a filter.</p>}
        </div>
        <footer>
          Narrow with <code>tag:research</code> <code>folder:drafts</code> <code>is:favorite</code> <code>modified:7d</code>. Shift
          Enter opens beside.
        </footer>
      </div>
    </div>
  );
}
