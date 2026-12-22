import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Release } from '../lib/types';

const core = vi.hoisted(() => {
  const listener = { addEventListener: () => undefined };
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    window: { ...listener, matchMedia: () => ({ matches: false, ...listener }) },
    document: { ...listener, documentElement: { dataset: {}, style: {} }, visibilityState: 'visible', hasFocus: () => core.focused },
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
    __APP_VERSION__: '0.4.0',
  });
  return {
    kept,
    focused: true,
    release: null as Release | null,
    offline: false,
    /** Whether the workspace took no input while the installer was started. */
    held: false,
    calls: [] as string[],
  };
});

vi.mock('../lib/backend', () => ({
  backend: () => ({
    updateCheck: async () => {
      core.calls.push('check');
      if (core.offline) throw 'Nodara could not reach GitHub.';
      return core.release;
    },
    updateDownload: async () => void core.calls.push('download'),
    updateInstall: async (restart: boolean) => {
      core.calls.push(`install ${restart}`);
      core.held = useStore.getState().locking;
      throw 'The update failed: no installer';
    },
    vaultLock: async () => void core.calls.push('lock'),
    showWindow: async () => void core.calls.push('show'),
  }),
}));

const { useStore } = await import('./store');
const { AWAY, installUpdate, lookForUpdate, mayRestart, startedVersion, useUpdates } = await import('./updates');

beforeEach(() => {
  core.kept.clear();
  Object.assign(core, { focused: true, release: { version: '0.4.1', notes: '' }, offline: false, calls: [] });
  useStore.setState({ phase: 'locked', unkeptKey: false, locking: false, toast: null });
  useStore.getState().setPref('updates', true);
  useUpdates.setState({ step: 'idle', release: null, checkedAt: null, problem: '', stuck: false });
});
afterEach(() => vi.restoreAllMocks());

describe('updates', () => {
  it('downloads a newer release and then waits for a quiet moment', async () => {
    await Promise.all([lookForUpdate(), lookForUpdate()]);
    expect(core.calls).toEqual(['check', 'download']);
    expect(useUpdates.getState()).toMatchObject({ step: 'ready', release: { version: '0.4.1' }, stuck: false });
    expect(mayRestart(AWAY.locked - 1)).toBe(false);
    expect(mayRestart(AWAY.locked)).toBe(true);
    useStore.setState({ phase: 'ready' });
    expect(mayRestart(AWAY.locked)).toBe(false);
    expect(mayRestart(AWAY.open)).toBe(true);
  });

  it('never restarts by itself when that could cost somebody something', async () => {
    await lookForUpdate();
    const long = AWAY.open * 10;
    expect(mayRestart(long)).toBe(true);
    useStore.setState({ unkeptKey: true });
    expect(mayRestart(long)).toBe(false);
    expect(await installUpdate()).toBe(false);
    useStore.setState({ unkeptKey: false, phase: 'setup' });
    expect(mayRestart(long)).toBe(false);
    useStore.setState({ phase: 'ready', view: { kind: 'books', adding: true } });
    expect(mayRestart(long)).toBe(false);
    useStore.setState({ phase: 'locked', view: { kind: 'home' } });
    useStore.getState().setPref('updates', false);
    expect(mayRestart(long)).toBe(false);
    expect(core.calls).toEqual(['check', 'download']);
  });

  it('keeps an update that is ready while GitHub cannot be reached', async () => {
    await lookForUpdate();
    core.offline = true;
    await lookForUpdate();
    expect(useUpdates.getState()).toMatchObject({ step: 'ready', problem: 'Nodara could not reach GitHub.' });
  });

  it('stays open when the last changes cannot be saved', async () => {
    await lookForUpdate();
    useStore.setState({ phase: 'ready', settle: async () => false });
    expect(await installUpdate()).toBe(false);
    expect(useUpdates.getState().step).toBe('ready');
    expect(useStore.getState()).toMatchObject({ phase: 'ready', locking: false, toast: { failed: true } });
    expect(core.calls).not.toContain('install true');
  });

  it('locks when the installer cannot be started, because the key is gone by then', async () => {
    await lookForUpdate();
    useStore.setState({ phase: 'ready', settle: async () => true });
    await installUpdate();
    expect(core.calls).toEqual(['check', 'download', 'install true', 'lock', 'show']);
    expect(core.held).toBe(true);
    expect(useStore.getState()).toMatchObject({ phase: 'locked', locking: false });
    expect(useUpdates.getState()).toMatchObject({ step: 'idle', problem: 'The update failed: no installer' });
    useStore.setState({ phase: 'ready' });
    expect(useStore.getState().toast).toMatchObject({ failed: true });
  });

  it('does not install the same release over and over', async () => {
    core.kept.set('nodara.updateTried', '0.4.1');
    await lookForUpdate();
    expect(useUpdates.getState()).toMatchObject({ step: 'ready', stuck: true });
    expect(mayRestart(AWAY.open)).toBe(false);
  });

  it('says once that it was updated, and stays behind when nobody was watching', () => {
    core.kept.set('nodara.version', '0.3.9');
    core.kept.set('nodara.updateTried', '0.4.0');
    core.kept.set('nodara.updateBehind', 'true');
    expect(startedVersion()).toBe(true);
    useStore.setState({ phase: 'ready' });
    expect(useStore.getState().toast?.message).toBe('Nodara is now version 0.4.0.');
    expect([...core.kept.keys()].filter((key) => key.startsWith('nodara.update'))).toEqual(['nodara.updates']);
    useStore.setState({ toast: null });
    expect(startedVersion()).toBe(false);
    useStore.setState({ phase: 'locked' });
    useStore.setState({ phase: 'ready' });
    expect(useStore.getState().toast).toBeNull();
  });
});
