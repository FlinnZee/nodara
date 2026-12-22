import { useEffect, useState, type FormEvent } from 'react';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { MARK_PARTS } from '../../components/Mark';
import { backend } from '../../lib/backend';
import { fromMarkdown } from '../../lib/markdown';
import { captureKeys } from '../../lib/shortcut';
import { messageOf } from '../../lib/text';
import { GateFrame } from './GateFrame';
import { guide } from './guide';
import { openBackup } from './openBackup';

const MIN_PASSWORD = 8;

async function writeGuide(): Promise<void> {
  const { createFolder, createNote } = useStore.getState();
  const folder = await createFolder('Guide', null);
  for (const { title, body } of guide(await captureKeys())) {
    await createNote({ title, doc: fromMarkdown(body), folderId: folder.id, favorite: title === 'Start here' });
  }
}

/**
 * How much of the mark a password has earned. A rough guide from length and variety of
 * characters: it cannot tell a common phrase from an unusual one.
 */
function partsFor(password: string): number {
  if (!password) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length;
  const variety = new Set(password).size;
  return Math.min(MARK_PARTS, Math.floor(Math.min(password.length, variety * 1.6) * 0.62 + (kinds - 1) * 1.2));
}

function describe(password: string, parts: number): string {
  if (!password) return 'At least 8 characters. A short sentence works well.';
  if (password.length < MIN_PASSWORD) return `${MIN_PASSWORD - password.length} more to go.`;
  if (parts < 8) return 'It will do. Longer is stronger.';
  if (parts < MARK_PARTS) return 'Good. A few more characters would make it strong.';
  return 'Strong.';
}

export function Setup() {
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [kept, setKept] = useState<'copied' | 'saved' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mismatch = confirm.length > 0 && !password.startsWith(confirm);
  const ready = password.length >= MIN_PASSWORD && password === confirm;
  const parts = partsFor(password);

  const attempt = async (task: () => Promise<void>) => {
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

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (ready && !busy) void attempt(async () => setRecoveryKey(await backend().vaultCreate(password)));
  };

  // Closing the window now would lose the key for good, so it asks first.
  const unkeptKey = recoveryKey !== null && !stored && kept === null;
  useEffect(() => {
    useStore.setState({ unkeptKey });
    return () => useStore.setState({ unkeptKey: false });
  }, [unkeptKey]);

  const copyKey = (key: string) =>
    void attempt(async () => {
      await navigator.clipboard.writeText(key);
      setKept('copied');
    });

  const saveKey = (key: string) =>
    void attempt(async () => {
      const path = await backend().pickSavePath('Nodara recovery key.txt', { name: 'Text', extensions: ['txt'] });
      if (!path) return;
      const text = `Nodara recovery key\n\n${key}\n\nKeep this somewhere safe and offline. It opens your vault if you forget your password.\n`;
      await backend().textFileSave(path, text);
      setKept('saved');
    });

  const enter = async () => {
    const state = useStore.getState();
    await state.enterWorkspace();
    state.setTourOpen(true);
    // This screen is gone by now, so the workspace says when the guide could not be written.
    report(writeGuide());
  };

  return (
    <GateFrame step={recoveryKey ? 'key' : 'password'} parts={recoveryKey ? MARK_PARTS : Math.max(1, parts)} mood={busy ? 'busy' : undefined}>
      {recoveryKey ? (
        <>
          <h1>Keep this key somewhere else</h1>
          <p className="lead">
            It opens your vault if you forget the password. Nodara cannot show it again, and nobody can reset it for you.
          </p>
          <div className="recovery-key" aria-label="Recovery key">
            {recoveryKey.split('-').map((group, index) => (
              <span key={index}>{group}</span>
            ))}
          </div>
          <div className="button-row">
            <button type="button" className="btn" onClick={() => copyKey(recoveryKey)}>
              {kept === 'copied' ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="btn" onClick={() => saveKey(recoveryKey)}>
              {kept === 'saved' ? 'Saved' : 'Save as a file'}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <label className="check">
            <input type="checkbox" className="tick" checked={stored} onChange={(event) => setStored(event.target.checked)} />
            I have stored the key somewhere safe
          </label>
          <button type="button" className="btn btn-primary is-large" disabled={!stored || busy} onClick={() => void attempt(enter)}>
            Open Nodara
          </button>
        </>
      ) : (
        <>
          <h1>Create your vault</h1>
          <p className="lead">
            Choose the password that opens your notes. It never leaves this computer, and it cannot be reset.
          </p>
          <form onSubmit={create}>
            <label htmlFor="new-password">Password</label>
            <div className="with-button">
              <input
                id="new-password"
                className="input"
                type={visible ? 'text' : 'password'}
                autoFocus
                autoComplete="new-password"
                aria-describedby="password-note"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button type="button" className="icon-btn" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
                <Icon name={visible ? 'eyeOff' : 'eye'} />
              </button>
            </div>
            <div className="strength" aria-hidden="true">
              {Array.from({ length: MARK_PARTS }, (_, index) => (
                <i key={index} className={index < parts ? 'is-on' : undefined} />
              ))}
            </div>
            <p id="password-note" className="quiet">
              {describe(password, parts)}
            </p>
            <label htmlFor="confirm-password">The same password again</label>
            <input
              id="confirm-password"
              className="input"
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
            {mismatch && <p className="error">This does not match the password above.</p>}
            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn btn-primary is-large" disabled={!ready || busy}>
              {busy ? 'Creating the vault' : 'Create the vault'}
            </button>
          </form>
          <button type="button" className="text-btn" disabled={busy} onClick={() => void attempt(async () => void (await openBackup()))}>
            Open a backup from another computer
          </button>
        </>
      )}
    </GateFrame>
  );
}
