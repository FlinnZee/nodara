import { useState, type FormEvent } from 'react';
import { useStore } from '../../app/store';
import { backend } from '../../lib/backend';
import { GateFrame } from './GateFrame';

const MIN_PASSWORD = 8;

export function Unlock() {
  const [recovering, setRecovering] = useState(false);
  const [password, setPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      setError(String(failure));
      setBusy(false);
    }
  };

  const switchMode = () => {
    setRecovering(!recovering);
    setPassword('');
    setError('');
  };

  return (
    <GateFrame step={recovering ? 'recover' : 'unlock'}>
      <h1>{recovering ? 'Recover your vault' : 'Unlock your vault'}</h1>
      <p className="lead">
        {recovering
          ? 'Enter the recovery key you saved when you created the vault, then choose a new password.'
          : 'Enter your password to decrypt your notes on this device.'}
      </p>
      <form className="gate-card" onSubmit={(event) => void submit(event)}>
        {recovering && (
          <div className="field">
            <label htmlFor="recovery-key">Recovery key</label>
            <input
              id="recovery-key"
              className="input"
              style={{ fontFamily: 'var(--mono)' }}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={recoveryKey}
              onChange={(event) => setRecoveryKey(event.target.value)}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="password">{recovering ? 'New password' : 'Password'}</label>
          <input
            id="password"
            key={recovering ? 'new' : 'current'}
            className="input"
            type="password"
            autoFocus={!recovering}
            autoComplete={recovering ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {recovering && <p className="hint">At least {MIN_PASSWORD} characters.</p>}
        </div>
        {error && <p className="error">{error}</p>}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || password.length === 0 || (recovering && password.length < MIN_PASSWORD)}
        >
          {busy ? 'Unlocking…' : recovering ? 'Recover and unlock' : 'Unlock'}
        </button>
      </form>
      <button type="button" className="btn-text" style={{ justifySelf: 'start' }} onClick={switchMode}>
        {recovering ? 'Use my password instead' : 'Forgot your password? Use the recovery key'}
      </button>
    </GateFrame>
  );
}
