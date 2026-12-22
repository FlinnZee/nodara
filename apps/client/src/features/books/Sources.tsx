import { useEffect, useMemo, useState } from 'react';
import { addEntry, attempt, changeSourceKey, deleteEntry, openBook, updateEntry, type BookData } from '../../app/books';
import { changeBook, report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { backend } from '../../lib/backend';
import { keyFor, MARKS, parseCitation, reference, SOURCE_KIND } from '../../lib/book/cite';
import { newSource, type CitationStyle, type Entry, type Source, type SourceKind } from '../../lib/book/model';
import { imageId, imageSource, IMAGE_TYPES } from '../../lib/images';
import { dayKey, newId, plural } from '../../lib/text';
import { ChooseField, pickFiles, TextField } from './fields';
import { namesOf } from './labels';

export const STYLES: { value: CitationStyle; label: string }[] = [
  { value: 'apa', label: 'APA' },
  { value: 'mla', label: 'MLA' },
  { value: 'chicago', label: 'Chicago' },
  { value: 'ieee', label: 'IEEE' },
];

const PDF = 'application/pdf';

type TextKey = 'container' | 'publisher' | 'year' | 'volume' | 'issue' | 'pages' | 'url' | 'doi' | 'accessed';
const LABEL: Record<TextKey, string> = {
  container: 'Published in',
  publisher: 'Publisher',
  year: 'Year',
  volume: 'Volume',
  issue: 'Issue',
  pages: 'Pages',
  url: 'Web address',
  doi: 'DOI',
  accessed: 'Read on',
};
/** What each kind of source needs. The rest stays out of the way, and out of the reference. */
const FIELDS: Record<SourceKind, TextKey[]> = {
  book: ['publisher', 'year', 'volume', 'doi', 'url'],
  chapter: ['container', 'publisher', 'year', 'pages', 'doi', 'url'],
  article: ['container', 'year', 'volume', 'issue', 'pages', 'doi', 'url'],
  website: ['container', 'year', 'url', 'accessed'],
  interview: ['container', 'year', 'url'],
  document: ['container', 'publisher', 'year', 'pages', 'url'],
};
const CONTAINER: Record<SourceKind, string> = {
  book: 'Published in',
  chapter: 'In the book',
  article: 'Journal',
  website: 'Website',
  interview: 'Where, or with whom',
  document: 'Archive or collection',
};

/** A reference as it will be printed. */
export function Reference({ source, style }: { source: Source; style: CitationStyle }) {
  return (
    <>
      {reference(source, style).map((part, index) =>
        part.marks?.some((mark) => mark.type === 'italic') ? <em key={index}>{part.text}</em> : <span key={index}>{part.text}</span>,
      )}
    </>
  );
}

export function Sources({ data }: { data: BookData }) {
  const { book, sources } = data;
  const wanted = useStore((state) => state.selectedId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (wanted && sources.some((source) => source.id === wanted)) setOpenId(wanted);
    // Only when somebody arrives from elsewhere; later clicks in the list win.
  }, [wanted]);
  const { names } = useMemo(() => namesOf(data), [data]);
  const cited = useMemo(() => {
    const places = new Map<string, string[]>();
    for (const item of Object.values(data.items)) {
      const keys = new Set([...item.text.matchAll(MARKS)].flatMap((match) => (match[1] ? parseCitation(match[1]).map((one) => one.key.toLowerCase()) : [])));
      for (const key of keys) places.set(key, [...(places.get(key) ?? []), item.id]);
    }
    return places;
  }, [data.items]);

  const add = async () => {
    const made = await addEntry<Source>(book.id, newSource(keyFor(newSource(''), sources.map((source) => source.key))));
    setOpenId(made.id);
  };
  if (sources.length === 0) {
    return (
      <div className="book-blank">
        <p>
          Add the books, articles, sites and documents you draw on. Type <code>[@</code> in a chapter to cite one, and the bibliography writes itself in the style you choose.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => report(add())}>
          <Icon name="plus" size={15} />
          Add the first source
        </button>
      </div>
    );
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = [...sources]
    .filter((source) => words.every((word) => `${source.key} ${source.authors} ${source.title} ${source.container} ${source.year}`.toLowerCase().includes(word)))
    .sort((a, b) => (a.authors || a.title).localeCompare(b.authors || b.title));
  const source = sources.find((one) => one.id === openId) ?? found[0] ?? sources[0];

  return (
    <div className="split">
      <aside className="split-list scroll" aria-label="Sources">
        <div className="split-head">
          <input type="search" className="input" aria-label="Find a source" placeholder="Find a source" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="button" className="btn" onClick={() => report(add())}>
            <Icon name="plus" size={15} />
            Add
          </button>
        </div>
        {found.map((one) => (
          <button key={one.id} type="button" className="split-row is-source" aria-current={one.id === source.id ? 'true' : undefined} onClick={() => setOpenId(one.id)}>
            <span>
              <strong>{one.title || 'No title'}</strong>
              <span>{[one.authors.split(',')[0], one.year].filter(Boolean).join(', ')}</span>
            </span>
            {cited.has(one.key.toLowerCase()) && <span className="line-count">{cited.get(one.key.toLowerCase())!.length}</span>}
          </button>
        ))}
        {found.length === 0 && <p className="quiet">No source matches.</p>}
      </aside>
      <SourcePage key={source.id} data={data} source={source} names={names} citedIn={cited.get(source.key.toLowerCase()) ?? []} />
    </div>
  );
}

function SourcePage({ data, source, names, citedIn }: { data: BookData; source: Entry<Source>; names: Record<string, string>; citedIn: string[] }) {
  const { book } = data;
  const set = (patch: Partial<Source>) => updateEntry<Source>(source.id, patch);
  const [key, setKey] = useState(source.key);
  const [error, setError] = useState('');
  const [viewing, setViewing] = useState<{ url: string; name: string; type: string } | null>(null);
  useEffect(() => () => void (viewing && URL.revokeObjectURL(viewing.url)), [viewing]);
  useEffect(() => setKey(source.key), [source.key]);

  /** A source nobody has cited yet gets its key from the author and year, until somebody picks one. */
  const describe = (patch: Partial<Source>) => {
    const next = { ...source, ...patch };
    const others = data.sources.filter((one) => one.id !== source.id).map((one) => one.key);
    const automatic = citedIn.length === 0 && (source.key === keyFor(source, others) || /^source[a-z]*$/.test(source.key));
    set(automatic ? { ...patch, key: keyFor(next, others) } : patch);
  };
  const rename = () => {
    const wanted = key.trim().replace(/[\s,;[\]@]+/g, '');
    if (!wanted || wanted === source.key) return setKey(source.key);
    if (data.sources.some((one) => one.id !== source.id && one.key.toLowerCase() === wanted.toLowerCase())) {
      setError(`Another source is already called ${wanted}.`);
      return setKey(source.key);
    }
    setError('');
    changeSourceKey(data, source, wanted);
  };
  const attach = () =>
    pickFiles([...IMAGE_TYPES, PDF], true, async (files) => {
      const added: Source['files'] = [];
      let failure = '';
      for (const file of files) {
        const id = newId();
        failure ||= await attempt(
          file.arrayBuffer().then(async (bytes) => {
            await backend().attachmentSave(id, file.type, new Uint8Array(bytes));
            added.push({ ref: imageSource(id), name: file.name, type: file.type });
          }),
        );
      }
      setError(failure);
      const now = useStore.getState().entries[source.id];
      if (added.length && now?.type === 'source') set({ files: [...now.files, ...added] });
    });
  const view = async (file: Source['files'][number]) => {
    const { bytes, type } = await backend().attachmentLoad(imageId(file.ref)!);
    setViewing({ url: URL.createObjectURL(new Blob([bytes as BlobPart], { type })), name: file.name, type });
  };
  const saveCopy = async (file: Source['files'][number]) => {
    const extension = /\.(\w+)$/.exec(file.name)?.[1] ?? 'bin';
    const path = await backend().pickSavePath(file.name, { name: file.type === PDF ? 'PDF' : 'Picture', extensions: [extension] });
    if (!path) return;
    await backend().bookFileSave(path, (await backend().attachmentLoad(imageId(file.ref)!)).bytes);
    useStore.getState().showToast({ message: `Saved to ${path}` });
  };

  return (
    <div className="split-page scroll">
      <div className="reference-box">
        <Segmented<CitationStyle> label="Citation style" value={book.citation} options={STYLES} onChange={(citation) => changeBook(book.id, () => ({ citation }))} />
        <p>
          <Reference source={source} style={book.citation} />
        </p>
      </div>
      <div className="fields">
        <ChooseField label="Kind" value={source.kind} options={(Object.keys(SOURCE_KIND) as SourceKind[]).map((value) => ({ value, label: SOURCE_KIND[value] }))} onChange={(kind) => set({ kind })} />
        <label className="field">
          <span>Key</span>
          <input
            className="input is-mono"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            onBlur={rename}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          <small>
            Cite it as <code>[@{source.key}]</code> or <code>[@{source.key}, p. 12]</code>
          </small>
        </label>
        <TextField wide label="Title" autoFocus={!source.title} value={source.title} onChange={(title) => describe({ title })} />
        <TextField wide label="Authors" placeholder="Surname, First name; Surname, First name" hint="An organisation is written as it is, without a comma." value={source.authors} onChange={(authors) => describe({ authors })} />
        {FIELDS[source.kind].map((name) =>
          name === 'accessed' ? (
            <label key={name} className="field">
              <span>{LABEL[name]}</span>
              <input className="input" type="date" max={dayKey()} value={source.accessed} onChange={(event) => set({ accessed: event.target.value })} />
            </label>
          ) : (
            <TextField
              key={name}
              wide={name === 'container' || name === 'url'}
              label={name === 'container' ? CONTAINER[source.kind] : LABEL[name]}
              value={source[name]}
              onChange={(value) => (name === 'year' ? describe({ year: value }) : set({ [name]: value }))}
            />
          ),
        )}
        <TextField wide long label="Notes and quotations" value={source.notes} onChange={(notes) => set({ notes })} />
      </div>
      <section>
        <h2>Files</h2>
        <ul className="files">
          {source.files.map((file) => (
            <li key={file.ref}>
              <button type="button" className="file-open" onClick={() => report(view(file))}>
                <Icon name={file.type === PDF ? 'file' : 'image'} size={16} />
                {file.name}
              </button>
              <button type="button" className="text-btn" onClick={() => report(saveCopy(file))}>
                Save a copy
              </button>
              <button type="button" className="icon-btn" title="Remove" aria-label={`Remove ${file.name}`} onClick={() => set({ files: source.files.filter((one) => one.ref !== file.ref) })}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="add-btn" onClick={attach}>
          <Icon name="plus" size={13} />
          Add a PDF or picture
        </button>
        {error && <p className="error">{error}</p>}
      </section>
      <section>
        <h2>Cited in</h2>
        {citedIn.length === 0 ? (
          <p className="quiet">Not cited yet.</p>
        ) : (
          <ul className="plain-list">
            {citedIn.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => openBook(book.id, 'write', id)}>
                  {names[id]}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <button
        type="button"
        className="btn is-danger"
        onClick={() => report(deleteEntry(source.id, source.title || source.key))}
        title={citedIn.length ? `Cited in ${plural(citedIn.length, 'place')}` : undefined}
      >
        Delete this source
      </button>
      {viewing && (
        <div
          className="overlay is-viewer"
          onMouseDown={(event) => event.target === event.currentTarget && setViewing(null)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            setViewing(null);
          }}
        >
          <div className="dialog viewer" role="dialog" aria-modal="true" aria-label={viewing.name}>
            <header>
              <strong>{viewing.name}</strong>
              <button type="button" className="icon-btn" aria-label="Close" autoFocus onClick={() => setViewing(null)}>
                <Icon name="close" />
              </button>
            </header>
            {viewing.type === PDF ? <iframe src={viewing.url} title={viewing.name} /> : <img src={viewing.url} alt={viewing.name} />}
          </div>
        </div>
      )}
    </div>
  );
}
