import { useStore } from '../../app/store';
import { Pop } from '../../components/Pop';
import type { Typing } from '../../lib/sinhala';

export const TYPING_LABEL: Record<Typing, string> = {
  english: 'English',
  phonetic: 'Sinhala by sound',
  wijesekara: 'Sinhala, Wijesekara',
};
const FACE: Record<Typing, string> = { english: 'EN', phonetic: 'සිං', wijesekara: 'සිං' };

/** Shows what the keyboard writes, and changes it. */
export function TypingSwitch() {
  const typing = useStore((state) => state.prefs.typing);
  const keysOpen = useStore((state) => state.keysOpen);
  const { setTyping, setKeysOpen } = useStore.getState();
  return (
    <Pop label={`Typing: ${TYPING_LABEL[typing]} (Ctrl Space)`} className="typing-switch" align="end" trigger={FACE[typing]}>
      {(close) => (
        <div className="menu">
          {(Object.keys(TYPING_LABEL) as Typing[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === typing}
              onClick={() => {
                close();
                setTyping(option);
              }}
            >
              {TYPING_LABEL[option]}
            </button>
          ))}
          <button
            type="button"
            className="menu-apart"
            onClick={() => {
              close();
              setKeysOpen(!keysOpen);
            }}
          >
            {keysOpen ? 'Hide the keys' : 'Show the keys'}
          </button>
        </div>
      )}
    </Pop>
  );
}
