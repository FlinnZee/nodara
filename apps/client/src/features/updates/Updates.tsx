import { useStore } from '../../app/store';
import { installUpdate, lookForUpdate, useUpdates } from '../../app/updates';
import { Check } from '../../components/Check';
import { Pop } from '../../components/Pop';
import { Section } from '../settings/Section';

const when = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Sits in the title bar while an update waits. */
export function UpdateChip() {
  const step = useUpdates((state) => state.step);
  const release = useUpdates((state) => state.release);
  const stuck = useUpdates((state) => state.stuck);
  const automatic = useStore((state) => state.prefs.updates);
  if (step !== 'ready' || !release) return null;
  return (
    <Pop label={`Nodara ${release.version} is ready`} className="update-chip" align="end" trigger="Update">
      <div className="update-card">
        <strong>Nodara {release.version} is ready</strong>
        <p>
          {stuck
            ? 'It was started before, but this is still the old version. Try again, or download it from GitHub.'
            : automatic
              ? 'It is installed when you close Nodara, or once nobody has used it for five minutes.'
              : 'It is installed when you close Nodara, or right away if you restart now.'}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => void installUpdate()}>
          Restart now
        </button>
      </div>
    </Pop>
  );
}

/** Covers the window for the moment between the last save and the installer. */
export function Installing() {
  const installing = useUpdates((state) => state.step === 'installing');
  const version = useUpdates((state) => state.release?.version);
  if (!installing) return null;
  return (
    <div className="installing" role="alert">
      <strong>Installing Nodara {version}</strong>
      <p>Nodara closes and opens again by itself.</p>
    </div>
  );
}

export function UpdateSettings() {
  const { step, release, checkedAt, problem } = useUpdates();
  const automatic = useStore((state) => state.prefs.updates);
  const busy = step === 'checking' || step === 'downloading';
  return (
    <Section
      title="Updates"
      about="Nodara asks GitHub for a newer version when it starts and every six hours. GitHub sees your IP address, as any website does. Nothing about your notes is sent."
    >
      <Check label="Update Nodara by itself" checked={automatic} onChange={(next) => useStore.getState().setPref('updates', next)} />
      <p role="status">
        {step === 'checking' && 'Looking for a newer version.'}
        {step === 'downloading' && `Downloading Nodara ${release?.version}.`}
        {step === 'ready' && `Nodara ${release?.version} is downloaded and ready.`}
        {step === 'idle' && !problem && checkedAt !== null && `This is the newest version. Checked at ${when(checkedAt)}.`}
      </p>
      {problem && <p className="error">{problem}</p>}
      {step === 'ready' && release?.notes && <p className="release-notes">{release.notes}</p>}
      <div className="button-row">
        {step === 'ready' && (
          <button type="button" className="btn btn-primary" onClick={() => void installUpdate()}>
            Restart and update
          </button>
        )}
        <button type="button" className="btn" disabled={busy || step === 'installing'} onClick={() => void lookForUpdate()}>
          Check now
        </button>
      </div>
    </Section>
  );
}
