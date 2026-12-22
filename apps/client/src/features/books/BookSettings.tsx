import { exportBookFiles } from '../../app/bookExport';
import { trashBook, type BookData } from '../../app/books';
import { changeBook, report } from '../../app/store';
import { Check } from '../../components/Check';
import { KINDS, type BookKind, type Module } from '../../lib/book/model';
import { formatDateTime } from '../../lib/text';
import { Section } from '../settings/Section';
import { BookFields, CoverFields } from './BookFields';
import { Cover } from './Cover';
import { Choose } from './fields';

const MODULES: Record<Module, string> = {
  board: 'Board with index cards',
  people: 'People',
  world: 'World',
  timeline: 'Timeline',
  sources: 'Sources and citations',
  progress: 'Progress and goals',
};

export function BookSettings({ data }: { data: BookData }) {
  const { book } = data;
  const set = (patch: Partial<typeof book>) => changeBook(book.id, () => patch);
  return (
    <div className="page settings scroll">
      <div className="page-column">
        <Section title="About the book" about="The title and author also fill in the title page, and travel with the finished files.">
          <BookFields value={book} onChange={set} />
        </Section>
        <Section title="Cover" about="The colour is for your shelf. A picture also becomes the cover of the e-book.">
          <div className="cover-edit">
            <Cover book={book} />
            <CoverFields value={book} onChange={set} />
          </div>
        </Section>
        <Section title="Tools" about="Switch on what this book needs. Switching one off hides it and keeps everything in it.">
          {(Object.keys(MODULES) as Module[]).map((module) => (
            <Check
              key={module}
              label={MODULES[module]}
              checked={book.modules.includes(module)}
              onChange={(on) => set({ modules: on ? [...book.modules, module] : book.modules.filter((one) => one !== module) })}
            />
          ))}
        </Section>
        <Section title="Kind of book" about="This decides what its parts are called, such as scenes or sections. Nothing you wrote changes.">
          <Choose<BookKind>
            label="Kind"
            className="choose is-field"
            value={book.kind}
            options={(Object.keys(KINDS) as BookKind[]).map((value) => ({ value, label: KINDS[value].label }))}
            onChange={(kind) => set({ kind })}
          />
        </Section>
        <Section title="Copy of the manuscript" about="Every chapter, page and research note as a Markdown file of its own, in folders like the binder's.">
          <button type="button" className="btn" onClick={() => report(exportBookFiles(book.id))}>
            Export as files
          </button>
        </Section>
        <Section title="Delete" about={`Started ${formatDateTime(book.createdAt)}. A deleted book waits under Books until you bring it back or delete it forever.`}>
          <button type="button" className="btn is-danger" onClick={() => report(trashBook(book.id))}>
            Delete this book
          </button>
        </Section>
      </div>
    </div>
  );
}
