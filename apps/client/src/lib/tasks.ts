import type { JSONContent } from '@tiptap/react';
import { displayTitle, plainText, readable } from './text';
import type { Note } from './types';

const DUE = /@(\d{4}-\d{2}-\d{2})\b/;

export interface Task {
  noteId: string;
  noteTitle: string;
  /** Position among the checklist items of its note, in reading order. */
  index: number;
  text: string;
  done: boolean;
  /** Local day as YYYY-MM-DD, written in the note as @2026-12-24. */
  due: string | null;
}

/** The item's own text, without the items nested under it. */
function ownText(item: JSONContent): string {
  const own = (item.content ?? []).filter((child) => child.type !== 'taskList');
  return plainText({ type: 'doc', content: own }).replace(/\n/g, ' ');
}

function walk(node: JSONContent, visit: (item: JSONContent) => void): void {
  if (node.type === 'taskItem') visit(node);
  for (const child of node.content ?? []) walk(child, visit);
}

export function tasksIn(note: Pick<Note, 'id' | 'title' | 'text' | 'doc'>): Task[] {
  const tasks: Task[] = [];
  walk(note.doc, (item) => {
    const raw = ownText(item);
    const text = readable(raw).replace(DUE, '').replace(/\s+/g, ' ').trim();
    tasks.push({
      noteId: note.id,
      noteTitle: displayTitle(note),
      index: tasks.length,
      text,
      done: item.attrs?.checked === true,
      due: DUE.exec(raw)?.[1] ?? null,
    });
  });
  return tasks.filter((task) => task.text);
}

/** The document with one checklist item changed; everything else keeps its identity in content. */
function editItem(doc: JSONContent, index: number, edit: (item: JSONContent) => void): JSONContent {
  const copy = structuredClone(doc);
  let position = 0;
  walk(copy, (item) => {
    if (position === index) edit(item);
    position += 1;
  });
  return copy;
}

export function setTaskDone(doc: JSONContent, index: number, done: boolean): JSONContent {
  return editItem(doc, index, (item) => {
    item.attrs = { ...item.attrs, checked: done };
  });
}

export function setTaskDue(doc: JSONContent, index: number, due: string | null): JSONContent {
  return editItem(doc, index, (item) => {
    const texts: JSONContent[] = [];
    const collect = (node: JSONContent) => {
      if (node.type === 'taskList') return;
      if (node.type === 'text') texts.push(node);
      node.content?.forEach(collect);
    };
    item.content?.forEach(collect);
    const dated = texts.find((text) => DUE.test(text.text ?? ''));
    if (dated) dated.text = (dated.text ?? '').replace(DUE, due ? `@${due}` : '').trimEnd() || ' ';
    else if (due) {
      const last = texts.at(-1);
      if (last) last.text = `${(last.text ?? '').trimEnd()} @${due}`;
    }
  });
}

/** Adds an open item to the checklist that ends a document, or starts one there. */
export function appendTask(doc: JSONContent, text: string): JSONContent {
  const copy = structuredClone(doc);
  const blocks = (copy.content ??= []);
  const item: JSONContent = {
    type: 'taskItem',
    attrs: { checked: false },
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
  // An empty last paragraph is only the caret's resting place.
  while (blocks.at(-1)?.type === 'paragraph' && !blocks.at(-1)?.content?.length) blocks.pop();
  const last = blocks.at(-1);
  if (last?.type === 'taskList') (last.content ??= []).push(item);
  else blocks.push({ type: 'taskList', content: [item] });
  return copy;
}

export type TaskGroup = 'overdue' | 'today' | 'soon' | 'later' | 'undated' | 'done';

export function groupTasks(tasks: Task[], today: string, weekAhead: string): Record<TaskGroup, Task[]> {
  const groups: Record<TaskGroup, Task[]> = { overdue: [], today: [], soon: [], later: [], undated: [], done: [] };
  for (const task of tasks) {
    if (task.done) groups.done.push(task);
    else if (!task.due) groups.undated.push(task);
    else if (task.due < today) groups.overdue.push(task);
    else if (task.due === today) groups.today.push(task);
    else if (task.due <= weekAhead) groups.soon.push(task);
    else groups.later.push(task);
  }
  for (const key of ['overdue', 'soon', 'later'] as const) groups[key].sort((a, b) => a.due!.localeCompare(b.due!));
  return groups;
}
