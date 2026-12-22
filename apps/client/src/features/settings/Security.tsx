import { useState, type FormEvent } from 'react';
import { report, useStore } from '../../app/store';
import { Segmented } from '../../components/Segmented';
import { backend } from '../../lib/backend';
import { messageOf } from '../../lib/text';
import type { AutoLock } from '../../lib/types';
import { Section } from './Section';

const MIN_PASSWORD = 8;

export function Security() {
  const autoLock = useStore((state) => state.prefs.autoLock);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const ready = current.length > 0 && next.length >= MIN_PASSWORD && next === confirm;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await backend().vaultChangePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMessage({ ok: true, text: 'Password changed. Your recovery key stays the same.' });
    } catch (failure) {
      setMessage({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section title="Lock by itself" about="Closes the vault after this long without a key press or mouse movement.">
        <Segmented<AutoLock>
          label="Lock after"
          value={autoLock}
          onChange={(value) => useStore.getState().setPref('autoLock', value)}
          options={[
            { value: '5', label: '5 minutes' },
            { value: '15', label: '15 minutes' },
            { value: '60', label: 'An hour' },
            { value: 'never', label: 'Never' },
          ]}
        />
        <button type="button" className="btn" onClick={() => report(useStore.getState().lock())}>
          Lock now
        </button>
      </Section>
      <Section title="Password" about="Changing it does not touch your notes or the recovery key.">
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="current-password">Current password</label>
          <input id="current-password" className="input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
          <label htmlFor="next-password">New password</label>
          <input id="next-password" className="input" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
          <p className="quiet">At least {MIN_PASSWORD} characters.</p>
          <label htmlFor="confirm-next-password">The new password again</label>
          <input id="confirm-next-password" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          {confirm.length > 0 && next !== confirm && <p className="error">The two do not match.</p>}
          {message && <p className={message.ok ? 'quiet' : 'error'}>{message.text}</p>}
          <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
            {busy ? 'Changing' : 'Change password'}
          </button>
        </form>
      </Section>
      <Section title="Recovery key" about="The key you kept when you made the vault. It is the only other way in.">
        <p>
          Nodara holds no readable copy, so it cannot be shown again. If you forget the password, choose “Use the
          recovery key” when the vault is locked.
        </p>
      </Section>
      <Section title="What is encrypted" about="Everything you write is sealed before it reaches the disk.">
        <p>
          Notes, titles, tags, folder names, images and earlier versions are encrypted with XChaCha20-Poly1305. Your
          password is turned into a key with Argon2id (64 MiB, 3 passes). Only times and record numbers are readable in
          the file, and none of it leaves this computer.
        </p>
      </Section>
    </>
  );
}
