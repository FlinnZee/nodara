import { useEffect, useState, type KeyboardEvent } from 'react';
import { backend } from '../../lib/backend';
import { spaced } from '../../lib/shortcut';
import type { ShortcutStatus } from '../../lib/types';
import { Section } from './Section';

const DEFAULT = 'Ctrl+Alt+Space';

/** Turns a key press into a shortcut such as "Ctrl+Alt+Space", or null if it cannot be one. */
function acceleratorFrom(event: KeyboardEvent): string | null {
  const code = event.code;
  const key = /^Key[A-Z]$/.test(code)
    ? code.slice(3)
    : /^Digit\d$/.test(code)
      ? code.slice(5)
      : /^F\d{1,2}$/.test(code) || code === 'Space'
        ? code
        : null;
  // Shift alone would swallow ordinary typing in every other app.
  if (!key || !(event.ctrlKey || event.altKey)) return null;
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

export function Capture() {
  const [status, setStatus] = useState<ShortcutStatus | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void backend().captureShortcut().then(setStatus);
  }, []);

  const apply = async (accelerator: string) => {
    setRecording(false);
    setError('');
    try {
      setStatus(await backend().captureShortcutSet(accelerator));
    } catch (failure) {
      setError(String(failure));
      setStatus(await backend().captureShortcut());
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!recording) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setRecording(false);
      return;
    }
    const accelerator = acceleratorFrom(event);
    if (accelerator) void apply(accelerator);
  };

  const off = status?.accelerator === '';
  return (
    <Section
      title="Capture from anywhere"
      about="Press this shortcut in any Windows app while Nodara is running. Nodara comes forward with a sheet to write on, and the note lands in the inbox."
    >
      <button
        type="button"
        className={`shortcut-box${recording ? ' is-recording' : ''}`}
        aria-label="Quick capture shortcut"
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={onKeyDown}
      >
        {recording ? 'Press the new keys' : off ? 'Off' : spaced(status?.accelerator ?? '')}
      </button>
      {status && !off && !status.registered && (
        <p className="error">Another app is using this shortcut. Choose a different one.</p>
      )}
      <p className="quiet">Click the box, then press a combination that includes Ctrl or Alt.</p>
      {error && <p className="error">{error}</p>}
      <div className="button-row">
        {!off && (
          <button type="button" className="btn" onClick={() => void apply('')}>
            Turn off
          </button>
        )}
        {status && status.accelerator !== DEFAULT && (
          <button type="button" className="btn" onClick={() => void apply(DEFAULT)}>
            Go back to {spaced(DEFAULT)}
          </button>
        )}
      </div>
    </Section>
  );
}
