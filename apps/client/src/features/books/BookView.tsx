import { useEffect, type ReactNode } from 'react';
import { openBook, useBook, type BookData } from '../../app/books';
import { useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { displayBook, type Module } from '../../lib/book/model';
import { hueClass } from '../../lib/colour';
import type { BookTab } from '../../lib/types';
import { Board } from './Board';
import { BookSettings } from './BookSettings';
import { Entities } from './Entities';
import { Outline } from './Outline';
import { Progress } from './Progress';
import { Publish } from './Publish';
import { Sources } from './Sources';
import { Timeline } from './Timeline';
import { Write } from './Write';

const TABS: { value: BookTab; label: string; module?: Module }[] = [
  { value: 'write', label: 'Write' },
  { value: 'board', label: 'Board', module: 'board' },
  { value: 'outline', label: 'Outline' },
  { value: 'people', label: 'People', module: 'people' },
  { value: 'world', label: 'World', module: 'world' },
  { value: 'timeline', label: 'Timeline', module: 'timeline' },
  { value: 'sources', label: 'Sources', module: 'sources' },
  { value: 'progress', label: 'Progress', module: 'progress' },
  { value: 'publish', label: 'Publish' },
];

const screens: Record<BookTab, (data: BookData) => ReactNode> = {
  write: (data) => <Write data={data} />,
  board: (data) => <Board data={data} />,
  outline: (data) => <Outline data={data} />,
  people: (data) => <Entities key="people" data={data} side="people" />,
  world: (data) => <Entities key="world" data={data} side="world" />,
  timeline: (data) => <Timeline data={data} />,
  sources: (data) => <Sources data={data} />,
  progress: (data) => <Progress data={data} />,
  publish: (data) => <Publish data={data} />,
  settings: (data) => <BookSettings data={data} />,
};

/** One open book: its name and tools above, and the tool in use below. */
export function BookView({ id, tab }: { id: string; tab: BookTab }) {
  const data = useBook(id);
  const focused = useStore((state) => state.focused);
  const { go } = useStore.getState();
  const gone = !data || data.book.deletedAt !== null;
  useEffect(() => {
    if (gone) go({ kind: 'books' });
  }, [gone, go]);
  if (gone) return null;

  const { book } = data;
  const tabs = TABS.filter(({ module, value }) => !module || book.modules.includes(module) || value === tab);
  return (
    <div className={`book ${hueClass(book.hue)}`}>
      {!focused && (
        <header className="book-bar">
          <button type="button" className="icon-btn" title="All books" aria-label="All books" onClick={() => go({ kind: 'books' })}>
            <Icon name="left" />
          </button>
          <h1 title={displayBook(book)}>
            <i className="dot" />
            {displayBook(book)}
          </h1>
          <div className="book-tabs scroll">
            <Segmented<BookTab> label="Tools" value={tab} options={tabs} onChange={(next) => openBook(id, next)} />
          </div>
          <button type="button" className="icon-btn" title="Book settings" aria-label="Book settings" aria-pressed={tab === 'settings'} onClick={() => openBook(id, tab === 'settings' ? 'write' : 'settings')}>
            <Icon name="settings" />
          </button>
        </header>
      )}
      <div className="book-body">{screens[tab](data)}</div>
    </div>
  );
}
