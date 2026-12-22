import { useEffect, useState } from 'react';
import { useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { WIJESEKARA } from '../../lib/sinhala';
import { pressKey } from '../../lib/typing';

const ROWS = [
  ['Backquote'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period'],
];
const CAPS: Record<string, string> = {
  Backquote: '`', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.',
};
const capOf = (code: string) => CAPS[code] ?? code.slice(3);

/** A sign needs something to sit on, and a joiner alone shows nothing. */
function faceOf(text: string | undefined): string {
  if (!text) return '';
  if (text === '\u200d') return 'ZWJ';
  if (text === '\u200c') return 'ZWNJ';
  return /^[\p{M}\u200d]/u.test(text) ? `\u25cc${text}` : text;
}

const VOWELS: [string, string][] = [
  ['a', 'අ'], ['aa', 'ආ'], ['ae', 'ඇ'], ['aee', 'ඈ'], ['i', 'ඉ'], ['ii', 'ඊ'], ['u', 'උ'], ['uu', 'ඌ'], ['e', 'එ'],
  ['ee', 'ඒ'], ['I', 'ඓ'], ['o', 'ඔ'], ['oo', 'ඕ'], ['au', 'ඖ'], ['ai', 'අයි'], ['kR', 'කෘ'],
];
const LETTERS: [string, string][] = [
  ['k', 'ක්'], ['kh', 'ඛ්'], ['g', 'ග්'], ['gh', 'ඝ්'], ['ch', 'ච්'], ['chh', 'ඡ්'], ['j', 'ජ්'], ['jh', 'ඣ්'],
  ['t', 'ට්'], ['T', 'ඨ්'], ['d', 'ඩ්'], ['D', 'ඪ්'], ['th', 'ත්'], ['thh', 'ථ්'], ['dh', 'ද්'], ['dhh', 'ධ්'],
  ['p', 'ප්'], ['ph', 'ඵ්'], ['b', 'බ්'], ['bh', 'භ්'], ['m', 'ම්'], ['n', 'න්'], ['N', 'ණ්'], ['y', 'ය්'],
  ['r', 'ර්'], ['l', 'ල්'], ['L', 'ළ්'], ['v', 'ව්'], ['s', 'ස්'], ['sh', 'ශ්'], ['S', 'ෂ්'], ['h', 'හ්'], ['f', 'ෆ්'],
  ['nng', 'ඟ්'], ['nnd', 'ඬ්'], ['nndh', 'ඳ්'], ['mmb', 'ඹ්'], ['nnj', 'ඦ්'], ['KN', 'ඤ්'], ['GN', 'ඥ්'],
];
const JOINS: [string, string][] = [
  ['x', 'ං'], ['X', 'ඃ'], ['kr', 'ක්‍ර්'], ['ky', 'ක්‍ය්'], ['krr', 'ක්ර්'], ['Rm', 'ර්‍ම්'], ['Lu', 'ළු'],
];

function Chart({ title, pairs }: { title: string; pairs: [string, string][] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl className="sound-chart">
        {pairs.map(([keys, letter]) => (
          <div key={keys}>
            <dt>{letter}</dt>
            <dd>{keys}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Which Latin keys write which Sinhala letter. */
export function SoundChart() {
  return (
    <div className="sound-charts">
      <Chart title="Vowels" pairs={VOWELS} />
      <Chart title="Letters" pairs={LETTERS} />
      <Chart title="Marks and joined letters" pairs={JOINS} />
    </div>
  );
}

/** The Wijesekara keyboard. Its keys can be clicked, and show the Shift and AltGr letters while those are held. */
export function WijesekaraKeys() {
  const [held, setHeld] = useState({ shift: false, altGr: false });
  const [level, setLevel] = useState<'plain' | 'shift' | 'altGr'>('plain');
  const shift = held.shift || level === 'shift';
  const altGr = held.altGr || level === 'altGr';

  useEffect(() => {
    const watch = (event: KeyboardEvent) =>
      setHeld({ shift: event.shiftKey, altGr: event.getModifierState('AltGraph') || (event.ctrlKey && event.altKey) });
    const release = () => setHeld({ shift: false, altGr: false });
    window.addEventListener('keydown', watch, true);
    window.addEventListener('keyup', watch, true);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', watch, true);
      window.removeEventListener('keyup', watch, true);
      window.removeEventListener('blur', release);
    };
  }, []);

  return (
    <div className="wijesekara">
      <Segmented<'plain' | 'shift' | 'altGr'>
        label="Letters shown"
        value={level}
        onChange={setLevel}
        options={[
          { value: 'plain', label: 'Alone' },
          { value: 'shift', label: 'With Shift' },
          { value: 'altGr', label: 'With AltGr' },
        ]}
      />
      {ROWS.map((row, index) => (
        <div key={index} className="key-row" style={{ ['--step' as string]: index }}>
          {row.map((code) => {
            const text = WIJESEKARA[code][(altGr ? 2 : 0) + (shift ? 1 : 0)];
            return (
              <button
                key={code}
                type="button"
                disabled={!text}
                aria-label={text ? `${faceOf(text)}, key ${capOf(code)}` : `Key ${capOf(code)}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pressKey(code, shift, altGr, useStore.getState().prefs)}
              >
                {faceOf(text)}
                <small>{capOf(code)}</small>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The keys of the way of typing in use, kept on screen while writing. */
export function KeysPanel() {
  const sinhala = useStore((state) => state.prefs.sinhala);
  return (
    <aside className="keys-panel" aria-label="Sinhala keys">
      <header>
        <strong>{sinhala === 'wijesekara' ? 'Wijesekara keys' : 'Sinhala by sound'}</strong>
        <button type="button" className="icon-btn" aria-label="Hide the keys" onClick={() => useStore.getState().setKeysOpen(false)}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="scroll">{sinhala === 'wijesekara' ? <WijesekaraKeys /> : <SoundChart />}</div>
    </aside>
  );
}
