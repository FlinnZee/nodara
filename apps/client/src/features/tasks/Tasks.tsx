import { useMemo, useState, type FormEvent } from 'react';
import { liveNotes, report, useStore } from '../../app/store';
import { Segmented } from '../../components/Segmented';
import { TaskLine } from '../../components/TaskLine';
import { groupTasks, tasksIn, type TaskGroup } from '../../lib/tasks';
import { addDays, dayKey } from '../../lib/text';

const GROUPS: { id: TaskGroup; label: string }[] = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'soon', label: 'Next seven days' },
  { id: 'later', label: 'Later' },
  { id: 'undated', label: 'No date' },
];

type Due = 'none' | 'today' | 'tomorrow' | 'week';

/** Every checklist item in the vault, wherever it was written. */
export function Tasks() {
  const notes = useStore((state) => state.notes);
  const [text, setText] = useState('');
  const [due, setDue] = useState<Due>('today');
  const [showDone, setShowDone] = useState(false);
  const today = useStore((state) => state.today);
  const groups = useMemo(() => groupTasks(liveNotes(notes).flatMap(tasksIn), today, addDays(today, 7)), [notes, today]);
  const open = GROUPS.reduce((sum, group) => sum + groups[group.id].length, 0);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    const now = dayKey();
    const day = { none: null, today: now, tomorrow: addDays(now, 1), week: addDays(now, 7) }[due];
    const added = useStore.getState().addTask(text.trim(), day);
    // The words stay in the field when they could not be added.
    report(added.then(() => setText('')));
  };

  return (
    <div className="page scroll">
      <div className="page-column">
        <h1>Tasks</h1>
        <form className="capture-line" onSubmit={add}>
          <input aria-label="Add a task" placeholder="Add a task to today's note" value={text} onChange={(event) => setText(event.target.value)} />
          <Segmented<Due>
            label="Due"
            value={due}
            onChange={setDue}
            options={[
              { value: 'today', label: 'Today' },
              { value: 'tomorrow', label: 'Tomorrow' },
              { value: 'week', label: 'In a week' },
              { value: 'none', label: 'No date' },
            ]}
          />
          <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
            Add
          </button>
        </form>
        {open === 0 && (
          <p className="quiet">
            Nothing to do. Any checklist item you write in a note shows up here; add a day to it with <code>/due</code>.
          </p>
        )}
        {GROUPS.map(
          ({ id, label }) =>
            groups[id].length > 0 && (
              <section key={id} className="task-group">
                <h2>
                  {label} <span className="count">{groups[id].length}</span>
                </h2>
                {groups[id].map((task) => (
                  <TaskLine key={`${task.noteId}-${task.index}`} task={task} />
                ))}
              </section>
            ),
        )}
        {groups.done.length > 0 && (
          <section className="task-group">
            <button type="button" className="text-btn" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
              {showDone ? 'Hide finished' : `Show ${groups.done.length} finished`}
            </button>
            {showDone && groups.done.map((task) => <TaskLine key={`${task.noteId}-${task.index}`} task={task} />)}
          </section>
        )}
      </div>
    </div>
  );
}
