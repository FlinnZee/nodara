import { useState } from 'react';
import { useStore } from '../app/store';
import type { Task } from '../lib/tasks';
import { addDays, dueLabel } from '../lib/text';
import { Icon } from './Icon';
import { Pop } from './Pop';

/**
 * A day typed or picked from the calendar. The field reports every half-typed year, such as 0002,
 * so nothing is saved until the day is set.
 */
function OtherDay({ due, onSet }: { due: string | null; onSet(day: string): void }) {
  const [day, setDay] = useState(due ?? '');
  return (
    <form
      className="menu-day"
      onSubmit={(event) => {
        event.preventDefault();
        onSet(day);
      }}
    >
      <input type="date" className="input" aria-label="Another day" required min="2000-01-01" max="2999-12-31" value={day} onChange={(event) => setDay(event.target.value)} />
      <button type="submit" className="btn" disabled={!day}>
        Set
      </button>
    </form>
  );
}

/** One checklist item from any note. Changes are written back into that note. */
export function TaskLine({ task, showNote = true }: { task: Task; showNote?: boolean }) {
  const { finishTask, moveTask, openNote } = useStore.getState();
  const today = useStore((state) => state.today);
  const late = !task.done && task.due !== null && task.due < today;
  const choices: [string, string | null][] = [
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ['In a week', addDays(today, 7)],
    ['No date', null],
  ];

  return (
    <div className={`task${task.done ? ' is-done' : ''}`}>
      <label>
        <input type="checkbox" className="tick" checked={task.done} onChange={(event) => finishTask(task, event.target.checked)} />
        <span className="task-text">{task.text}</span>
      </label>
      {showNote && (
        <button type="button" className="task-note" onClick={() => openNote(task.noteId)}>
          {task.noteTitle}
        </button>
      )}
      <Pop
        label={task.due ? `Due ${dueLabel(task.due)}. Change the date` : 'Set a due date'}
        className={`task-due${late ? ' is-late' : ''}`}
        align="end"
        trigger={task.due ? dueLabel(task.due) : <Icon name="calendar" />}
      >
        {(close) => {
          const move = (due: string | null) => {
            close();
            moveTask(task, due);
          };
          return (
            <div className="menu">
              {choices.map(([label, due]) => (
                <button key={label} type="button" onClick={() => move(due)}>
                  {label}
                </button>
              ))}
              <OtherDay key={task.due} due={task.due} onSet={move} />
            </div>
          );
        }}
      </Pop>
    </div>
  );
}
