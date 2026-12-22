import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { openBook, type BookData } from '../../app/books';
import { changeBook, finishFirst } from '../../app/store';
import { Check } from '../../components/Check';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { backend } from '../../lib/backend';
import { checkBook } from '../../lib/book/check';
import { compile, wordsFor, type Compiled } from '../../lib/book/compile';
import { FONTS, PAGE_SIZES } from '../../lib/book/docx';
import { FORMATS, loadBookImages, makeBook, type Format } from '../../lib/book/make';
import { displayBook, type Book, type BookFont, type Layout, type PageSize } from '../../lib/book/model';
import { printHtml } from '../../lib/book/print';
import { imageUrl } from '../../lib/images';
import { safeFileName } from '../../lib/markdown';
import { messageOf, plural } from '../../lib/text';
import { ChooseField, NumberField, TextField } from './fields';
import { STYLES } from './Sources';

type Preview = 'read' | 'pages';

/** Turns the manuscript into a finished book. Nothing here changes what was written. */
export function Publish({ data }: { data: BookData }) {
  const { book } = data;
  const [preview, setPreview] = useState<Preview>('read');
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Format | null>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  // A long book takes a moment to put together; typing in a setting must not wait for it.
  const settled = useDeferredValue(data);
  const compiled = useMemo(() => compile(settled.book, settled.items, settled.sources), [settled]);
  const findings = useMemo(() => checkBook(settled.book, settled.items, settled.sources, compiled, missing), [settled, compiled, missing]);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const finding of findings) counts[finding.level] += 1;

  const images = useMemo(() => JSON.stringify(compiled).match(/nodara-image:[\w-]+/g)?.sort().join() ?? '', [compiled]);
  useEffect(() => {
    let gone = false;
    void loadBookImages(compiled).then((found) => !gone && setMissing(found.missing));
    return () => {
      gone = true;
    };
    // The pictures are read again only when others are shown.
  }, [images]);

  const save = async (format: Format) => {
    setBusy(format);
    setError('');
    setSaved('');
    try {
      const made = await makeBook(format, compiled, book.layout);
      const kind = made.extension === 'zip' ? { name: 'Zip folder', extensions: ['zip'] } : FORMATS[format].file;
      const path = await backend().pickSavePath(`${safeFileName(displayBook(book))}.${made.extension}`, kind);
      if (!path) return;
      await finishFirst(backend().bookFileSave(path, made.bytes));
      setSaved(`Saved to ${path}`);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="publish">
      <LayoutSettings book={book} />
      <div className="publish-view">
        <div className="book-tools">
          <Segmented<Preview>
            label="Preview"
            value={preview}
            onChange={setPreview}
            options={[
              { value: 'read', label: 'Reading' },
              { value: 'pages', label: 'Printed pages' },
            ]}
          />
        </div>
        {preview === 'read' ? <Reading compiled={compiled} layout={settled.book.layout} /> : <Pages compiled={compiled} layout={settled.book.layout} />}
      </div>
      <aside className="publish-side scroll" aria-label="Make the book">
        <section>
          <h2>Make the book</h2>
          <ul className="formats">
            {(Object.keys(FORMATS) as Format[]).map((format) => (
              <li key={format}>
                <button type="button" disabled={busy !== null} onClick={() => void save(format)}>
                  <strong>{busy === format ? 'Making it' : FORMATS[format].label}</strong>
                  <span>{FORMATS[format].about}</span>
                </button>
              </li>
            ))}
          </ul>
          {saved && <p className="saved">{saved}</p>}
          {error && <p className="error">{error}</p>}
          <p className="quiet">In Word, right-click the contents and choose Update Field to fill in its page numbers. The files are not encrypted.</p>
        </section>
        <section>
          <h2>{counts.error ? `${plural(counts.error, 'problem')} to fix` : counts.warning ? `${plural(counts.warning, 'thing')} to look at` : 'Ready'}</h2>
          {findings.length === 0 && <p className="quiet">Nothing is missing.</p>}
          <ul className="findings">
            {findings.map((finding) => (
              <li key={finding.text} className={`is-${finding.level}`}>
                {finding.itemId ? (
                  <button type="button" onClick={() => openBook(book.id, 'write', finding.itemId)}>
                    {finding.text}
                  </button>
                ) : (
                  finding.text
                )}
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function LayoutSettings({ book }: { book: Book }) {
  const { layout } = book;
  const set = (patch: Partial<Layout>) => changeBook(book.id, (now) => ({ layout: { ...now.layout, ...patch } }));
  const margin = (side: keyof Layout['margins'], label: string) => (
    <NumberField required label={label} unit="mm" min={0} max={80} value={layout.margins[side]} onChange={(value) => set({ margins: { ...layout.margins, [side]: value! } })} />
  );
  return (
    <aside className="publish-settings scroll" aria-label="Look of the book">
      <section>
        <h2>Page</h2>
        <div className="fields is-narrow">
          <ChooseField label="Size" value={layout.page} options={(Object.keys(PAGE_SIZES) as PageSize[]).map((value) => ({ value, label: PAGE_SIZES[value].label }))} onChange={(page) => set({ page })} />
          {margin('top', 'Top')}
          {margin('bottom', 'Bottom')}
          {margin('inner', 'At the spine')}
          {margin('outer', 'Outside')}
        </div>
      </section>
      <section>
        <h2>Text</h2>
        <div className="fields is-narrow">
          <ChooseField label="Typeface" value={layout.font} options={(Object.keys(FONTS) as BookFont[]).map((value) => ({ value, label: FONTS[value].label }))} onChange={(font) => set({ font })} />
          <NumberField required label="Size" unit="pt" min={6} max={24} step={0.5} value={layout.size} onChange={(size) => set({ size: size! })} />
          <NumberField required label="Line spacing" min={1} max={2.5} step={0.05} value={layout.leading} onChange={(leading) => set({ leading: leading! })} />
          <ChooseField
            label="Paragraphs"
            value={layout.paragraphs}
            options={[
              { value: 'indented', label: 'First line indented' },
              { value: 'spaced', label: 'Space between' },
            ]}
            onChange={(paragraphs) => set({ paragraphs })}
          />
        </div>
        <Check label="Even right edge" checked={layout.justify} onChange={(justify) => set({ justify })} />
        <Check label="Hyphens at line ends" checked={layout.hyphens} onChange={(hyphens) => set({ hyphens })} />
      </section>
      <section>
        <h2>Chapters</h2>
        <div className="fields is-narrow">
          <ChooseField
            label="Start on"
            value={layout.chapterStart}
            options={[
              { value: 'right', label: 'A right-hand page' },
              { value: 'next', label: 'The next page' },
            ]}
            onChange={(chapterStart) => set({ chapterStart })}
          />
          <ChooseField
            label="Heading"
            value={layout.chapterHead}
            options={[
              { value: 'label', label: 'Word, number and title' },
              { value: 'number', label: 'Number and title' },
              { value: 'title', label: 'Title only' },
            ]}
            onChange={(chapterHead) => set({ chapterHead })}
          />
          {layout.chapterHead === 'label' && <TextField label="Word" placeholder={wordsFor(book.language).chapter} value={layout.chapterWord} onChange={(chapterWord) => set({ chapterWord })} />}
          <ChooseField
            label="Between scenes"
            value={layout.sceneBreak}
            options={[
              { value: 'stars', label: 'Three stars' },
              { value: 'space', label: 'An empty line' },
              { value: 'page', label: 'A new page' },
            ]}
            onChange={(sceneBreak) => set({ sceneBreak })}
          />
        </div>
        <Check label="Count again in every part" checked={layout.restartNumbers} onChange={(restartNumbers) => set({ restartNumbers })} />
        <Check label="Print scene titles" checked={layout.sceneTitles} onChange={(sceneTitles) => set({ sceneTitles })} />
      </section>
      <section>
        <h2>Top and foot of the page</h2>
        <div className="fields is-narrow">
          <ChooseField
            label="At the top"
            value={layout.runningHead}
            options={[
              { value: 'book', label: 'Author and book' },
              { value: 'chapter', label: 'Author and chapter' },
              { value: 'none', label: 'Nothing' },
            ]}
            onChange={(runningHead) => set({ runningHead })}
          />
          <ChooseField
            label="Page numbers"
            value={layout.pageNumbers}
            options={[
              { value: 'centre', label: 'Centred' },
              { value: 'outside', label: 'Outside corner' },
              { value: 'none', label: 'None' },
            ]}
            onChange={(pageNumbers) => set({ pageNumbers })}
          />
        </div>
        {layout.pageNumbers !== 'none' && <Check label="i, ii, iii before the first chapter" checked={layout.frontNumbers} onChange={(frontNumbers) => set({ frontNumbers })} />}
      </section>
      <section>
        <h2>Notes and sources</h2>
        <div className="fields is-narrow">
          <ChooseField
            label="Notes"
            value={layout.notes}
            options={[
              { value: 'chapter', label: 'After each chapter' },
              { value: 'end', label: 'End of the book' },
            ]}
            onChange={(notes) => set({ notes })}
          />
          <ChooseField label="Style" value={book.citation} options={STYLES} onChange={(citation) => changeBook(book.id, () => ({ citation }))} />
          <ChooseField<Book['citeAs']>
            label="Citations"
            value={book.citeAs}
            options={[
              { value: 'text', label: 'In the text' },
              { value: 'notes', label: 'As notes' },
            ]}
            onChange={(citeAs) => changeBook(book.id, () => ({ citeAs }))}
          />
        </div>
        <p className="quiet">Notes after a chapter become footnotes in Word.</p>
      </section>
    </aside>
  );
}

/** The whole book in one long column, set in its own typeface. */
function Reading({ compiled, layout }: { compiled: Compiled; layout: Layout }) {
  const [images, setImages] = useState<Map<string, string>>(new Map());
  const wanted = useMemo(() => [...new Set([...JSON.stringify(compiled.sections).matchAll(/nodara-image:([\w-]+)/g)].map((match) => match[1]))].join(), [compiled]);
  useEffect(() => {
    let gone = false;
    const ids = wanted ? wanted.split(',') : [];
    void Promise.all(ids.map(async (id) => [id, await imageUrl(id).catch(() => '')] as const)).then((pairs) => !gone && setImages(new Map(pairs.filter(([, url]) => url))));
    return () => {
      gone = true;
    };
  }, [wanted]);
  const html = useMemo(() => printHtml(compiled, images, null), [compiled, images]);
  return (
    <div className="reading-room scroll">
      <div
        className={`reading is-${layout.paragraphs}${layout.justify ? ' is-justified' : ''}`}
        style={{ fontFamily: `${FONTS[layout.font].css}, 'Nirmala UI', serif`, lineHeight: layout.leading }}
        // The print writer escapes everything that was typed and lets through only its own tags.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

/** The real pages, as they come out of the PDF. */
function Pages({ compiled, layout }: { compiled: Compiled; layout: Layout }) {
  const [made, setMade] = useState<{ url: string; total: number; of: Compiled } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made]);

  const make = async () => {
    setWorking(true);
    setError('');
    try {
      const { bytes, numbering } = await makeBook('pdf', compiled, layout);
      setMade({ url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })), total: numbering!.total, of: compiled });
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setWorking(false);
    }
  };
  useEffect(() => void make(), []);

  const stale = made !== null && made.of !== compiled;
  return (
    <div className="pages">
      <div className="pages-bar">
        <span className="quiet">{working ? 'Laying out the pages' : made ? plural(made.total, 'page') : ''}</span>
        {(stale || error) && !working && (
          <button type="button" className="btn" onClick={() => void make()}>
            <Icon name="history" size={15} />
            {error ? 'Try again' : 'Show the changes'}
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {made && <iframe src={`${made.url}#view=FitH`} title="The printed pages" />}
    </div>
  );
}
