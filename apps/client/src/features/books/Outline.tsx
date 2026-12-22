import { useMemo } from 'react';
import { addItem, moveItem, openBook, placeFor, updateItem, type BookData } from '../../app/books';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { KINDS, STATUSES } from '../../lib/book/model';
import { manuscriptWords, wordsBelow } from '../../lib/book/progress';
import { holders, linesOf, stepFrom, within, type Step } from '../../lib/book/tree';
import { formatCount } from '../../lib/text';
import { Choose } from './fields';
import { namesOf, STATUS } from './labels';

const STEPS: Record<string, Step> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'out', ArrowRight: 'in' };

/** The manuscript as a table: every title, summary, status and target can be changed in place. */
export function Outline({ data }: { data: BookData }) {
  const { book, items } = data;
  const { names, numbers } = useMemo(() => namesOf(data), [data]);
  const lines = linesOf('manuscript', book.tree.manuscript).filter(({ id }) => items[id]);
  const words = KINDS[book.kind].words;
  // A target inside something that has one of its own is already counted there.
  const targets = lines.reduce((sum, { id }) => (holders(book.tree, id).some((above) => items[above]?.book.target) ? sum : sum + (items[id].book.target ?? 0)), 0);
  return (
    <div className="page scroll">
      <div className="book-page is-wide">
        <div className="book-tools">
          <p className="quiet">Alt and the arrow keys move the line you are on.</p>
          <span className="spacer" />
          {(['part', 'chapter', 'scene'] as const).map((kind) => (
            <button key={kind} type="button" className="btn" onClick={() => report(addItem(book.id, kind, placeFor(book, items, kind, null)))}>
              <Icon name="plus" size={15} />
              {words[kind]}
            </button>
          ))}
        </div>
        <table className="outline">
          <thead>
            <tr>
              <th scope="col">Title</th>
              <th scope="col">Summary</th>
              <th scope="col">Status</th>
              <th scope="col">Words</th>
              <th scope="col">Target</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const item = items[line.id];
              return (
                <tr
                  key={line.id}
                  data-line={line.id}
                  className={`is-${item.book.kind}${item.book.leftOut ? ' is-out' : ''}`}
                  onKeyDown={(event) => {
                    const way = event.altKey ? STEPS[event.key] : undefined;
                    const place = way && stepFrom(book.tree, line.id, way);
                    if (!place) return;
                    event.preventDefault();
                    const { name } = event.target as HTMLInputElement;
                    moveItem(book.id, line.id, place);
                    requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-line="${line.id}"] [name="${name}"]`)?.focus());
                  }}
                >
                  <td style={{ paddingLeft: 6 + line.depth * 20 }}>
                    <span className="outline-title">
                      {numbers[line.id] && item.title.trim() ? <b>{numbers[line.id]}</b> : null}
                      <input
                        name="title"
                        aria-label="Title"
                        placeholder={names[line.id]}
                        value={item.title}
                        onChange={(event) => useStore.getState().updateNote(line.id, { title: event.target.value }, true, false)}
                      />
                      <button type="button" className="line-more" title="Open" aria-label={`Open ${names[line.id]}`} onClick={() => openBook(book.id, 'write', line.id)}>
                        <Icon name="write" size={15} />
                      </button>
                    </span>
                  </td>
                  <td>
                    <textarea name="summary" aria-label="Summary" rows={1} value={item.book.summary} onChange={(event) => updateItem(line.id, { summary: event.target.value })} />
                  </td>
                  <td>
                    {item.book.kind !== 'part' && (
                      <Choose label="Status" value={item.book.status} options={STATUSES.map((value) => ({ value, ...STATUS[value] }))} onChange={(next) => updateItem(line.id, { status: next })} />
                    )}
                  </td>
                  <td className="is-number">{formatCount(wordsBelow(within({ id: line.id, children: line.children }), items))}</td>
                  <td>
                    <input
                      name="target"
                      type="number"
                      min={1}
                      aria-label="Target words"
                      value={item.book.target ?? ''}
                      onChange={(event) => updateItem(line.id, { target: Number(event.target.value) > 0 ? Math.round(Number(event.target.value)) : null })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  The whole manuscript
                </th>
                <td className="is-number">{formatCount(manuscriptWords(book.tree, items))}</td>
                <td className="is-number">{targets ? formatCount(targets) : ''}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {lines.length === 0 && <p className="quiet">The outline is empty. Add a {words.chapter.toLowerCase()} to begin.</p>}
      </div>
    </div>
  );
}
