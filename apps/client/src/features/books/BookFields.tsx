import { useState } from 'react';
import { LANGUAGES } from '../../lib/book/compile';
import type { BookPayload } from '../../lib/book/model';
import { IMAGE_TYPES, storeImage } from '../../lib/images';
import { messageOf } from '../../lib/text';
import { ChooseField, Hues, NumberField, pickFiles, TextField } from './fields';

export type About = Pick<
  BookPayload,
  'title' | 'subtitle' | 'author' | 'description' | 'language' | 'publishing' | 'cover' | 'hue' | 'targetWords' | 'dueDay'
>;

const PUBLISHING: { value: BookPayload['publishing']; label: string }[] = [
  { value: 'undecided', label: 'Not decided yet' },
  { value: 'self', label: 'Publishing it myself' },
  { value: 'publisher', label: 'With a publisher' },
  { value: 'academic', label: 'For a university or journal' },
  { value: 'private', label: 'For family and friends' },
];

/** What a book is called, who it is by and what it aims for. Used for a new book and in its settings. */
export function BookFields({ value, onChange, autoFocus }: { value: About; onChange(patch: Partial<About>): void; autoFocus?: boolean }) {
  return (
    <div className="fields">
      <TextField wide label="Title" autoFocus={autoFocus} value={value.title} onChange={(title) => onChange({ title })} />
      <TextField wide label="Subtitle" value={value.subtitle} onChange={(subtitle) => onChange({ subtitle })} />
      <TextField label="Author" value={value.author} onChange={(author) => onChange({ author })} />
      <ChooseField label="Language" value={value.language} options={LANGUAGES.map(([tag, label]) => ({ value: tag, label }))} onChange={(language) => onChange({ language })} />
      <NumberField label="Target" unit="words" min={1} placeholder="None" value={value.targetWords} onChange={(targetWords) => onChange({ targetWords })} />
      <label className="field">
        <span>Finish by</span>
        <input className="input" type="date" value={value.dueDay ?? ''} onChange={(event) => onChange({ dueDay: event.target.value || null })} />
      </label>
      <ChooseField label="Publishing" value={value.publishing} options={PUBLISHING} onChange={(publishing) => onChange({ publishing })} />
      <TextField wide long label="Description" hint="For the back cover and e-book shops." value={value.description} onChange={(description) => onChange({ description })} />
    </div>
  );
}

/** Colour and picture of the cover. */
export function CoverFields({ value, onChange }: { value: About; onChange(patch: Partial<About>): void }) {
  const [error, setError] = useState('');
  const choose = () =>
    pickFiles(IMAGE_TYPES, false, ([file]) => {
      if (!file) return;
      storeImage(file).then(
        (cover) => {
          setError('');
          onChange({ cover });
        },
        (failure) => setError(messageOf(failure)),
      );
    });
  return (
    <div className="cover-fields">
      <Hues label="Colour of the book" value={value.hue} onChange={(hue) => onChange({ hue })} />
      <div className="button-row">
        <button type="button" className="btn" onClick={choose}>
          {value.cover ? 'Another picture' : 'Use a picture'}
        </button>
        {value.cover && (
          <button type="button" className="btn" onClick={() => onChange({ cover: null })}>
            Remove it
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
