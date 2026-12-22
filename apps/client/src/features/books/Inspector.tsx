import { useMemo, useState } from 'react';
import { attempt, deleteEntry, keepDraft, openBook, takeDraft, updateItem, type BookData } from '../../app/books';
import { report } from '../../app/store';
import { Check } from '../../components/Check';
import { Pop } from '../../components/Pop';
import { STATUSES, type BookItem, type Draft, type Entry } from '../../lib/book/model';
import { wordsBelow, wordsIn } from '../../lib/book/progress';
import { lineOf, within } from '../../lib/book/tree';
import { firstCharacters, formatWhen, plainText, plural, wordCount } from '../../lib/text';
import { ChooseField, NumberField, Picks, TextField, type Pickable } from './fields';
import { isNamed, nameOf, STATUS } from './labels';

/** What can belong with a chapter: people, places, sources and research. */
export function linkable(data: BookData): Pickable[] {
  const research = data.book.tree.research.flatMap((branch) => within(branch)).flatMap((id) => data.items[id] ?? []);
  return [
    ...data.entities.map((entity) => ({ id: entity.id, label: entity.name.trim() || 'No name', hue: entity.hue })),
    ...data.sources.map((source) => ({ id: source.id, label: source.title.trim() || source.key, hue: 'grey' as const })),
    ...research.map((item) => ({ id: item.id, label: nameOf(item, data), hue: 'grey' as const })),
  ];
}

export function openLinked(data: BookData, id: string): void {
  const entity = data.entities.find((one) => one.id === id);
  if (entity) openBook(data.book.id, ['person', 'group', 'subject'].includes(entity.kind) ? 'people' : 'world', id);
  else if (data.sources.some((source) => source.id === id)) openBook(data.book.id, 'sources', id);
  else openBook(data.book.id, 'write', id);
}

export function Inspector({ data, item, onReplaced }: { data: BookData; item: BookItem; onReplaced(): void }) {
  const { status, target, summary, notes, links, leftOut, kind } = item.book;
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const drafts = data.drafts.filter((draft) => draft.itemId === item.id);
  const options = useMemo(() => linkable(data), [data]);
  const line = lineOf(data.book.tree, item.id);
  const words = line ? wordsBelow(within({ id: item.id, children: line.children }), data.items) : wordsIn(item);
  const named = useMemo(
    () => data.entities.filter((entity) => !links.includes(entity.id) && isNamed(entity.name, item.text)),
    [data.entities, links, item.text],
  );
  const written = kind === 'chapter' || kind === 'scene';

  const keep = async () => {
    setError(await attempt(keepDraft(item, name.trim() || `Draft ${drafts.length + 1}`)));
    setName('');
  };
  const take = async (draft: Entry<Draft>) => {
    const failure = await attempt(takeDraft(item, draft));
    setError(failure);
    if (!failure) onReplaced();
  };

  return (
    <aside className="inspector scroll" aria-label="About this item">
      {written && (
        <section className="inspector-pair">
          <ChooseField label="Status" value={status} options={STATUSES.map((value) => ({ value, ...STATUS[value] }))} onChange={(next) => updateItem(item.id, { status: next })} />
          <NumberField label="Target" unit="words" placeholder="None" value={target} min={1} onChange={(next) => updateItem(item.id, { target: next })} />
          {target !== null && (
            <p className="target">
              <i className="meter" style={{ ['--part' as string]: Math.min(1, words / target) }} />
              {words >= target ? 'Reached' : `${plural(target - words, 'word')} to go`}
            </p>
          )}
        </section>
      )}
      <TextField label="Summary" long placeholder="What happens, in a line or two" value={summary} onChange={(next) => updateItem(item.id, { summary: next })} />
      <TextField label="Notes to yourself" long placeholder="Never printed" value={notes} onChange={(next) => updateItem(item.id, { notes: next })} />
      <section>
        <h2>Belongs with</h2>
        <Picks
          label="Add a person, place, source or research note"
          options={options}
          value={links}
          onChange={(next) => updateItem(item.id, { links: next })}
          onOpen={(id) => openLinked(data, id)}
          none="People, places, sources and research notes can be added here once the book has some."
        />
        {named.length > 0 && (
          <p className="named">
            Named in the text:{' '}
            {named.map((entity, index) => (
              <span key={entity.id}>
                {index > 0 && ', '}
                <button type="button" className="text-btn" title="Add" onClick={() => updateItem(item.id, { links: [...links, entity.id] })}>
                  {entity.name}
                </button>
              </span>
            ))}
          </p>
        )}
      </section>
      <section>
        <h2>Drafts</h2>
        {drafts.length === 0 && <p className="quiet">Keep the text as it is now, then change it freely.</p>}
        <ul className="drafts">
          {drafts.map((draft) => {
            const text = plainText(draft.doc);
            return (
              <li key={draft.id}>
                <Pop
                  label={`Open the draft ${draft.name}`}
                  className="draft"
                  trigger={
                    <>
                      <strong>{draft.name}</strong>
                      <span>
                        {plural(wordCount(text), 'word')}, {formatWhen(draft.createdAt)}
                      </span>
                    </>
                  }
                >
                  {(close) => (
                    <div className="draft-pop">
                      <p className="scroll">{text ? firstCharacters(text, 1200) + (text.length > 1200 ? '…' : '') : 'This draft is empty.'}</p>
                      <div className="button-row">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            close();
                            void take(draft);
                          }}
                        >
                          Use this draft
                        </button>
                        <button
                          type="button"
                          className="btn is-danger"
                          onClick={() => {
                            close();
                            report(deleteEntry(draft.id, draft.name));
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </Pop>
              </li>
            );
          })}
        </ul>
        <form
          className="draft-new"
          onSubmit={(event) => {
            event.preventDefault();
            void keep();
          }}
        >
          <input className="input" aria-label="Name of the draft" placeholder={`Draft ${drafts.length + 1}`} value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="btn">
            Keep
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>
      <Check label="Leave out of the finished book" checked={leftOut === true} onChange={(next) => updateItem(item.id, { leftOut: next })} />
    </aside>
  );
}
