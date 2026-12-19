import { useState, type FormEvent } from 'react';
import { useStore } from '../../app/store';
import { backend } from '../../lib/backend';
import { fromMarkdown } from '../../lib/markdown';
import { GateFrame } from './GateFrame';

const MIN_PASSWORD = 8;

const STARTER_NOTE = `Nodara keeps every note encrypted on this device. Only your password or your recovery key can open the vault.

## Capture

- Press Ctrl Alt Space anywhere in Windows to capture a thought. It lands in the Inbox.
- Press Ctrl N for a new note and Ctrl K to search.

## Write

Type Markdown as you go: \`#\` for a heading, \`-\` for a list, \`[ ]\` for a checklist, \`>\` for a quote. The Markdown switch above the note shows the same document as plain text.

## Connect

Wrap a note's title in double square brackets, like [[Ideas to connect]], to link two notes. Linked notes appear on the Home lattice and in the note's details panel.

## Find

Search understands filters: \`tag:research\`, \`folder:drafts\`, \`is:favorite\`, \`modified:7d\`.`;

export function Setup() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mismatch = confirm.length > 0 && password !== confirm;
  const ready = password.length >= MIN_PASSWORD && password === confirm;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      setRecoveryKey(await backend().vaultCreate(password));
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!recoveryKey) return;
    await navigator.clipboard.writeText(recoveryKey);
    setCopied(true);
  };

  const saveToFile = async () => {
    if (!recoveryKey) return;
    const path = await backend().pickSavePath('Nodara recovery key.txt');
    if (!path) return;
    const text = `Nodara recovery key\n\n${recoveryKey}\n\nKeep this somewhere safe and offline. It opens your vault if you forget your password.\n`;
    await backend().textFileSave(path, text);
  };

  const enter = async () => {
    const state = useStore.getState();
    await state.enterWorkspace();
    await state.createNote({ title: 'Start here', doc: fromMarkdown(STARTER_NOTE), favorite: true });
    await state.createNote({ title: 'Ideas to connect', doc: fromMarkdown('Link back to [[Start here]] to see two notes join on the lattice.') });
  };

  if (recoveryKey) {
    return (
      <GateFrame>
        <h1>Keep your recovery key</h1>
        <p className="lead">
          This key opens your vault if you forget your password. Nodara cannot show it again and cannot reset it for
          you.
        </p>
        <div className="recovery-key" aria-label="Recovery key">
          {recoveryKey.split('-').map((group, index) => (
            <span key={index}>{group}</span>
          ))}
        </div>
        <div className="button-row">
          <button type="button" className="btn" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="btn" onClick={() => void saveToFile()}>
            Save as file
          </button>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={stored} onChange={(event) => setStored(event.target.checked)} />
          <span>I have stored the recovery key somewhere safe.</span>
        </label>
        <button type="button" className="btn btn-primary" disabled={!stored} onClick={() => void enter()}>
          Open Nodara
        </button>
      </GateFrame>
    );
  }

  return (
    <GateFrame>
      <h1>Create your vault</h1>
      <p className="lead">
        Your notes are encrypted on this device with a key only you hold. Choose a password you will remember: it
        cannot be reset.
      </p>
      <form className="gate-card" onSubmit={(event) => void create(event)}>
        <div className="field">
          <label htmlFor="new-password">Password</label>
          <input
            id="new-password"
            className="input"
            type="password"
            autoFocus
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="hint">At least {MIN_PASSWORD} characters. A short sentence works well.</p>
        </div>
        <div className="field">
          <label htmlFor="confirm-password">Confirm password</label>
          <input
            id="confirm-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          {mismatch && <p className="error">The passwords do not match.</p>}
        </div>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
          {busy ? 'Creating vault…' : 'Create vault'}
        </button>
      </form>
    </GateFrame>
  );
}
