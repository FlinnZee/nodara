import { PALETTE_LABEL } from '../../app/commands';
import { useStore } from '../../app/store';
import { Segmented } from '../../components/Segmented';
import type { Density, EditorWidth, Face, Palette, Theme } from '../../lib/types';
import { Section } from './Section';

const FACES: { id: Face; label: string; family: string }[] = [
  { id: 'sans', label: 'Onest, plain and even', family: 'var(--sans)' },
  { id: 'book', label: 'Literata, made for long reading', family: 'var(--book)' },
  { id: 'mono', label: 'Commit Mono, every letter as wide', family: 'var(--mono)' },
];

export function Appearance() {
  const prefs = useStore((state) => state.prefs);
  const { setPref } = useStore.getState();
  return (
    <>
      <Section title="Light or dark" about="System follows the Windows setting.">
        <Segmented<Theme>
          label="Theme"
          value={prefs.theme}
          onChange={(value) => setPref('theme', value)}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
        />
      </Section>
      <Section title="Colour theme" about="Each one has a light and a dark version.">
        <div className="palettes" role="group" aria-label="Colour theme">
          {(Object.keys(PALETTE_LABEL) as Palette[]).map((id) => (
            <button key={id} type="button" className="palette-choice" aria-pressed={prefs.palette === id} onClick={() => setPref('palette', id)}>
              <span className="palette-face" data-palette={id}>
                <b />
                <span>
                  <i />
                  <i />
                  <i />
                </span>
              </span>
              {PALETTE_LABEL[id]}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Note typeface" about="The typeface of the text inside your notes.">
        <div className="faces" role="group" aria-label="Note typeface">
          {FACES.map(({ id, label, family }) => (
            <button key={id} type="button" style={{ fontFamily: family }} aria-pressed={prefs.face === id} onClick={() => setPref('face', id)}>
              {label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Line length" about="The widest a line of text gets. Shorter lines are easier on long reads.">
        <Segmented<EditorWidth>
          label="Line length"
          value={prefs.editorWidth}
          onChange={(value) => setPref('editorWidth', value)}
          options={[
            { value: 'narrow', label: 'Short' },
            { value: 'medium', label: 'Medium' },
            { value: 'wide', label: 'Long' },
          ]}
        />
      </Section>
      <Section title="Density" about="Compact fits more notes and folders on the screen.">
        <Segmented<Density>
          label="Density"
          value={prefs.density}
          onChange={(value) => setPref('density', value)}
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </Section>
    </>
  );
}
