import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from '../lib/backend';
import { plainText } from '../lib/text';
import type { RawRecord } from '../lib/types';

/** A backend that keeps records in memory and can be told to fail or to wait. */
const core = vi.hoisted(() => {
  const listener = { addEventListener: () => undefined };
  Object.assign(globalThis, {
    window: { ...listener, matchMedia: () => ({ matches: false, ...listener }) },
    document: { ...listener, documentElement: { dataset: {} }, visibilityState: 'hidden' },
    localStorage: { getItem: () => null, setItem: () => undefined },
  });
  return {
    saved: [] as { id: string; payload: { title?: string; folderId?: string | null } }[],
    purged: [] as string[],
    locked: false,
    failing: false,
    answer: false,
    gate: null as Promise<void> | null,
    documents: [] as RawRecord[],
    folders: [] as RawRecord[],
  };
});

vi.mock('../lib/backend', () => {
  const fake: Partial<Backend> = {
    workspaceLoad: async () => ({ documents: core.documents, folders: core.folders, damaged: [] }),
    recordSave: async (_kind, id, payload) => {
      if (core.gate) await core.gate;
      if (core.failing) throw 'Storage error: disk full';
      core.saved.push({ id, payload: payload as { title?: string } });
      return { revision: core.saved.length, createdAt: 1, updatedAt: 1 };
    },
    vaultLock: async () => void (core.locked = true),
    documentsPurge: async (ids) => void core.purged.push(...ids),
    folderPurge: async (id) => void core.purged.push(id),
    confirm: async () => core.answer,
  };
  return { backend: () => fake };
});

const { beforeSaving, finishFirst, isCovered, report, useStore } = await import('./store');
const store = () => useStore.getState();
const record = (id: string, payload: object): RawRecord => ({ id, revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, payload });

beforeEach(async () => {
  Object.assign(core, { saved: [], purged: [], locked: false, failing: false, answer: false, gate: null });
  core.documents = [record('a', { title: 'A', folderId: 'f' }), record('b', { title: 'B' })];
  core.folders = [record('f', { name: 'Drafts', parentId: null })];
  useStore.setState({ phase: 'loading', draft: { title: '', text: '', tags: '' }, toast: null });
  await store().enterWorkspace();
});
afterEach(async () => {
  core.failing = false;
  await store().flush();
});

describe('saving', () => {
  it('says when an edit could not be saved, and saves it later', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    expect(await store().flush()).toBe(false);
    expect(store().saveState).toBe('error');
    core.failing = false;
    expect(await store().flush()).toBe(true);
    expect(store().saveState).toBe('saved');
    expect(core.saved.at(-1)?.payload.title).toBe('Edited');
  });

  it('waits for a save that is already on its way and lands the newest text last', async () => {
    let open = () => undefined as void;
    core.gate = new Promise((resolve) => (open = resolve));
    store().updateNote('a', { title: 'First' });
    const first = store().flush();
    // Long enough for the first save to have reached the backend.
    await new Promise((resolve) => setTimeout(resolve));
    store().updateNote('a', { title: 'Second' });
    const second = store().flush();
    core.gate = null;
    open();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(core.saved.map(({ payload }) => payload.title)).toEqual(['First', 'Second']);
  });

  it('takes the last keystrokes from an editor that holds them back', async () => {
    const release = beforeSaving(() => store().updateNote('a', { title: 'Typed just now' }));
    await store().flush();
    release();
    expect(core.saved.at(-1)?.payload.title).toBe('Typed just now');
  });
});

describe('locking', () => {
  it('keeps the vault open rather than lose an edit when nobody is there to ask', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    core.answer = true;
    await store().lock(true);
    expect([store().phase, core.locked]).toEqual(['ready', false]);
    expect(store().notes.a.title).toBe('Edited');
    expect(store().toast?.failed).toBe(true);
  });

  it('loses an edit only when told to', async () => {
    store().updateNote('a', { title: 'Edited' });
    core.failing = true;
    await store().lock();
    expect(store().phase).toBe('ready');
    core.answer = true;
    await store().lock();
    expect([store().phase, core.locked, Object.keys(store().notes)]).toEqual(['locked', true, []]);
  });

  it('takes no more input from the moment it starts to lock', async () => {
    let open = () => undefined as void;
    core.gate = new Promise((resolve) => (open = resolve));
    store().setSearchOpen(true);
    store().updateNote('a', { title: 'Last words' });
    const locked = store().lock();
    expect(isCovered(store())).toBe(true);
    expect(store().searchOpen).toBe(false);
    store().setCaptureOpen(true);
    expect(store().captureOpen).toBe(false);
    open();
    await locked;
    expect(core.saved.at(-1)?.payload.title).toBe('Last words');
    expect([store().phase, store().locking]).toEqual(['locked', false]);
  });

  it('waits for a backup or a new note that is still being written', async () => {
    let open = () => undefined as void;
    const written: string[] = [];
    const backup = new Promise<void>((resolve) => (open = resolve)).then(() => void written.push('backup'));
    void finishFirst(backup);
    const locked = store().lock().then(() => written.push('locked'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(core.locked).toBe(false);
    open();
    await locked;
    expect(written).toEqual(['backup', 'locked']);
  });

  it('does not wait for ever on work that failed', async () => {
    const failed = finishFirst(Promise.reject(new Error('disk full')));
    await expect(failed).rejects.toThrow();
    await store().lock();
    expect(core.locked).toBe(true);
  });

  it('files an unfinished capture in the inbox', async () => {
    store().setDraft({ text: 'Half a thought', tags: '#idea, later' });
    await store().lock();
    expect(store().phase).toBe('locked');
    expect(core.saved.at(-1)?.payload).toMatchObject({ inbox: true, tags: ['idea', 'later'] });
    expect(store().draft.text).toBe('');
  });
});

describe('the workspace', () => {
  it('keeps the words of a capture that could not be saved', async () => {
    store().setDraft({ text: 'Do not lose me' });
    core.failing = true;
    await expect(store().capture()).rejects.toBe('Storage error: disk full');
    expect(store().draft.text).toBe('Do not lose me');
  });

  it('starts one daily note however often it is asked', async () => {
    await Promise.all([store().openDay('2026-12-24'), store().openDay('2026-12-24')]);
    expect(Object.values(store().notes).filter((note) => note.daily === '2026-12-24')).toHaveLength(1);
  });

  it('adds a task to a daily note that is still being started', async () => {
    await Promise.all([store().addTask('Salt', null), store().addTask('Rope', '2026-12-24')]);
    const daily = Object.values(store().notes).filter((note) => note.daily);
    expect(daily.map((note) => plainText(note.doc))).toEqual(['Salt\nRope @2026-12-24']);
  });

  it('moves notes out of a folder before removing it, and keeps edits made meanwhile', async () => {
    const removing = store().deleteFolder('f');
    store().updateNote('a', { title: 'Edited meanwhile' });
    await removing;
    expect(store().notes.a).toMatchObject({ title: 'Edited meanwhile', folderId: null });
    await store().flush();
    expect(core.saved.at(-1)).toMatchObject({ id: 'a', payload: { title: 'Edited meanwhile', folderId: null } });
    expect(core.purged).toEqual(['f']);
  });

  it('leaves a folder alone when its notes could not be moved', async () => {
    core.failing = true;
    await expect(store().deleteFolder('f')).rejects.toThrow('the folder is still there');
    expect(store().folders).toHaveLength(1);
    expect(core.purged).toEqual([]);
  });

  it('deletes nothing while an edit is unsaved', async () => {
    store().updateNote('b', { title: 'Edited' });
    core.failing = true;
    await expect(store().purgeNotes(['a'])).rejects.toThrow('nothing was deleted');
    expect(Object.keys(store().notes)).toEqual(['a', 'b']);
    core.failing = false;
    await store().purgeNotes(['a']);
    expect(core.purged).toEqual(['a']);
    expect(Object.keys(store().notes)).toEqual(['b']);
  });

  it('shows what went wrong with something nothing waits for', async () => {
    report(Promise.reject('Storage error: disk full'));
    await Promise.resolve();
    await Promise.resolve();
    expect(store().toast).toEqual({ message: 'Storage error: disk full', failed: true });
  });
});
