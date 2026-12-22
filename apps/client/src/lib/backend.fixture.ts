// An in-memory backend for inspecting the interface in a plain browser during
// development. Nothing here is encrypted or persisted, and release builds never load it.
// Add ?vault=setup or ?vault=locked to the URL to see those screens, or ?update to be offered one.
import type { Backend } from './backend';
import { sampleBook } from './book/sample.fixture';
import { fromMarkdown } from './markdown';
import { dayKey } from './text';
import type { RawRecord, RecordKind } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const FOLDERS = [
  { id: 'f-novel', name: 'The Salt Road', parentId: null, colour: 'red' },
  { id: 'f-chapters', name: 'Chapters', parentId: 'f-novel', colour: 'orange' },
  { id: 'f-research', name: 'Research', parentId: null, colour: 'blue' },
  { id: 'f-trips', name: 'Trips', parentId: null, colour: 'teal' },
  { id: 'f-camera', name: 'Camera', parentId: null, colour: 'yellow' },
  { id: 'f-kitchen', name: 'Kitchen', parentId: null, colour: 'green' },
];

interface Sample {
  title: string;
  body: string;
  tags: string[];
  folderId: string | null;
  favorite?: boolean;
  inbox?: boolean;
  age: number;
}

const dayFromNow = (days: number) => dayKey(new Date(Date.now() + days * DAY));

const NOTES: Sample[] = [
  {
    title: 'The Salt Road',
    folderId: 'f-novel',
    tags: ['novel', 'outline'],
    favorite: true,
    age: 40 * 60_000,
    body: `A caravan novel in three parts. Working title only.

## Spine

Ilsa inherits her mother's place in the caravan and a debt she did not know about. See [[Ilsa Marren]] and [[Caravan routes of the Tarim basin]].

## Open questions

- [ ] Does the debt come due before or after the crossing? @${dayFromNow(0)}
- [x] Who keeps the ledger: [[Brother Anselm]]
- [ ] Decide the season. Check [[Salt taxes, 1680 to 1720]] @${dayFromNow(3)}

Current draft: [[Chapter 3: The Weighing House]].`,
  },
  {
    title: 'Chapter 3: The Weighing House',
    folderId: 'f-chapters',
    tags: ['novel', 'draft'],
    age: 2 * HOUR,
    body: `The scales had not been true for a generation, and everyone who used them knew by how much.

[[Ilsa Marren]] set her mother's ledger on the counter and waited for the clerk to finish pretending he had not seen her.

> Rewrite the opening. Too much weather.

Needs the tariff detail from [[Salt taxes, 1680 to 1720]].`,
  },
  {
    title: 'Ilsa Marren',
    folderId: 'f-novel',
    tags: ['character'],
    age: 26 * HOUR,
    body: `Twenty-six. Counts everything twice. Left-handed, which matters in [[Chapter 3: The Weighing House]].

Owes [[Brother Anselm]] an answer she has been avoiding since the funeral.`,
  },
  {
    title: 'Brother Anselm',
    folderId: 'f-novel',
    tags: ['character'],
    age: 3 * DAY,
    body: `Keeps the caravan ledger for the priory. Honest in the narrow sense. Appears first in [[The Salt Road]] part one.`,
  },
  {
    title: 'Salt taxes, 1680 to 1720',
    folderId: 'f-research',
    tags: ['research', 'history'],
    age: 4 * DAY,
    body: `Notes from the reading room.

1. The tariff was assessed by weight at the gate, not by value.
2. Exemptions were sold yearly and often resold.
3. Disputes went to the weighing house, never to a court.

Source to find again: the customs register cited in [[Caravan routes of the Tarim basin]].`,
  },
  {
    title: 'Caravan routes of the Tarim basin',
    folderId: 'f-research',
    tags: ['research', 'geography'],
    age: 6 * DAY,
    body: `Two routes skirt the desert, north and south. The southern one is shorter and has less water.

A loaded camel covers about 30 km a day. That fixes the calendar for [[The Salt Road]].`,
  },
  {
    title: 'Overheard on the tram',
    folderId: null,
    tags: ['dialogue'],
    inbox: true,
    age: 5 * HOUR,
    body: `"I'm not saying he lied. I'm saying he was accurate in a misleading direction."`,
  },
  {
    title: '',
    folderId: null,
    tags: [],
    inbox: true,
    age: 2 * DAY,
    body: `Check whether the library has the 1911 survey maps on microfilm or only the index.`,
  },
  {
    title: 'Reading list',
    folderId: null,
    tags: ['reading'],
    age: 9 * DAY,
    body: `- [x] The Silk Roads, part two
- [ ] A history of weights and measures @${dayFromNow(-2)}
- [ ] Letters from a caravan clerk`,
  },
  {
    title: 'Two weeks north',
    folderId: 'f-trips',
    tags: ['trip'],
    age: 7 * HOUR,
    body: `By train to the coast, then the overnight boat. Stops: [[Bergen]], [[Lofoten]] and [[Tromso]]. See [[Packing list]] and [[Ferry times]].

- [ ] Book the cabin @${dayFromNow(1)}
- [ ] Renew the passport @${dayFromNow(9)}`,
  },
  {
    title: 'Bergen',
    folderId: 'f-trips',
    tags: ['trip', 'place'],
    age: 2 * DAY,
    body: `Two nights. The fish market closes early in winter. Next stop after [[Ferry times]] is [[Lofoten]].`,
  },
  {
    title: 'Lofoten',
    folderId: 'f-trips',
    tags: ['trip', 'place'],
    age: 3 * DAY,
    body: `Red huts on stilts. Walk to Reine if the wind drops. Light is best before noon: [[Winter light]].`,
  },
  {
    title: 'Tromso',
    folderId: 'f-trips',
    tags: ['trip', 'place'],
    age: 5 * DAY,
    body: `Three nights. Dark by two in the afternoon, so plan around [[Winter light]].`,
  },
  {
    title: 'Packing list',
    folderId: 'f-trips',
    tags: ['trip'],
    age: DAY,
    body: `- [x] Wool layers
- [x] Headlamp
- [ ] Spare battery for the camera, see [[Winter light]]`,
  },
  {
    title: 'Ferry times',
    folderId: 'f-trips',
    tags: ['trip'],
    age: 4 * DAY,
    body: `The night boat leaves at 20:30 and reaches [[Bergen]] at 08:00.`,
  },
  {
    title: 'Winter light',
    folderId: 'f-camera',
    tags: ['photography'],
    age: 5 * DAY,
    body: `Low sun all day. Meter for the snow, then open up by a stop and a half. More in [[Exposure notes]].`,
  },
  {
    title: 'Exposure notes',
    folderId: 'f-camera',
    tags: ['photography'],
    age: 8 * DAY,
    body: `Bracket when unsure. Compare with [[Lens tests]].`,
  },
  {
    title: 'Lens tests',
    folderId: 'f-camera',
    tags: ['photography'],
    age: 11 * DAY,
    body: `The 35 mm is sharp from f/2.8. The old 85 mm flares, which suits [[Winter light]].`,
  },
  {
    title: 'Glossary of the salt trade',
    folderId: 'f-research',
    tags: ['research'],
    age: 7 * DAY,
    body: `Terms used in [[Salt taxes, 1680 to 1720]] and [[Chapter 3: The Weighing House]].`,
  },
  {
    title: 'Chapter 1: The Inheritance',
    folderId: 'f-chapters',
    tags: ['novel', 'draft'],
    age: 2 * DAY,
    body: `[[Ilsa Marren]] opens the trunk. [[Brother Anselm]] watches from the door.`,
  },
  {
    title: 'Chapter 2: The Gate',
    folderId: 'f-chapters',
    tags: ['novel', 'draft'],
    age: DAY,
    body: `The tariff scene. Uses [[Salt taxes, 1680 to 1720]]. Leads into [[Chapter 3: The Weighing House]].`,
  },
  {
    title: 'Bread, second attempt',
    folderId: 'f-kitchen',
    tags: ['recipe'],
    age: 10 * DAY,
    body: `Hydration 72 percent. Longer proof than [[Rye starter]] suggests.`,
  },
  {
    title: 'Rye starter',
    folderId: 'f-kitchen',
    tags: ['recipe'],
    age: 12 * DAY,
    body: `Feed at noon. Ready for [[Bread, second attempt]] after eight hours.`,
  },
];

export function createFixtureBackend(): Backend {
  const mode = new URLSearchParams(location.search).get('vault');
  const now = Date.now();
  let exists = mode !== 'setup';
  let unlocked = exists && mode !== 'locked';
  const tables: Record<RecordKind, Map<string, RawRecord>> = {
    document: new Map(),
    folder: new Map(),
    book: new Map(),
    entry: new Map(),
  };

  for (const folder of FOLDERS) {
    const { id, ...payload } = folder;
    tables.folder.set(id, { id, revision: 1, createdAt: now - 30 * DAY, updatedAt: now - 30 * DAY, deletedAt: null, payload });
  }
  NOTES.forEach((sample, index) => {
    const { body, age, ...rest } = sample;
    const payload = { favorite: false, inbox: false, ...rest, doc: fromMarkdown(body) };
    const id = `n-${index + 1}`;
    tables.document.set(id, { id, revision: 1, createdAt: now - age - 3 * DAY, updatedAt: now - age, deletedAt: null, payload });
  });

  const sample = sampleBook(now);
  for (const item of sample.books) tables.book.set(item.id, item);
  for (const item of sample.documents) tables.document.set(item.id, item);
  for (const item of sample.entries) tables.entry.set(item.id, item);

  const images = new Map<string, { type: string; bytes: Uint8Array }>();
  const versions = new Map<string, { savedAt: number; payload: unknown }[]>();
  const chapter = tables.document.get('n-2');
  if (chapter) {
    const earlier = (hours: number, body: string) => ({
      savedAt: now - hours * HOUR,
      payload: { ...(chapter.payload as object), doc: fromMarkdown(body) },
    });
    versions.set('n-2', [
      earlier(5, 'It had rained for nine days. The scales had not been true for a generation.\n\n[[Ilsa Marren]] set the ledger on the counter and waited.\n\n> Rewrite the opening. Too much weather.'),
      earlier(29, 'It had rained for nine days and the road was a river.\n\n[[Ilsa Marren]] waited.'),
    ]);
  }

  let shortcut = { accelerator: 'Ctrl+Alt+Space', registered: true };
  const record = (kind: RecordKind, id: string) => tables[kind].get(id);

  return {
    vaultState: async () => ({ exists, unlocked, replaceable: false }),
    vaultCreate: async () => {
      for (const table of Object.values(tables)) table.clear();
      exists = true;
      unlocked = true;
      return 'D3M0-K3YF-0R7H-1SBR-0WS3-R0N1-YN07-R3A1';
    },
    // Any password opens the preview except this one, which shows what a wrong one does.
    vaultUnlock: async (password) => {
      if (password === 'wrong password') throw 'That password is not correct.';
      unlocked = true;
    },
    vaultRecover: async () => void (unlocked = true),
    vaultChangePassword: async () => undefined,
    vaultLock: async () => void (unlocked = false),
    workspaceLoad: async () => ({
      documents: [...tables.document.values()],
      folders: [...tables.folder.values()],
      books: [...tables.book.values()],
      entries: [...tables.entry.values()],
      damaged: [],
    }),
    recordSave: async (kind, id, payload, touch) => {
      const stamp = Date.now();
      const existing = record(kind, id);
      const next: RawRecord = {
        id,
        revision: (existing?.revision ?? 0) + 1,
        createdAt: existing?.createdAt ?? stamp,
        updatedAt: touch || !existing ? stamp : existing.updatedAt,
        deletedAt: existing?.deletedAt ?? null,
        payload,
      };
      tables[kind].set(id, next);
      return { revision: next.revision, createdAt: next.createdAt, updatedAt: next.updatedAt };
    },
    recordTrash: async (kind, id) => {
      const stamp = Date.now();
      const existing = record(kind, id);
      if (existing) existing.deletedAt = stamp;
      return stamp;
    },
    recordRestore: async (kind, id) => {
      const existing = record(kind, id);
      if (existing) existing.deletedAt = null;
    },
    folderPurge: async (id) => void tables.folder.delete(id),
    recordsPurge: async ({ documents = [], books = [], entries = [] }) => {
      for (const id of documents) {
        tables.document.delete(id);
        versions.delete(id);
      }
      for (const id of books) tables.book.delete(id);
      for (const id of entries) tables.entry.delete(id);
      const shown = [tables.document, tables.book, tables.entry].map((table) => [...table.values()]);
      const kept = JSON.stringify([shown, [...versions.values()]]);
      for (const id of images.keys()) if (!kept.includes(id)) images.delete(id);
    },
    versionList: async (id) => versions.get(id) ?? [],
    versionSnapshot: async (id) => {
      const existing = record('document', id);
      if (existing) versions.set(id, [{ savedAt: existing.updatedAt, payload: existing.payload }, ...(versions.get(id) ?? [])]);
    },
    attachmentSave: async (id, type, bytes) => void images.set(id, { type, bytes }),
    attachmentLoad: async (id) => {
      const image = images.get(id);
      if (!image) throw new Error('This image is not in the vault.');
      return image;
    },
    backupWrite: async () => undefined,
    backupRestore: async () => void (exists = true),
    exportWrite: async (_directory, files) => files.length,
    importRead: async () => ({ files: [], skipped: [] }),
    textFileSave: async () => undefined,
    bookFileSave: async () => undefined,
    bookPdf: async () => {
      throw new Error('Only the desktop app can print to PDF.');
    },
    captureShortcut: async () => shortcut,
    captureShortcutSet: async (accelerator) => (shortcut = { accelerator, registered: accelerator !== '' }),
    updateCheck: async () => (new URLSearchParams(location.search).has('update') ? { version: '9.9.9', notes: 'What is new would stand here.' } : null),
    updateDownload: async () => undefined,
    updateInstall: async () => {
      throw new Error('Only the desktop app can install an update.');
    },
    pickFolder: async () => null,
    pickImportFiles: async () => [],
    pickBackupFile: async () => null,
    pickSavePath: async () => null,
    confirm: async (message) => window.confirm(message),
    onQuickCapture: async () => () => undefined,
    onClose: async () => undefined,
    showWindow: async () => undefined,
    minimizeWindow: async () => undefined,
    toggleMaximizeWindow: async () => undefined,
    closeWindow: async () => undefined,
    onMaximized: async () => () => undefined,
  };
}
