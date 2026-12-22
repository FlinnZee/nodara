import { useMemo, useState } from 'react';
import { addItem, moveItem, openBook, placeFor, updateItem, type BookData } from '../../app/books';
import { report } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { KINDS, STATUSES, type BookItem, type DraftStatus } from '../../lib/book/model';
import { wordsBelow } from '../../lib/book/progress';
import { holders, lineOf, linesOf, within, type Line } from '../../lib/book/tree';
import { hueClass } from '../../lib/colour';
import { plural } from '../../lib/text';
import { Choose, type Option } from './fields';
import { namesOf, STATUS } from './labels';

/** The manuscript as index cards on a board. Moving a card moves the chapter. */
export function Board({ data }: { data: BookData }) {
  const { book, items } = data;
  const words = KINDS[book.kind].words;
  const [level, setLevel] = useState<'chapter' | 'scene'>('chapter');
  const [part, setPart] = useState('all');
  const [status, setStatus] = useState<DraftStatus | 'all'>('all');
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const { names, numbers } = useMemo(() => namesOf(data), [data]);

  const lines = linesOf('manuscript', book.tree.manuscript).filter(({ id }) => items[id]);
  const parts = lines.filter(({ id }) => items[id].book.kind === 'part');
  const cards = lines.filter(({ id }) => items[id].book.kind === level);
  /** What a card is pinned under: its part, or its chapter when scenes are shown. */
  const groupOf = (line: Line) => (level === 'scene' ? line.parentId : holders(book.tree, line.id).find((id) => items[id]?.book.kind === 'part')) ?? null;
  const shown = cards.filter(
    ({ id }) => (part === 'all' || holders(book.tree, id).includes(part)) && (status === 'all' || items[id].book.status === status),
  );
  const groups = [...new Set(shown.map(groupOf))].map((id) => ({ id, cards: shown.filter((line) => groupOf(line) === id) }));

  const drop = () => {
    const line = over && lineOf(book.tree, over.id);
    if (dragged && line && dragged !== line.id) {
      moveItem(book.id, dragged, { section: line.section, parentId: line.parentId, index: line.index + (over.after ? 1 : 0) });
    }
    setDragged(null);
    setOver(null);
  };
  const add = async (near: string | null) => openBook(book.id, 'write', await addItem(book.id, level, placeFor(book, items, level, near)));

  const card = (line: Line, item: BookItem) => {
    const people = data.entities.filter((entity) => item.book.links.includes(entity.id));
    const mark = over?.id === line.id && dragged !== line.id ? (over.after ? ' is-after' : ' is-before') : '';
    return (
      <article
        key={line.id}
        className={`card ${hueClass(STATUS[item.book.status].hue)}${dragged === line.id ? ' is-dragged' : ''}${mark}`}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', names[line.id]);
          setDragged(line.id);
        }}
        onDragEnd={() => {
          setDragged(null);
          setOver(null);
        }}
        onDragOver={(event) => {
          if (!dragged) return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          const after = event.clientX > box.left + box.width / 2;
          if (over?.id !== line.id || over.after !== after) setOver({ id: line.id, after });
        }}
        onDrop={(event) => {
          event.preventDefault();
          drop();
        }}
      >
        <button type="button" className="card-title" onClick={() => openBook(book.id, 'write', line.id)}>
          {numbers[line.id] && item.title.trim() ? <b>{numbers[line.id]}</b> : null}
          {names[line.id]}
        </button>
        <textarea
          aria-label={`Summary of ${names[line.id]}`}
          placeholder="What happens here?"
          value={item.book.summary}
          // A card is dragged by its edges and title; its text can be selected.
          draggable
          onDragStart={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onChange={(event) => updateItem(line.id, { summary: event.target.value })}
        />
        {people.length > 0 && (
          <div className="tag-line">
            {people.slice(0, 4).map((entity) => (
              <span key={entity.id} className={`tag ${hueClass(entity.hue)}`}>
                {entity.name || 'No name'}
              </span>
            ))}
          </div>
        )}
        <footer>
          <Choose label="Status" value={item.book.status} options={STATUSES.map((value) => ({ value, ...STATUS[value] }))} onChange={(next) => updateItem(line.id, { status: next })} />
          <span>{plural(wordsBelow(within({ id: line.id, children: line.children }), items), 'word')}</span>
        </footer>
      </article>
    );
  };

  const anyPart: Option<string>[] = [{ value: 'all', label: 'The whole book' }, ...parts.map(({ id }) => ({ value: id, label: names[id] }))];
  return (
    <div className="page scroll">
      <div className="book-page is-wide">
        <div className="book-tools">
          <Segmented<'chapter' | 'scene'>
            label="Cards for"
            value={level}
            onChange={setLevel}
            options={[
              { value: 'chapter', label: `${words.chapter}s` },
              { value: 'scene', label: `${words.scene}s` },
            ]}
          />
          {parts.length > 0 && <Choose label="Part" value={part} options={anyPart} onChange={setPart} />}
          <Choose<DraftStatus | 'all'>
            label="Status"
            value={status}
            options={[{ value: 'all', label: 'Any status' }, ...STATUSES.map((value) => ({ value, ...STATUS[value] }))]}
            onChange={setStatus}
          />
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => report(add(shown.at(-1)?.id ?? null))}>
            <Icon name="plus" size={15} />
            {words[level]}
          </button>
        </div>
        {shown.length === 0 && (
          <p className="quiet">{cards.length ? 'No card matches these filters.' : `No ${words[level].toLowerCase()}s yet. Add one to start planning.`}</p>
        )}
        {groups.map((group) => (
          <section key={group.id ?? 'loose'}>
            {group.id && <h2 className="board-group">{names[group.id]}</h2>}
            <div className="cards">{group.cards.map((line) => card(line, items[line.id]))}</div>
          </section>
        ))}
      </div>
    </div>
  );
}
