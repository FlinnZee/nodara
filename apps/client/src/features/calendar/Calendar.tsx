import { useMemo, useState } from 'react';
import { liveNotes, report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { TaskLine } from '../../components/TaskLine';
import { folderHue, hueClass } from '../../lib/colour';
import { tasksIn, type Task } from '../../lib/tasks';
import { addDays, dateOf, dayKey, displayTitle, plural } from '../../lib/text';
import type { Note } from '../../lib/types';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_TITLES = 3;

/** Every week a month touches, Monday first. */
function weeksOf(month: string): string[] {
  const first = `${month}-01`;
  const lead = (dateOf(first).getDay() + 6) % 7;
  const length = dateOf(addDays(`${shiftMonth(month, 1)}-01`, -1)).getDate();
  return Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) => addDays(first, index - lead));
}

function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number);
  return dayKey(new Date(year, number - 1 + by, 1)).slice(0, 7);
}

export function Calendar({ initialDay }: { initialDay?: string }) {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const today = useStore((state) => state.today);
  const [day, setDay] = useState(initialDay ?? today);
  const [month, setMonth] = useState((initialDay ?? today).slice(0, 7));
  /** Which way the calendar last turned, so the new month arrives from that side. */
  const [direction, setDirection] = useState(0);
  const { openNote, openDay } = useStore.getState();

  const { edited, daily, tasks } = useMemo(() => {
    const edited = new Map<string, Note[]>();
    const daily = new Map<string, Note>();
    const tasks = new Map<string, Task[]>();
    for (const note of liveNotes(notes)) {
      const key = dayKey(new Date(note.updatedAt));
      edited.set(key, [...(edited.get(key) ?? []), note]);
      if (note.daily) daily.set(note.daily, note);
      for (const task of tasksIn(note)) if (task.due) tasks.set(task.due, [...(tasks.get(task.due) ?? []), task]);
    }
    return { edited, daily, tasks };
  }, [notes]);

  const hueOf = (note: Note) => {
    const folder = folders.find((item) => item.id === note.folderId);
    return hueClass(folder ? folderHue(folder) : 'grey');
  };
  const turn = (by: number) => {
    setDirection(by);
    setMonth(shiftMonth(month, by));
  };
  const choose = (next: string) => {
    setDay(next);
    if (next.slice(0, 7) === month) return;
    setDirection(next.slice(0, 7) > month ? 1 : -1);
    setMonth(next.slice(0, 7));
  };

  const chosen = dateOf(day);
  const dayTasks = tasks.get(day) ?? [];
  const dayNotes = (edited.get(day) ?? []).filter((note) => note.daily !== day);

  return (
    <div className="calendar">
      <section className="month">
        <header>
          <h1>{dateOf(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h1>
          <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => turn(-1)}>
            <Icon name="left" />
          </button>
          <button type="button" className="icon-btn" aria-label="Next month" onClick={() => turn(1)}>
            <Icon name="right" />
          </button>
          <button type="button" className="btn" onClick={() => choose(today)}>
            Today
          </button>
        </header>
        <div className="weekdays" aria-hidden="true">
          {WEEKDAYS.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className="days" key={month} style={{ ['--turn' as string]: direction }}>
          {weeksOf(month).map((key) => {
            const here = edited.get(key) ?? [];
            const open = (tasks.get(key) ?? []).filter((task) => !task.done).length;
            const label = dateOf(key).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
            return (
              <button
                key={key}
                type="button"
                className={`day${key.slice(0, 7) === month ? '' : ' is-outside'}`}
                aria-pressed={key === day}
                aria-current={key === today ? 'date' : undefined}
                aria-label={`${label}, ${plural(here.length, 'note')} edited, ${plural(open, 'task')} due`}
                onClick={() => choose(key)}
                onDoubleClick={() => report(openDay(key))}
              >
                <span className="day-number">{Number(key.slice(8))}</span>
                {open > 0 && <span className="day-tasks">{plural(open, 'task')}</span>}
                <span className="day-notes">
                  {here.slice(0, here.length > MAX_TITLES ? MAX_TITLES - 1 : MAX_TITLES).map((note) => (
                    <span key={note.id} className={hueOf(note)}>
                      <i className="dot" />
                      <b>{displayTitle(note)}</b>
                    </span>
                  ))}
                  {here.length > MAX_TITLES && <span>and {here.length - MAX_TITLES + 1} more</span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <aside className="day-sheet scroll" key={day}>
        <h2>
          {chosen.toLocaleDateString('en-GB', { weekday: 'long' })}
          <br />
          {chosen.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
        </h2>
        <button type="button" className="btn btn-primary" onClick={() => report(openDay(day))}>
          {daily.has(day) ? 'Open daily note' : 'Start daily note'}
        </button>
        {dayTasks.length > 0 && (
          <section>
            <h3>Due</h3>
            {dayTasks.map((task) => (
              <TaskLine key={`${task.noteId}-${task.index}`} task={task} showNote={false} />
            ))}
          </section>
        )}
        <section>
          <h3>Last edited this day</h3>
          {dayNotes.length === 0 && <p className="quiet">No notes.</p>}
          <ul className="plain-list">
            {dayNotes.map((note) => (
              <li key={note.id}>
                <button type="button" className={hueOf(note)} onClick={() => openNote(note.id)}>
                  <i className="dot" />
                  {displayTitle(note)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
