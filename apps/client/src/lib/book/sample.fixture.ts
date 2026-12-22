// A small book for the browser preview and the tests. Release builds never load it.
import { fromMarkdown } from '../markdown';
import { addDays, dayKey } from '../text';
import type { RawRecord } from '../types';
import { itemInfo, KINDS, type Branch, type DraftStatus, type EntryBody, type ItemInfo, type ItemKind, type PageRole, type Section, type Tree } from './model';

const BOOK = 'b-salt';
const DAY = 86_400_000;

interface Piece {
  id: string;
  section: Section;
  kind: ItemKind;
  role?: PageRole;
  title: string;
  body?: string;
  summary?: string;
  notes?: string;
  status?: DraftStatus;
  target?: number;
  links?: string[];
  leftOut?: boolean;
  children?: Omit<Piece, 'section'>[];
}

const PIECES: Piece[] = [
  { id: 'i-title', section: 'front', kind: 'page', role: 'title', title: 'Title page' },
  { id: 'i-copy', section: 'front', kind: 'page', role: 'copyright', title: 'Copyright' },
  { id: 'i-dedication', section: 'front', kind: 'page', role: 'dedication', title: 'Dedication', body: 'For everyone who counts twice.' },
  { id: 'i-contents', section: 'front', kind: 'page', role: 'contents', title: 'Contents' },
  {
    id: 'i-part1',
    section: 'manuscript',
    kind: 'part',
    title: 'Part One: The Gate',
    children: [
      {
        id: 'i-ch1',
        kind: 'chapter',
        title: 'The Inheritance',
        summary: 'Ilsa opens the trunk and finds a debt.',
        status: 'final',
        target: 400,
        links: ['e-ilsa', 'e-anselm'],
        children: [
          {
            id: 'i-s1',
            kind: 'scene',
            title: 'The trunk',
            status: 'final',
            target: 200,
            links: ['e-ilsa'],
            summary: 'The ledger is under the blankets, where nobody put it by accident.',
            body: `The trunk had been her mother's, and her mother's aunt's before that, and it opened the way old things open, with a complaint and then all at once. Ilsa Marren lifted out the blankets first. She counted them because she counted everything, and because the number ought to have been nine.

There were eight. Under them lay the ledger.^[The priory kept a second copy, which is how the difference came to light.]

She read it standing up. The entries ran in two hands, her mother's and one she did not know, and they agreed about everything except the total. *Four hundred and six*, wrote her mother. **Four hundred and sixty**, wrote the other.`,
          },
          {
            id: 'i-s2',
            kind: 'scene',
            title: 'At the door',
            status: 'revised',
            links: ['e-ilsa', 'e-anselm'],
            summary: 'Brother Anselm asks whether she has found it.',
            body: `Brother Anselm had not knocked. He stood in the doorway with rain on his shoulders and the look of a man who has rehearsed.

"You will have found it by now," he said.

"I have found something," said Ilsa. "I would like to be told what it is before I decide whether I have found it."

> The tariff is assessed by weight at the gate, and never by value.

He recited it as others say grace.`,
          },
        ],
      },
      {
        id: 'i-ch2',
        kind: 'chapter',
        title: 'The Tariff',
        summary: 'The caravan is weighed, and the weights are wrong.',
        status: 'revised',
        target: 300,
        links: ['e-gate', 'e-ilsa'],
        body: `The tariff was assessed by weight, never by value [@harrow1911, p. 42]. Everyone at the gate knew this, and everyone at the gate had an opinion about the scales [@oduya2004; @priory1702].

## What was weighed

1. Salt, in blocks and loose
2. Everything that had touched salt
   1. Sacks, wet
   2. Sacks, dry
3. The camels, once, as a joke

| Load | Weight at the gate | True weight |
| --- | --- | --- |
| Salt, blocks | 212 | 198 |
| Salt, loose | 90 | 84 |

The clerk wrote \`212\` and did not look up. See [the survey maps](https://example.org/survey).`,
      },
    ],
  },
  {
    id: 'i-part2',
    section: 'manuscript',
    kind: 'part',
    title: 'Part Two: The Crossing',
    children: [
      {
        id: 'i-ch3',
        kind: 'chapter',
        title: 'The Weighing House',
        summary: 'Ilsa puts the ledger on the counter and waits.',
        notes: 'Needs the tariff detail from the first chapter. Too much weather in the opening.',
        status: 'draft',
        target: 500,
        links: ['e-ilsa', 'e-house'],
        body: `The scales had not been true for a generation, and everyone who used them knew by how much.^[Harrow gives seven parts in a hundred.]

Ilsa set her mother's ledger on the counter and waited for the clerk to finish pretending he had not seen her [@harrow1911, p. 57].

---

By evening the counter was clear, and nobody had said the number aloud.`,
      },
      { id: 'i-ch4', kind: 'chapter', title: 'ලුණු මාවත', summary: 'A letter from the south, in Sinhala.', status: 'idea', links: ['e-road'], body: 'ලුණු මාවත දිගේ ගිය ගමන දවස් නවයකින් අවසන් විය. ඉල්සා සියල්ල දෙවරක් ගණන් කළාය.' },
      { id: 'i-ch5', kind: 'chapter', title: '', status: 'idea' },
    ],
  },
  { id: 'i-bib', section: 'back', kind: 'page', role: 'bibliography', title: 'Bibliography' },
  { id: 'i-ack', section: 'back', kind: 'page', role: 'acknowledgements', title: 'Acknowledgements', body: 'Thanks to the reading room, which stayed open.' },
  { id: 'i-research', section: 'research', kind: 'note', title: 'How far a loaded camel goes', body: 'About 30 km a day on the southern road, less without water.' },
  { id: 'i-cut', section: 'aside', kind: 'scene', title: 'The night watch', body: 'Cut from the second chapter. The joke about the lantern may be worth keeping.' },
];

const ENTRIES: (EntryBody & { id: string })[] = [
  {
    id: 'e-ilsa',
    type: 'entity',
    kind: 'person',
    name: 'Ilsa Marren',
    role: 'Inherits the ledger',
    image: null,
    description: 'Twenty-six. Counts everything twice.',
    background: 'Raised in the caravan. Left it once, for a year, and does not say why.',
    fields: [
      { name: 'Age', value: '26' },
      { name: 'Hand', value: 'Left, which matters at the weighing house' },
    ],
    relations: [
      { to: 'e-anselm', label: 'owes an answer to' },
      { to: 'e-priory', label: 'in debt to' },
    ],
    hue: 'red',
  },
  {
    id: 'e-anselm',
    type: 'entity',
    kind: 'person',
    name: 'Brother Anselm',
    role: 'Keeps the priory’s copy',
    image: null,
    description: 'Honest in the narrow sense.',
    background: '',
    fields: [],
    relations: [{ to: 'e-priory', label: 'belongs to' }],
    hue: 'blue',
  },
  { id: 'e-priory', type: 'entity', kind: 'group', name: 'The priory', role: 'Holds the debt', image: null, description: '', background: '', fields: [], relations: [], hue: 'plum' },
  { id: 'e-gate', type: 'entity', kind: 'place', name: 'The salt gate', role: 'Where loads are weighed', image: null, description: 'Two arches, one bricked up.', background: '', fields: [], relations: [], hue: 'teal' },
  { id: 'e-house', type: 'entity', kind: 'place', name: 'The weighing house', role: 'Where disputes end', image: null, description: '', background: '', fields: [], relations: [], hue: 'orange' },
  { id: 'e-road', type: 'entity', kind: 'place', name: 'The southern road', role: 'Shorter, with less water', image: null, description: '', background: '', fields: [], relations: [], hue: 'green' },
  { id: 'e-rule', type: 'entity', kind: 'rule', name: 'Weight, never value', role: 'How the tariff works', image: null, description: 'The tariff is taken by weight at the gate.', background: '', fields: [], relations: [], hue: 'yellow' },
  { id: 'v-1', type: 'event', title: 'The debt is written down', when: 'Nine years before', description: 'Two hands, two totals.', timeline: 'Before the book', order: 1, who: ['e-anselm'], items: ['i-s2'] },
  { id: 'v-2', type: 'event', title: 'Ilsa opens the trunk', when: 'The first evening', description: '', timeline: 'The crossing', order: 2, who: ['e-ilsa'], items: ['i-s1'] },
  { id: 'v-3', type: 'event', title: 'The caravan is weighed', when: 'The third day', description: 'The scales are out by seven in a hundred.', timeline: 'The crossing', order: 3, who: ['e-ilsa'], items: ['i-ch2'] },
  { id: 'v-4', type: 'event', title: 'The ledger on the counter', when: 'The ninth day', description: '', timeline: 'The crossing', order: 4, who: ['e-ilsa'], items: ['i-ch3'] },
  { id: 'r-harrow', type: 'source', kind: 'book', key: 'harrow1911', authors: 'Harrow, Edith M.', title: 'The Salt Gates: A Survey', container: '', publisher: 'Lantern Press', year: '1911', volume: '', issue: '', pages: '', url: '', doi: '', accessed: '', notes: 'Chapter four has the tariff tables.', files: [] },
  { id: 'r-oduya', type: 'source', kind: 'article', key: 'oduya2004', authors: 'Oduya, Femi; Lindqvist, Karin; Ferro, Aldo', title: 'False weights and fair prices', container: 'Journal of Market History', publisher: '', year: '2004', volume: '12', issue: '3', pages: '201-219', url: '', doi: '10.0000/jmh.2004.12', accessed: '', notes: '', files: [] },
  { id: 'r-priory', type: 'source', kind: 'document', key: 'priory1702', authors: 'Priory of Saint Anne', title: 'Ledger of the southern road', container: '', publisher: '', year: '1702', volume: '', issue: '', pages: '', url: '', doi: '', accessed: '', notes: '', files: [] },
];

/** The book, its documents and its entries, as the vault would return them. */
export function sampleBook(now: number): { books: RawRecord[]; documents: RawRecord[]; entries: RawRecord[] } {
  const tree: Tree = { front: [], manuscript: [], back: [], research: [], aside: [] };
  const documents: RawRecord[] = [];
  const record = (id: string, age: number, payload: unknown): RawRecord => ({ id, revision: 1, createdAt: now - 40 * DAY, updatedAt: now - age, deletedAt: null, payload });
  const plant = (piece: Omit<Piece, 'section'>): Branch => {
    const book: ItemInfo = {
      ...itemInfo(BOOK, piece.kind, piece.role),
      summary: piece.summary ?? '',
      notes: piece.notes ?? '',
      status: piece.status ?? 'draft',
      target: piece.target ?? null,
      links: piece.links ?? [],
      ...(piece.leftOut ? { leftOut: true } : {}),
    };
    documents.push(record(piece.id, documents.length * 3_600_000, { title: piece.title, doc: fromMarkdown(piece.body ?? ''), tags: [], folderId: null, favorite: false, inbox: false, book }));
    return { id: piece.id, children: (piece.children ?? []).map(plant) };
  };
  for (const { section, ...piece } of PIECES) tree[section].push(plant(piece));

  const today = dayKey(new Date(now));
  const growth = [0, 0, 60, 60, 130, 130, 180, 210, 210, 290, 330, 330, 380, 401];
  const totals = Object.fromEntries(growth.map((words, index) => [addDays(today, index - growth.length + 1), words]));
  const sessions = [9, 8, 5, 4, 2, 1].map((days, index) => ({ from: now - days * DAY, to: now - days * DAY + (18 + index * 7) * 60_000, words: 40 + index * 9 }));
  const payload = {
    title: 'The Salt Road',
    subtitle: 'A caravan novel',
    author: 'R. Okafor',
    description: 'A daughter inherits a ledger, a debt and a set of scales that have not been true for a generation.',
    kind: 'novel',
    language: 'en',
    publishing: 'self',
    hue: 'red',
    targetWords: 1500,
    dueDay: addDays(today, 45),
    streaks: true,
    modules: ['board', 'people', 'world', 'timeline', 'sources', 'progress'],
    tree,
    layout: KINDS.novel.layout,
    totals,
    sessions,
  };
  return {
    books: [record(BOOK, 3_600_000, payload)],
    documents,
    entries: ENTRIES.map(({ id, ...entry }) => record(id, DAY, { ...entry, bookId: BOOK })),
  };
}
