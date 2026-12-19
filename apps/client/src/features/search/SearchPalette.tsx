import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { liveNotes, useStore } from '../../app/store';
import { searchNotes } from '../../lib/search';
import { displayTitle, formatWhen, plural, snippet } from '../../lib/text';

const MAX_RESULTS = 30;

export function SearchPalette() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const openNote = useStore((state) => state.openNote);
  const close = () => useStore.getState().setSearchOpen(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const live = useMemo(() => liveNotes(notes), [notes]);
  const hits = useMemo(() => searchNotes(live, folders, query), [live, folders, query]);
  const shown = query.trim() ? hits.slice(0, MAX_RESULTS) : live.slice(0, 6).map((note) => ({ note, snippet: null }));

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((current) => Math.min(current + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter' && shown[index]) {
      openNote(shown[index].note.id);
    }
  };

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Search notes" onKeyDown={onKeyDown}>
        <div className="palette-input">
          <Search size={18} strokeWidth={1.5} />
          <input
            aria-label="Search notes"
            placeholder="Search titles, text and tags"
            autoFocus
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.trim() && <span className="kbd num">{plural(hits.length, 'result')}</span>}
        </div>
        {shown.length > 0 ? (
          <ul className="palette-results scroll" ref={listRef} role="listbox" aria-label={query.trim() ? 'Results' : 'Recent notes'}>
            {shown.map((hit, position) => (
              <li key={hit.note.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={position === index}
                  onMouseMove={() => setIndex(position)}
                  onClick={() => openNote(hit.note.id)}
                >
                  <span className="title">{displayTitle(hit.note)}</span>
                  <span className="when num">{formatWhen(hit.note.updatedAt)}</span>
                  <span className="snippet">
                    {hit.snippet ? (
                      <>
                        {hit.snippet.before}
                        <mark>{hit.snippet.match}</mark>
                        {hit.snippet.after}
                      </>
                    ) : (
                      snippet(hit.note, 120) || 'No more text'
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="palette-empty">
            {query.trim() ? 'No notes match. Try fewer words or remove a filter.' : 'No notes to search yet.'}
          </p>
        )}
        <div className="palette-foot">
          <span>
            Filters: <code>tag:research</code> <code>folder:drafts</code> <code>is:favorite</code> <code>modified:7d</code>
          </span>
        </div>
      </div>
    </div>
  );
}
