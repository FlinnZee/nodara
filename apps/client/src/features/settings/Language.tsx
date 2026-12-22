import { useStore } from '../../app/store';
import { Segmented } from '../../components/Segmented';
import type { Typing } from '../../lib/sinhala';
import { SoundChart, WijesekaraKeys } from '../typing/Keys';
import { Section } from './Section';

export function Language() {
  const { typing, sinhala, kombuva } = useStore((state) => state.prefs);
  const { setTyping, setPref } = useStore.getState();
  return (
    <>
      <Section title="Typing" about="Ctrl Space changes between English and Sinhala anywhere in Nodara. The title bar shows which one is on.">
        <Segmented<Typing>
          label="Typing"
          value={typing}
          onChange={setTyping}
          options={[
            { value: 'english', label: 'English' },
            { value: 'phonetic', label: 'Sinhala by sound' },
            { value: 'wijesekara', label: 'Wijesekara' },
          ]}
        />
        <textarea className="input" rows={2} aria-label="Try it" placeholder="Try it here" spellCheck={false} />
        <p className="quiet">
          A Sinhala keyboard you have set up in Windows works too. Passwords are always typed as Windows has them.
        </p>
      </Section>
      {sinhala === 'wijesekara' ? (
        <Section title="Wijesekara keys" about="The standard Sri Lankan layout, SLS 1134. Hold Shift or AltGr to see their letters, or click a key.">
          <Segmented<'before' | 'after'>
            label="When ෙ is typed"
            value={kombuva}
            onChange={(value) => setPref('kombuva', value)}
            options={[
              { value: 'before', label: 'ෙ before its letter' },
              { value: 'after', label: 'ෙ after its letter' },
            ]}
          />
          <p className="quiet">Typewriters take ෙ before the letter. Windows' own Sinhala keyboard takes it after.</p>
          <WijesekaraKeys />
        </Section>
      ) : (
        <Section title="Sinhala by sound" about="Type a word the way it sounds: “mama gedhara yanavaa” gives මම ගෙදර යනවා. Capitals are other letters.">
          <SoundChart />
        </Section>
      )}
    </>
  );
}
