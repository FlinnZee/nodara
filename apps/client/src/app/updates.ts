import { create } from 'zustand';
import { backend } from '../lib/backend';
import { messageOf } from '../lib/text';
import type { Release } from '../lib/types';
import { useStore, type Toast } from './store';

const MINUTE = 60_000;
const FIRST_LOOK_MS = 5_000;
const LOOK_EVERY = 360 * MINUTE;
/** When the last look got no answer, for example without a connection. */
const LOOK_AGAIN = 30 * MINUTE;
/** How long nobody may have touched Nodara before it restarts by itself. */
export const AWAY = { open: 5 * MINUTE, locked: 20_000 };

/** What the next start needs to know. The vault is locked by then, so this sits outside it. */
const TRIED = 'nodara.updateTried';
const BEHIND = 'nodara.updateBehind';
const VERSION = 'nodara.version';

interface Updates {
  step: 'idle' | 'checking' | 'downloading' | 'ready' | 'installing';
  release: Release | null;
  checkedAt: number | null;
  /** Why the last look or the last installation came to nothing. */
  problem: string;
  /** This release was started once already and Nodara is still the old one, so a person has to decide. */
  stuck: boolean;
}

export const useUpdates = create<Updates>(() => ({ step: 'idle', release: null, checkedAt: null, problem: '', stuck: false }));
const { getState: updates, setState: set } = useUpdates;

let looking: Promise<void> | null = null;

/** Looks for a newer release and downloads it. Asking twice waits for the same answer. */
export function lookForUpdate(): Promise<void> {
  if (updates().step === 'installing') return Promise.resolve();
  looking ??= look().finally(() => (looking = null));
  return looking;
}

async function look(): Promise<void> {
  const before = updates().step;
  if (before !== 'ready') set({ step: 'checking' });
  set({ problem: '' });
  try {
    const release = await backend().updateCheck();
    if (release) {
      const known = before === 'ready' && updates().release?.version === release.version;
      if (!known) set({ step: 'downloading' });
      set({ release });
      await backend().updateDownload();
    }
    const stuck = release !== null && localStorage.getItem(TRIED) === release.version;
    set({ step: release ? 'ready' : 'idle', release, stuck, checkedAt: Date.now() });
  } catch (error) {
    // An update that is already here stays ready while GitHub cannot be reached.
    set({ ...(before === 'ready' && updates().step === 'ready' ? {} : { step: 'idle', release: null }), problem: messageOf(error) });
  }
}

/**
 * Saves everything, closes Nodara and installs the update. `restart` opens it again afterwards.
 * Comes back only when that did not work: false when nothing was started.
 */
export async function installUpdate(restart = true): Promise<boolean> {
  const { release, step } = updates();
  const { phase, unkeptKey, locking, settle, showToast, lock } = useStore.getState();
  if (step !== 'ready' || !release || unkeptKey || locking) return false;
  // Whatever is typed from here on would miss the last save, so nothing takes input until the app ends.
  set({ step: 'installing' });
  useStore.setState({ locking: true, captureOpen: false, searchOpen: false, tourOpen: false });
  if (phase === 'ready' && !(await settle())) {
    useStore.setState({ locking: false });
    set({ step: 'ready' });
    showToast({ message: 'Your last changes could not be saved, so the update waits. Nodara keeps trying.', failed: true });
    return false;
  }
  localStorage.setItem(TRIED, release.version);
  if (restart && !document.hasFocus()) localStorage.setItem(BEHIND, 'true');
  try {
    await backend().updateInstall(restart);
  } catch (error) {
    localStorage.removeItem(BEHIND);
    useStore.setState({ locking: false });
    set({ step: 'idle', release: null, problem: messageOf(error) });
    // The key is wiped before the installer starts, so the notes on screen could not be saved any more.
    if (phase === 'ready') await lock(true);
    // The window was hidden to make way for the installer.
    if (restart) await backend().showWindow();
    sayWhenOpen({ message: 'The update could not be installed. Settings, About says why.', failed: true });
  }
  return true;
}

function sayWhenOpen(toast: Toast): void {
  const stop = useStore.subscribe(({ phase, showToast }) => {
    if (phase !== 'ready') return;
    stop();
    showToast(toast);
  });
}

/** Whether Nodara may restart now without taking anything away from somebody. */
export function mayRestart(quietFor: number): boolean {
  const { step, stuck } = updates();
  const { phase, unkeptKey, locking, prefs, view } = useStore.getState();
  if (!prefs.updates || step !== 'ready' || stuck || unkeptKey || locking || phase === 'setup') return false;
  // What is filled in for a new book is not saved before the book is made.
  if (phase === 'ready' && view.kind === 'books' && view.adding) return false;
  return quietFor >= (phase === 'ready' ? AWAY.open : AWAY.locked);
}

/** Keeps Nodara up to date by itself while that is switched on. Runs for as long as the window does. */
export function keepUpToDate(): void {
  let touched = Date.now();
  let lookAt = touched + FIRST_LOOK_MS;
  const seen = () => (touched = Date.now());
  for (const name of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) {
    window.addEventListener(name, seen, { passive: true, capture: true });
  }
  // The clock is read again and again, because one long timer would sleep along with the computer.
  setInterval(() => {
    const now = Date.now();
    if (mayRestart(now - touched)) void installUpdate();
    else if (now >= lookAt && useStore.getState().prefs.updates) {
      lookAt = now + LOOK_AGAIN;
      void lookForUpdate().then(() => {
        if (!updates().problem) lookAt = Date.now() + LOOK_EVERY;
      });
    }
  }, 2_000);
}

/** Notes down which version runs. True when it was restarted for an update behind another window. */
export function startedVersion(): boolean {
  const before = localStorage.getItem(VERSION);
  const behind = localStorage.getItem(BEHIND) !== null;
  localStorage.setItem(VERSION, __APP_VERSION__);
  localStorage.removeItem(BEHIND);
  if (localStorage.getItem(TRIED) === __APP_VERSION__) localStorage.removeItem(TRIED);
  if (before && before !== __APP_VERSION__) {
    sayWhenOpen({ message: `Nodara is now version ${__APP_VERSION__}.` });
  }
  return behind;
}
