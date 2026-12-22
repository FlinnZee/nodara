import { describe, expect, it } from 'vitest';
import { guide } from '../features/vault/guide';
import { diffLines } from './diff';
import { exportJson, exportMarkdown } from './export';
import { fromMarkdown, toMarkdown } from './markdown';
import { linkFirstMention, unlinkedMentions } from './mentions';
import { appendTask, groupTasks, setTaskDone, setTaskDue, tasksIn } from './tasks';
import { addDays, extractLinks, plainText, readable, snippet } from './text';
import type { Folder, Note } from './types';

function note(id: string, title: string, markdown: string, extra: Partial<Note> = {}): Note {
  const doc = fromMarkdown(markdown);
  return {
    id,
    title,
    doc,
    text: plainText(doc),
    tags: [],
    folderId: null,
    favorite: false,
    inbox: false,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    deletedAt: null,
    ...extra,
  };
}

const LIST = `Before

- [ ] Weigh the salt @2026-12-20
- [x] Pay [[Brother Anselm]]
- [ ] Pack
  - [ ] Rope @2026-12-30`;

describe('tasks', () => {
  const tasks = tasksIn(note('a', 'Road', LIST));

  it('reads every checklist item with its day, nested ones too', () => {
    expect(tasks.map(({ index, text, done, due }) => [index, text, done, due])).toEqual([
      [0, 'Weigh the salt', false, '2026-12-20'],
      [1, 'Pay Brother Anselm', true, null],
      [2, 'Pack', false, null],
      [3, 'Rope', false, '2026-12-30'],
    ]);
  });

  it('changes only the chosen item', () => {
    const { doc } = note('a', 'Road', LIST);
    const done = toMarkdown(setTaskDone(doc, 3, true));
    expect(done).toBe(toMarkdown(doc).replace('[ ] Rope', '[x] Rope'));
    expect(toMarkdown(doc)).not.toContain('[x] Rope');
  });

  it('moves, adds and clears a day', () => {
    const { doc } = note('a', 'Road', LIST);
    const dueOf = (index: number, due: string | null) =>
      tasksIn({ ...note('a', 'Road', ''), doc: setTaskDue(doc, index, due) })[index];
    expect(dueOf(0, '2027-01-02')).toMatchObject({ text: 'Weigh the salt', due: '2027-01-02' });
    expect(dueOf(2, '2027-01-02')).toMatchObject({ text: 'Pack', due: '2027-01-02' });
    expect(dueOf(3, null)).toMatchObject({ text: 'Rope', due: null });
  });

  it('adds to the checklist that ends a note, or starts one', () => {
    const { doc } = note('a', 'Road', LIST);
    expect(appendTask(doc, 'Leave').content).toHaveLength(doc.content!.length);
    const fresh = appendTask(note('b', 'Day', 'Words').doc, 'Leave');
    expect(toMarkdown(fresh)).toBe('Words\n\n- [ ] Leave');
  });

  it('groups by how soon they are due', () => {
    const groups = groupTasks(tasks, '2026-12-22', addDays('2026-12-22', 7));
    const texts = Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, list.map((task) => task.text)]));
    expect(texts).toEqual({
      overdue: ['Weigh the salt'],
      today: [],
      soon: [],
      later: ['Rope'],
      undated: ['Pack'],
      done: ['Pay Brother Anselm'],
    });
  });
});

describe('days', () => {
  it('counts across months, years and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
  });
});

describe('versions', () => {
  it('shows removed and added lines around what stayed', () => {
    expect(diffLines('one\ntwo\nthree', 'one\n2\nthree\nfour')).toEqual([
      { kind: 'same', text: 'one' },
      { kind: 'removed', text: 'two' },
      { kind: 'added', text: '2' },
      { kind: 'same', text: 'three' },
      { kind: 'added', text: 'four' },
    ]);
    expect(diffLines('', 'a')).toEqual([{ kind: 'added', text: 'a' }]);
    expect(diffLines('a', 'a')).toEqual([{ kind: 'same', text: 'a' }]);
  });
});

describe('mentions', () => {
  const target = note('t', 'Salt Road', '');

  it('finds whole-word mentions that are not links', () => {
    const notes = [
      target,
      note('1', 'A', 'They took the salt road east.'),
      note('2', 'B', 'See [[Salt Road]] and the salt road.'),
      note('3', 'C', 'The salt roads are many.'),
    ];
    expect(unlinkedMentions(target, notes).map((item) => item.id)).toEqual(['1']);
  });

  it('looks past links whose title holds the words, and past code', () => {
    const plot = note('p', 'Plot', 'x');
    const inLink = note('q', 'Q', 'See [[The Plot twist]] first.');
    const both = note('r', 'R', 'See [[The Plot twist]], then the plot itself.');
    const inCode = note('s', 'S', 'Run `make plot` twice.');
    expect(unlinkedMentions(plot, [plot, inLink, both, inCode]).map((item) => item.id)).toEqual(['r']);
    expect(plainText(linkFirstMention(both.doc, 'Plot'))).toBe('See [[The Plot twist]], then the [[plot]] itself.');
    expect(linkFirstMention(inLink.doc, 'Plot')).toBe(inLink.doc);
  });

  it('offers no link to a title that a link cannot hold', () => {
    const odd = note('o', 'Plan [draft]', 'x');
    expect(unlinkedMentions(odd, [note('u', 'U', 'The Plan [draft] is old.')])).toEqual([]);
  });

  it('links the first mention as it was written', () => {
    const { doc } = note('1', 'A', 'The salt road. The salt road.');
    expect(plainText(linkFirstMention(doc, 'Salt Road'))).toBe('The [[salt road]]. The salt road.');
  });
});

describe('reading', () => {
  it('ends a long snippet on a whole word', () => {
    expect(snippet(note('1', 'A', 'The clerk counted twice'), 12)).toBe('The clerk...');
    expect(snippet(note('1', 'A', 'The clerk counted'), 9)).toBe('The clerk...');
    expect(snippet(note('1', 'A', 'Caravanserai'), 7)).toBe('Caravan...');
    expect(snippet(note('1', 'A', 'The clerk'), 9)).toBe('The clerk');
  });

  it('drops the marks of links and days from snippets', () => {
    expect(readable('See [[Ilsa Marren]] and [[Chapter 3|the draft]].')).toBe('See Ilsa Marren and the draft.');
    expect(snippet(note('1', 'A', 'Weigh it @2026-12-20 for [[Ilsa]]'))).toBe('Weigh it for Ilsa');
  });
});

describe('export', () => {
  const folders: Folder[] = [
    { id: 'f', name: 'Road', parentId: null, createdAt: 0 },
    { id: 'g', name: 'Drafts', parentId: 'f', createdAt: 0 },
  ];
  const images = { names: new Map([['img1', 'img1.png']]), missing: 0 };
  const picture = note('1', 'Map', '![A map](nodara-image:img1)', { folderId: 'g' });

  it('keeps folders as directories and points at the image files', () => {
    const files = exportMarkdown('out', [picture, note('2', 'Map', 'Same name', { folderId: 'g' })], folders, images);
    expect(files.map((file) => file.path)).toEqual([
      'out/Road/Drafts/Map.md',
      'out/Road/Drafts/Map (2).md',
      'out/images/img1.png',
    ]);
    expect(files[0].content).toContain('![A map](../../images/img1.png)');
    expect(files[2]).toEqual({ path: 'out/images/img1.png', attachment: 'img1' });
  });

  it('writes one JSON file with the images listed', () => {
    const [json, image] = exportJson('out', [picture], folders, images);
    const parsed = JSON.parse(json.content!) as { images: unknown; notes: { title: string }[] };
    expect(parsed.images).toEqual([{ id: 'img1', file: 'images/img1.png' }]);
    expect(parsed.notes[0].title).toBe('Map');
    expect(image.attachment).toBe('img1');
  });
});

describe('tables and images', () => {
  it('survive a trip through Markdown', () => {
    const source = '| Goods | Weight |\n| --- | --- |\n| Salt | 40 |\n\n![A map](nodara-image:img1)';
    const doc = fromMarkdown(source);
    expect(doc.content?.map((node) => node.type)).toEqual(['table', 'image']);
    expect(fromMarkdown(toMarkdown(doc))).toEqual(doc);
  });
});

describe('guide', () => {
  it('links only to notes that are in it, and leaves none unlinked', () => {
    const notes = guide('Ctrl+Alt+Space');
    const titles = notes.map(({ title }) => title);
    const links = notes.map(({ body }) => extractLinks(plainText(fromMarkdown(body))));
    for (const title of links.flat()) expect(titles).toContain(title);
    titles.forEach((title, index) => expect(links[index].length + links.flat().filter((item) => item === title).length).toBeGreaterThan(0));
  });
});
