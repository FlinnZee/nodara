import { backend } from './backend';
import type { Entry } from './book/model';
import { imageId, imagesIn } from './images';
import { noteToMarkdownFile, safeFileName, toMarkdown } from './markdown';
import { displayTitle } from './text';
import type { ExportFile, Folder, Note } from './types';

export interface ExportImages {
  /** File name of each image, by id. */
  names: Map<string, string>;
  missing: number;
}

const EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** Names a file for every image the notes use, and for every picture and file kept in a book. */
export async function imageFiles(notes: Note[], entries: Entry[] = []): Promise<ExportImages> {
  const names = new Map<string, string>();
  let missing = 0;
  for (const id of new Set([...notes.flatMap((note) => imagesIn(note.doc)), ...entries.flatMap(filesOf)])) {
    try {
      const { type } = await backend().attachmentLoad(id);
      names.set(id, `${id}.${EXTENSION[type] ?? 'bin'}`);
    } catch {
      missing += 1;
    }
  }
  return { names, missing };
}

/** What a person, a source or a draft in a book keeps in the vault. */
function filesOf(entry: Entry): string[] {
  if (entry.type === 'draft') return imagesIn(entry.doc);
  const refs = entry.type === 'entity' ? [entry.image] : entry.type === 'source' ? entry.files.map((file) => file.ref) : [];
  return refs.flatMap((ref) => (ref && imageId(ref)) || []);
}

export const attachments = (root: string, images: ExportImages): ExportFile[] =>
  [...images.names].map(([id, name]) => ({ path: `${root}/images/${name}`, attachment: id }));

function folderPath(folder: Folder | undefined, folders: Folder[]): string[] {
  if (!folder) return [];
  const parent = folders.find((item) => item.id === folder.parentId);
  return [...folderPath(parent, folders), safeFileName(folder.name)];
}

/** One Markdown file per note, in directories that follow the folders. */
export function exportMarkdown(root: string, notes: Note[], folders: Folder[], images: ExportImages): ExportFile[] {
  const used = new Set<string>();
  const files = notes.map((note): ExportFile => {
    const parts = folderPath(
      folders.find((item) => item.id === note.folderId),
      folders,
    );
    const base = safeFileName(displayTitle(note));
    const key = (name: string) => [...parts, name].join('/').toLowerCase();
    let name = base;
    for (let copy = 2; used.has(key(name)); copy += 1) name = `${base} (${copy})`;
    used.add(key(name));
    const up = '../'.repeat(parts.length);
    const content = noteToMarkdownFile(note).replace(/\]\(nodara-image:([\w-]+)/g, (whole, id: string) => {
      const file = images.names.get(id);
      return file ? `](${up}images/${file}` : whole;
    });
    return { path: `${[root, ...parts, name].join('/')}.md`, content };
  });
  return [...files, ...attachments(root, images)];
}

/** Every field of every note in one file, with the images beside it. */
export function exportJson(root: string, notes: Note[], folders: Folder[], images: ExportImages): ExportFile[] {
  const payload = {
    format: 'nodara-export',
    version: 2,
    exportedAt: new Date().toISOString(),
    folders: folders.map(({ id, name, parentId, colour }) => ({ id, name, parentId, colour })),
    images: [...images.names].map(([id, name]) => ({ id, file: `images/${name}` })),
    notes: notes.map(({ text: _text, deletedAt: _deletedAt, ...note }) => ({ ...note, markdown: toMarkdown(note.doc) })),
  };
  return [
    { path: `${root}/nodara-export.json`, content: JSON.stringify(payload, null, 2) },
    ...attachments(root, images),
  ];
}
