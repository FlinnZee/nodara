// An in-memory backend for inspecting the interface in a plain browser during
// development. Nothing here is encrypted or persisted, and release builds never load it.
// Add ?vault=setup or ?vault=locked to the URL to see those screens.
import type { Backend } from './backend';
import { fromMarkdown } from './markdown';
import type { RawRecord, RecordKind } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const FOLDERS = [
  { id: 'f-novel', name: 'The Salt Road', parentId: null },
  { id: 'f-chapters', name: 'Chapters', parentId: 'f-novel' },
  { id: 'f-research', name: 'Research', parentId: null },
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

- [ ] Does the debt come due before or after the crossing?
- [x] Who keeps the ledger: [[Brother Anselm]]
- [ ] Decide the season. Check [[Salt taxes, 1680 to 1720]]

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
- [ ] A history of weights and measures
- [ ] Letters from a caravan clerk`,
  },
];

export function createFixtureBackend(): Backend {
  const mode = new URLSearchParams(location.search).get('vault');
  const now = Date.now();
  let exists = mode !== 'setup';
  let unlocked = exists && mode !== 'locked';
  const tables: Record<RecordKind, Map<string, RawRecord>> = { document: new Map(), folder: new Map() };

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

  let shortcut = { accelerator: 'Ctrl+Alt+Space', registered: true };
  const record = (kind: RecordKind, id: string) => tables[kind].get(id);

  return {
    vaultState: async () => ({ exists, unlocked }),
    vaultCreate: async () => {
      tables.document.clear();
      tables.folder.clear();
      exists = true;
      unlocked = true;
      return 'D3M0-K3YF-0R7H-1SBR-0WS3-R0N1-YN07-R3A1';
    },
    vaultUnlock: async () => void (unlocked = true),
    vaultRecover: async () => void (unlocked = true),
    vaultChangePassword: async () => undefined,
    vaultLock: async () => void (unlocked = false),
    workspaceLoad: async () => ({
      documents: [...tables.document.values()],
      folders: [...tables.folder.values()],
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
    documentTrash: async (id) => {
      const stamp = Date.now();
      const existing = record('document', id);
      if (existing) existing.deletedAt = stamp;
      return stamp;
    },
    documentRestore: async (id) => {
      const existing = record('document', id);
      if (existing) existing.deletedAt = null;
    },
    recordPurge: async (kind, id) => void tables[kind].delete(id),
    exportWrite: async (_directory, files) => files.length,
    importRead: async () => ({ files: [], skipped: [] }),
    textFileSave: async () => undefined,
    captureShortcut: async () => shortcut,
    captureShortcutSet: async (accelerator) => (shortcut = { accelerator, registered: accelerator !== '' }),
    pickFolder: async () => null,
    pickImportFiles: async () => [],
    pickSavePath: async () => null,
    confirm: async (message) => window.confirm(message),
    onQuickCapture: async () => () => undefined,
    onClose: async () => undefined,
    showWindow: async () => undefined,
  };
}
