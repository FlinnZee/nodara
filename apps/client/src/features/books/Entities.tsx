import { useEffect, useMemo, useState } from 'react';
import { addEntry, deleteEntry, openBook, updateEntry, updateItem, type BookData } from '../../app/books';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { newEntity, PEOPLE_KINDS, WORLD_KINDS, type Entity, type EntityKind, type Entry } from '../../lib/book/model';
import { linesOf } from '../../lib/book/tree';
import { hueClass } from '../../lib/colour';
import { IMAGE_TYPES, storeImage } from '../../lib/images';
import { messageOf } from '../../lib/text';
import { Choose, ChooseField, Hues, pickFiles, Picks, Picture, TextField } from './fields';
import { chapterPicks, ENTITY_LABEL, isNamed, namesOf, personHue } from './labels';

const ABOUT = {
  people: 'Characters, groups, or the real people a book is about. Each one can be tied to the chapters they are in.',
  world: 'Places, organisations, cultures, systems, rules, terms and history: what has to stay the same from chapter to chapter.',
};

/** The people of a book, or its world. Both are lists of things with a page each. */
export function Entities({ data, side }: { data: BookData; side: 'people' | 'world' }) {
  const kinds: readonly EntityKind[] = side === 'people' ? PEOPLE_KINDS : WORLD_KINDS;
  const own = data.entities.filter((entity) => kinds.includes(entity.kind));
  const wanted = useStore((state) => state.selectedId);
  const [openId, setOpenId] = useState<string | null>(null);
  const entity = own.find((one) => one.id === openId) ?? own[0];
  useEffect(() => {
    if (wanted && data.entities.some((one) => one.id === wanted)) setOpenId(wanted);
    // Only when somebody arrives from elsewhere; later clicks in the list win.
  }, [wanted]);

  const add = async (kind: EntityKind) => setOpenId((await addEntry(data.book.id, newEntity(kind, personHue(kind)))).id);
  const adder = (className: string, primary: boolean) => (
    <Pop label={side === 'people' ? 'Add a person or group' : 'Add to the world'} className={className} trigger={<><Icon name="plus" size={15} />{primary ? 'Add the first' : 'Add'}</>} align="end">
      {(close) => (
        <div className="menu">
          {kinds.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                close();
                report(add(kind));
              }}
            >
              {ENTITY_LABEL[kind].one}
            </button>
          ))}
        </div>
      )}
    </Pop>
  );

  if (!entity) {
    return (
      <div className="book-blank">
        <p>{ABOUT[side]}</p>
        {adder('btn btn-primary', true)}
      </div>
    );
  }
  return (
    <div className="split">
      <aside className="split-list scroll" aria-label={side === 'people' ? 'People' : 'World'}>
        <div className="split-head">{adder('btn', false)}</div>
        {kinds.map((kind) => {
          const group = own.filter((one) => one.kind === kind);
          return (
            group.length > 0 && (
              <section key={kind}>
                <h2>{ENTITY_LABEL[kind].many}</h2>
                {group.map((one) => (
                  <button key={one.id} type="button" className={`split-row ${hueClass(one.hue)}`} aria-current={one.id === entity.id ? 'true' : undefined} onClick={() => setOpenId(one.id)}>
                    <Portrait entity={one} />
                    <span>
                      <strong>{one.name || 'No name'}</strong>
                      <span>{one.role}</span>
                    </span>
                  </button>
                ))}
              </section>
            )
          );
        })}
      </aside>
      <Page key={entity.id} data={data} entity={entity} kinds={kinds} onOpen={setOpenId} />
    </div>
  );
}

function Portrait({ entity }: { entity: Entity }) {
  return entity.image ? <Picture source={entity.image} alt="" className="portrait" /> : <i className="portrait">{Array.from(entity.name.trim())[0] ?? ''}</i>;
}

function Page({ data, entity, kinds, onOpen }: { data: BookData; entity: Entry<Entity>; kinds: readonly EntityKind[]; onOpen(id: string): void }) {
  const { names } = useMemo(() => namesOf(data), [data]);
  const [error, setError] = useState('');
  const set = (patch: Partial<Entity>) => updateEntry<Entity>(entity.id, patch);
  const chapters = useMemo(() => chapterPicks(data, names), [data, names]);
  const linked = chapters.filter(({ id }) => data.items[id].book.links.includes(entity.id)).map(({ id }) => id);
  const named = useMemo(
    () =>
      linesOf('manuscript', data.book.tree.manuscript).flatMap(({ id }) =>
        data.items[id] && !data.items[id].book.links.includes(entity.id) && isNamed(entity.name, data.items[id].text) ? [id] : [],
      ),
    [data, entity.id, entity.name],
  );
  const others = data.entities.filter((one) => one.id !== entity.id);
  const known = new Map(data.entities.map((one) => [one.id, one]));
  const relatedFrom = others.flatMap((one) => one.relations.filter((relation) => relation.to === entity.id).map((relation) => ({ from: one, label: relation.label })));
  const events = data.events.filter((event) => event.who.includes(entity.id));

  const choosePicture = () =>
    pickFiles(IMAGE_TYPES, false, ([file]) => {
      if (!file) return;
      storeImage(file).then(
        (image) => {
          setError('');
          set({ image });
        },
        (failure) => setError(messageOf(failure)),
      );
    });
  const linkChapters = (ids: string[]) => {
    for (const { id } of chapters) {
      const { links } = data.items[id].book;
      const has = links.includes(entity.id);
      if (ids.includes(id) === has) continue;
      updateItem(id, { links: has ? links.filter((one) => one !== entity.id) : [...links, entity.id] });
    }
  };

  return (
    <div className={`split-page scroll ${hueClass(entity.hue)}`}>
      <header className="entity-head">
        <Pop label="Picture" className="entity-face" trigger={<Portrait entity={entity} />}>
          {(close) => (
            <div className="menu">
              <button
                type="button"
                onClick={() => {
                  close();
                  choosePicture();
                }}
              >
                {entity.image ? 'Choose another picture' : 'Choose a picture'}
              </button>
              {entity.image && (
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => {
                    close();
                    set({ image: null });
                  }}
                >
                  Remove the picture
                </button>
              )}
              <Hues label="Colour" value={entity.hue} onChange={(hue) => set({ hue })} />
            </div>
          )}
        </Pop>
        <div>
          <input className="note-title" aria-label="Name" placeholder="Name" autoFocus={!entity.name} value={entity.name} onChange={(event) => set({ name: event.target.value })} />
          <input className="entity-role" aria-label="In a few words" placeholder="In a few words" value={entity.role} onChange={(event) => set({ role: event.target.value })} />
        </div>
      </header>
      {error && <p className="error">{error}</p>}
      <div className="fields">
        <ChooseField label="Kind" value={entity.kind} options={kinds.map((kind) => ({ value: kind, label: ENTITY_LABEL[kind].one }))} onChange={(kind) => set({ kind })} />
        <TextField wide long label="Description" value={entity.description} onChange={(description) => set({ description })} />
        <TextField wide long label="Background" value={entity.background} onChange={(background) => set({ background })} />
      </div>

      <section>
        <h2>Details</h2>
        <div className="detail-rows">
          {entity.fields.map((field, index) => {
            const change = (patch: Partial<typeof field>) => set({ fields: entity.fields.map((one, at) => (at === index ? { ...one, ...patch } : one)) });
            return (
              <div key={index} className="detail-row">
                <input className="input" aria-label="Name of the detail" placeholder="Age" value={field.name} onChange={(event) => change({ name: event.target.value })} />
                <input className="input" aria-label={field.name || 'Detail'} value={field.value} onChange={(event) => change({ value: event.target.value })} />
                <button type="button" className="icon-btn" title="Remove" aria-label={`Remove ${field.name || 'this detail'}`} onClick={() => set({ fields: entity.fields.filter((_, at) => at !== index) })}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            );
          })}
          <button type="button" className="add-btn" onClick={() => set({ fields: [...entity.fields, { name: '', value: '' }] })}>
            <Icon name="plus" size={13} />
            Add a detail
          </button>
        </div>
      </section>

      <section>
        <h2>Relationships</h2>
        <div className="detail-rows">
          {entity.relations.map((relation, index) => {
            const other = known.get(relation.to);
            if (!other) return null;
            const change = (patch: Partial<typeof relation>) => set({ relations: entity.relations.map((one, at) => (at === index ? { ...one, ...patch } : one)) });
            return (
              <div key={index} className="detail-row">
                <input className="input" aria-label={`What ${entity.name || 'this'} is to ${other.name}`} placeholder="Sister of" value={relation.label} onChange={(event) => change({ label: event.target.value })} />
                <Choose label="Who" value={relation.to} options={others.map((one) => ({ value: one.id, label: one.name || 'No name', hue: one.hue }))} onChange={(to) => change({ to })} className="choose is-field" />
                <button type="button" className="icon-btn" title="Remove" aria-label={`Remove the relationship with ${other.name}`} onClick={() => set({ relations: entity.relations.filter((_, at) => at !== index) })}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            );
          })}
          {relatedFrom.map(({ from, label }, index) => (
            <p key={`${from.id}-${index}`} className="quiet">
              <button type="button" className="text-btn" onClick={() => (kinds.includes(from.kind) ? onOpen(from.id) : openBook(data.book.id, PEOPLE_KINDS.some((kind) => kind === from.kind) ? 'people' : 'world', from.id))}>
                {from.name || 'No name'}
              </button>{' '}
              {label.trim() || 'is related to'} {entity.name || 'this one'}
            </p>
          ))}
          {others.length > 0 ? (
            <button type="button" className="add-btn" onClick={() => set({ relations: [...entity.relations, { to: others[0].id, label: '' }] })}>
              <Icon name="plus" size={13} />
              Add a relationship
            </button>
          ) : (
            <p className="quiet">Add someone or something else first, then relate the two.</p>
          )}
        </div>
      </section>

      <section>
        <h2>In the book</h2>
        <Picks label="Add a chapter" options={chapters} value={linked} onChange={linkChapters} onOpen={(id) => openBook(data.book.id, 'write', id)} none="The manuscript has no chapters yet." />
        {named.length > 0 && (
          <p className="named">
            Also named in{' '}
            {named.map((id, index) => (
              <span key={id}>
                {index > 0 && ', '}
                <button type="button" className="text-btn" onClick={() => openBook(data.book.id, 'write', id)}>
                  {names[id]}
                </button>
              </span>
            ))}
          </p>
        )}
        {events.length > 0 && data.book.modules.includes('timeline') && (
          <p className="named">
            On the timeline:{' '}
            {events.map((event, index) => (
              <span key={event.id}>
                {index > 0 && ', '}
                <button type="button" className="text-btn" onClick={() => openBook(data.book.id, 'timeline', event.id)}>
                  {event.title || 'An event without a title'}
                </button>
              </span>
            ))}
          </p>
        )}
      </section>
      <button type="button" className="btn is-danger" onClick={() => report(deleteEntry(entity.id, entity.name || 'No name'))}>
        Delete
      </button>
    </div>
  );
}
