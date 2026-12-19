import { Check, Eye, EyeOff } from 'lucide-react';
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

Wrap a note's title in double square brackets, like [[Ideas to connect]], to link two notes. Linked notes appear in the note's details panel and in the Graph (Ctrl G), which draws your links as a galaxy, a network, rings or a mind map.

## Find

Search understands filters: \`tag:research\`, \`folder:drafts\`, \`is:favorite\`, \`modified:7d\`.`;

const STEPS = ['Password', 'Recovery key', 'Tour'];
const STRENGTH = ['Too short', 'Fair', 'Good', 'Strong', 'Very strong'];

/** A rough guide from length and variety of characters. It is not a guarantee. */
function strengthOf(password: string): number {
  if (password.length < MIN_PASSWORD) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length;
  const score = 1 + Number(password.length >= 12) + Number(password.length >= 16) + Number(kinds >= 3);
  return Math.min(4, score);
}

function Steps({ current }: { current: number }) {
  return (
    <ol className="steps" aria-label="Setup progress">
      {STEPS.map((label, index) => (
        <li key={label} className={index < current ? 'is-done' : index === current ? 'is-current' : undefined}>
          <i>{index < current ? <Check size={13} strokeWidth={2.4} /> : index + 1}</i>
          {label}
        </li>
      ))}
    </ol>
  );
}

export function Setup() {
  const [visible, setVisible] = useState(false);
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
    await state.createNote({ title: 'Ideas to connect', doc: fromMarkdown('Link back to [[Start here]] to see two notes join in the Graph.') });
    state.setTourOpen(true);
  };

  if (recoveryKey) {
    return (
      <GateFrame step="recovery">
        <Steps current={1} />
        <h1>Keep your recovery key</h1>
        <p className="lead">
          This key opens your vault if you forget your password. Nodara cannot show it again and cannot reset it for
          you.
        </p>
        <div className="recovery-key" aria-label="Recovery key">
          {recoveryKey.split('-').map((group, index) => (
            <span key={index} style={{ ['--i' as string]: index }}>
              {group}
            </span>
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
    <GateFrame step="password">
      <Steps current={0} />
      <h1>Create your vault</h1>
      <p className="lead">
        Your notes are encrypted on this device with a key only you hold. Choose a password you will remember: it
        cannot be reset.
      </p>
      <form className="gate-card" onSubmit={(event) => void create(event)}>
        <div className="field">
          <label htmlFor="new-password">Password</label>
          <div className="input-wrap">
            <input
              id="new-password"
              className="input"
              type={visible ? 'text' : 'password'}
              autoFocus
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={visible ? 'Hide password' : 'Show password'}
              aria-pressed={visible}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
            </button>
          </div>
          <div className="strength" data-level={password ? strengthOf(password) : undefined}>
            <span />
            <span />
            <span />
            <span />
            <em>{password ? STRENGTH[strengthOf(password)] : `At least ${MIN_PASSWORD} characters`}</em>
          </div>
          <p className="hint">A short sentence works well. The meter is a rough guide from length and variety.</p>
        </div>
        <div className="field">
          <label htmlFor="confirm-password">Confirm password</label>
          <input
            id="confirm-password"
            className="input"
            type={visible ? 'text' : 'password'}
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
