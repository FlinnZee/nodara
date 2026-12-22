import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useStore } from '../../app/store';
import { backend } from '../../lib/backend';
import { messageOf } from '../../lib/text';
import { GateFrame } from './GateFrame';
import { openBackup } from './openBackup';

const MIN_PASSWORD = 8;

export function Unlock() {
  const [recovering, setRecovering] = useState(false);
  const [password, setPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replaceable, setReplaceable] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Without an answer the way to another backup is simply not offered.
    backend()
      .vaultState()
      .then((state) => setReplaceable(state.replaceable), () => undefined);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (recovering) await backend().vaultRecover(recoveryKey, password);
      else await backend().vaultUnlock(password);
      await useStore.getState().enterWorkspace();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
      field.current?.select();
    }
  };

  const replace = async () => {
    setBusy(true);
    setError('');
    try {
      if (await openBackup()) setPassword('');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setRecovering(!recovering);
    setPassword('');
    setError('');
  };

  return (
    <GateFrame step={recovering ? 'recover' : 'unlock'} mood={busy ? 'busy' : error ? 'wrong' : undefined}>
      <h1>{recovering ? 'Use your recovery key' : 'Welcome back'}</h1>
      <p className="lead">
        {recovering
          ? 'Enter the key you kept when you made the vault, then choose a new password.'
          : 'Your notes are here, still encrypted. The password opens them.'}
      </p>
      <form onSubmit={(event) => void submit(event)}>
        {recovering && (
          <>
            <label htmlFor="recovery-key">Recovery key</label>
            <input
              id="recovery-key"
              className="input is-mono"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={recoveryKey}
              onChange={(event) => setRecoveryKey(event.target.value)}
            />
          </>
        )}
        <label htmlFor="password">{recovering ? 'New password' : 'Password'}</label>
        <input
          ref={field}
          id="password"
          key={recovering ? 'new' : 'current'}
          className="input"
          type="password"
          autoFocus={!recovering}
          autoComplete={recovering ? 'new-password' : 'current-password'}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setError('');
          }}
        />
        {recovering && <p className="quiet">At least {MIN_PASSWORD} characters.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary is-large"
          disabled={busy || password.length === 0 || (recovering && password.length < MIN_PASSWORD)}
        >
          {busy ? 'Opening' : recovering ? 'Set the password and open' : 'Open the vault'}
        </button>
      </form>
      <button type="button" className="text-btn" onClick={switchMode}>
        {recovering ? 'Use the password instead' : 'Forgot it? Use the recovery key'}
      </button>
      {replaceable && (
        <button type="button" className="text-btn" disabled={busy} onClick={() => void replace()}>
          Open a different backup
        </button>
      )}
    </GateFrame>
  );
}
