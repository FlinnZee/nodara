import { useState } from 'react';
import { allBookFiles } from '../../app/bookExport';
import { finishFirst, liveNotes, useStore } from '../../app/store';
import { backend, BACKUP_FILE } from '../../lib/backend';
import { exportJson, exportMarkdown, imageFiles } from '../../lib/export';
import { parseMarkdownFile } from '../../lib/markdown';
import { dayKey, messageOf, plural } from '../../lib/text';
import { Section } from './Section';

function exportStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${dayKey(now)} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export function Data() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const damaged = useStore((state) => state.damaged);
  const [busy, setBusy] = useState(false);
  const [backedUp, setBackedUp] = useState('');
  const [exported, setExported] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<{ imported: number; skipped: { name: string; reason: string }[] } | null>(null);
  const live = liveNotes(notes);
  const books = Object.values(useStore((state) => state.books)).filter((book) => book.deletedAt === null);
  const nothing = live.length === 0 && books.length === 0;

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const backUp = () =>
    run(async () => {
      const path = await backend().pickSavePath(`Nodara backup ${dayKey()}.nodara`, BACKUP_FILE);
      if (!path) return;
      if (!(await useStore.getState().flush())) throw new Error('Your last changes could not be saved, so no backup was made.');
      await finishFirst(backend().backupWrite(path));
      setBackedUp(`Backup saved to ${path}`);
    });

  const exportAll = (format: 'markdown' | 'json') =>
    run(async () => {
      const directory = await backend().pickFolder();
      if (!directory) return;
      const root = `Nodara export ${exportStamp()}`;
      const { entries, notes: all } = useStore.getState();
      const shelf = Object.values(all).filter((note) => note.deletedAt === null && note.book && books.some((book) => book.id === note.book!.bookId));
      const images = await imageFiles([...live, ...shelf], Object.values(entries).filter((entry) => books.some((book) => book.id === entry.bookId)));
      const own = format === 'json' ? exportJson(root, live, folders, images) : exportMarkdown(root, live, folders, images);
      const files = [...own, ...allBookFiles(root, images)];
      const written = await finishFirst(backend().exportWrite(directory, files));
      const lost = images.missing ? ` ${plural(images.missing, 'image')} could not be read and stayed out.` : '';
      setExported(`${plural(written, 'file')} written to “${root}” in the folder you chose.${lost}`);
    });

  const importFiles = () =>
    run(async () => {
      const paths = await backend().pickImportFiles();
      if (!paths.length) return;
      const bringIn = async () => {
        const result = await backend().importRead(paths);
        for (const file of result.files) await useStore.getState().createNote(parseMarkdownFile(file.name, file.content));
        setReport({ imported: result.files.length, skipped: result.skipped });
      };
      await finishFirst(bringIn());
    });

  return (
    <>
      {error && <p className="error">{error}</p>}
      <Section
        title="Backup"
        about="One encrypted file with every note, book, image, folder and earlier version. It opens with the password it was made with."
      >
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void backUp()}>
          Save a backup
        </button>
        {backedUp && <p className="quiet">{backedUp}</p>}
        <p className="quiet">To use one, choose “Open a backup” on the first screen of a new Nodara.</p>
      </Section>
      <Section
        title="Export"
        about="Plain files that other apps can read. They are not encrypted, and notes in the trash stay out."
      >
        <div className="button-row">
          <button type="button" className="btn" disabled={busy || nothing} onClick={() => void exportAll('markdown')}>
            Export {plural(live.length, 'note')}
            {books.length > 0 && ` and ${plural(books.length, 'book')}`} as Markdown
          </button>
          <button type="button" className="btn" disabled={busy || nothing} onClick={() => void exportAll('json')}>
            Export as JSON
          </button>
        </div>
        <p className="quiet">{exported || 'Each export goes into a new dated folder, with your images beside it.'}</p>
      </Section>
      <Section
        title="Import"
        about="Markdown or text files, up to 5 MB each. Titles and tags at the top of a file are kept, and [[links]] join up once both notes exist."
      >
        <button type="button" className="btn" disabled={busy} onClick={() => void importFiles()}>
          Choose files
        </button>
        {report && (
          <div>
            <p>{plural(report.imported, 'note')} imported.</p>
            {report.skipped.map((item) => (
              <p key={item.name} className="error">
                Left out {item.name}: {item.reason}
              </p>
            ))}
          </div>
        )}
      </Section>
      {damaged.length > 0 && (
        <Section title="Damaged records" about="Found when the vault was opened.">
          <p>
            {plural(damaged.length, 'record')} could not be decrypted and {damaged.length === 1 ? 'is' : 'are'} not
            shown. The encrypted data is still on disk, unchanged.
          </p>
        </Section>
      )}
    </>
  );
}
