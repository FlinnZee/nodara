import { useEffect, useMemo, useState } from 'react';
import { addEntry, deleteEntry, openBook, updateEntry, type BookData } from '../../app/books';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import type { Entry, StoryEvent } from '../../lib/book/model';
import { hueClass, HUES } from '../../lib/colour';
import { Picks, TextField } from './fields';
import { chapterPicks, namesOf, tellingOrder } from './labels';

const FIRST_LANE = 'Main story';

/** What happens, in order. Each timeline is a column, so strands of the plot can be read side by side. */
export function Timeline({ data }: { data: BookData }) {
  const { book, events } = data;
  const wanted = useStore((state) => state.selectedId);
  const [order, setOrder] = useState<'happened' | 'told'>('happened');
  const [openId, setOpenId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { names } = useMemo(() => namesOf(data), [data]);
  const told = useMemo(() => tellingOrder(data), [data]);
  useEffect(() => {
    if (wanted && events.some((event) => event.id === wanted)) setOpenId(wanted);
    // Only when somebody arrives from elsewhere; later clicks here win.
  }, [wanted]);

  const lanes = [...new Set(events.map((event) => event.timeline.trim() || FIRST_LANE))];
  const laneOf = (event: StoryEvent) => lanes.indexOf(event.timeline.trim() || FIRST_LANE);
  const laneHue = (lane: number) => hueClass(HUES[lane % HUES.length]);
  const rows = order === 'happened' ? events : [...events].sort((a, b) => told(a) - told(b) || a.order - b.order);
  const open = events.find((event) => event.id === openId);
  const known = new Map(data.entities.map((entity) => [entity.id, entity]));

  const add = async () => {
    const timeline = open?.timeline || lanes.at(-1) || FIRST_LANE;
    const last = events.at(-1)?.order ?? 0;
    const after = open ?? events.at(-1);
    const next = events.find((event) => event.order > (after?.order ?? 0));
    // Between the open event and the one after it, or at the end.
    const place = after && next ? (after.order + next.order) / 2 : last + 1;
    const made = await addEntry<StoryEvent>(book.id, { type: 'event', title: '', when: '', description: '', timeline, order: place, who: [], items: [] });
    setOpenId(made.id);
  };
  const drop = (at: Entry<StoryEvent>, below: boolean) => {
    if (dragged && dragged !== at.id) {
      const rest = events.filter((event) => event.id !== dragged);
      const index = rest.findIndex((event) => event.id === at.id) + (below ? 1 : 0);
      const before = rest[index - 1]?.order ?? (rest[0]?.order ?? 1) - 2;
      const after = rest[index]?.order ?? before + 2;
      updateEntry<StoryEvent>(dragged, { order: (before + after) / 2 });
    }
    setDragged(null);
    setOver(null);
  };

  if (events.length === 0) {
    return (
      <div className="book-blank">
        <p>
          Put down what happens and when, in dates or in your own words. Events can follow several strands at once, and be read in the order they happen or the order the book tells
          them.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => report(add())}>
          <Icon name="plus" size={15} />
          Add the first event
        </button>
      </div>
    );
  }
  return (
    <div className={`timeline${open ? ' has-open' : ''}`}>
      <div className="timeline-main scroll">
        <div className="book-tools">
          <Segmented<'happened' | 'told'>
            label="Order"
            value={order}
            onChange={setOrder}
            options={[
              { value: 'happened', label: 'As it happens' },
              { value: 'told', label: 'As the book tells it' },
            ]}
          />
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => report(add())}>
            <Icon name="plus" size={15} />
            Event
          </button>
        </div>
        <div className="lanes" style={{ ['--lanes' as string]: lanes.length }}>
          <div className="lane-names">
            <span />
            {lanes.map((lane, index) => (
              <h2 key={lane} className={laneHue(index)}>
                <i className="dot" />
                {lane}
              </h2>
            ))}
          </div>
          <ol>
            {rows.map((event) => (
              <li
                key={event.id}
                className={`${laneHue(laneOf(event))}${dragged === event.id ? ' is-dragged' : ''}${over === event.id ? ' is-over' : ''}`}
                draggable={order === 'happened'}
                onDragStart={(drag) => {
                  drag.dataTransfer.effectAllowed = 'move';
                  drag.dataTransfer.setData('text/plain', event.title);
                  setDragged(event.id);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
                onDragOver={(drag) => {
                  if (!dragged) return;
                  drag.preventDefault();
                  setOver(event.id);
                }}
                onDrop={(dropped) => {
                  dropped.preventDefault();
                  const box = dropped.currentTarget.getBoundingClientRect();
                  drop(event, dropped.clientY > box.top + box.height / 2);
                }}
              >
                <span className="event-when">{event.when}</span>
                <button type="button" className="event" style={{ gridColumn: laneOf(event) + 2 }} aria-current={event.id === openId ? 'true' : undefined} onClick={() => setOpenId(event.id === openId ? null : event.id)}>
                  <strong>{event.title || 'An event without a title'}</strong>
                  {event.description && <span>{event.description}</span>}
                  <small>
                    {[...event.who.flatMap((id) => known.get(id)?.name || []), ...event.items.flatMap((id) => names[id] ?? [])].join(', ') || 'Not in a chapter yet'}
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
      {open && <EventPanel key={open.id} data={data} event={open} lanes={lanes} names={names} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function EventPanel({ data, event, lanes, names, onClose }: { data: BookData; event: Entry<StoryEvent>; lanes: string[]; names: Record<string, string>; onClose(): void }) {
  const set = (patch: Partial<StoryEvent>) => updateEntry<StoryEvent>(event.id, patch);
  const step = (by: 1 | -1) => {
    const at = data.events.findIndex((one) => one.id === event.id);
    const other = data.events[at + by];
    if (!other) return;
    const beyond = data.events[at + 2 * by]?.order ?? other.order + 2 * by;
    set({ order: (other.order + beyond) / 2 });
  };
  const at = data.events.findIndex((one) => one.id === event.id);
  return (
    <aside className="inspector scroll" aria-label="Event">
      <div className="panel-head">
        <button type="button" className="btn" disabled={at === 0} onClick={() => step(-1)}>
          Earlier
        </button>
        <button type="button" className="btn" disabled={at === data.events.length - 1} onClick={() => step(1)}>
          Later
        </button>
        <span className="spacer" />
        <button type="button" className="icon-btn" title="Close" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <TextField label="What happens" value={event.title} autoFocus={!event.title} onChange={(title) => set({ title })} />
      <TextField label="When" placeholder="A date, or the third winter" value={event.when} onChange={(when) => set({ when })} />
      <TextField label="Description" long value={event.description} onChange={(description) => set({ description })} />
      <label className="field">
        <span>Timeline</span>
        <input className="input" list="lanes" value={event.timeline} placeholder={FIRST_LANE} onChange={(change) => set({ timeline: change.target.value })} />
        <datalist id="lanes">
          {lanes.map((lane) => (
            <option key={lane} value={lane} />
          ))}
        </datalist>
      </label>
      <section>
        <h2>Who and where</h2>
        <Picks
          label="Add a person or place"
          options={data.entities.map((entity) => ({ id: entity.id, label: entity.name || 'No name', hue: entity.hue }))}
          value={event.who}
          onChange={(who) => set({ who })}
          none="People and places can be added here once the book has some."
        />
      </section>
      <section>
        <h2>Told in</h2>
        <Picks label="Add a chapter" options={chapterPicks(data, names)} value={event.items} onChange={(items) => set({ items })} onOpen={(id) => openBook(data.book.id, 'write', id)} none="The manuscript has no chapters yet." />
      </section>
      <button
        type="button"
        className="btn is-danger"
        onClick={() => report(deleteEntry(event.id, event.title || 'An event without a title').then((gone) => gone && onClose()))}
      >
        Delete this event
      </button>
    </aside>
  );
}
