import type { ImportResult, RawRecord, RecordKind, SavedMeta, ShortcutStatus } from './types';

/** Everything the interface asks of the native core. */
export interface Backend {
  vaultState(): Promise<{ exists: boolean; unlocked: boolean }>;
  vaultCreate(password: string): Promise<string>;
  vaultUnlock(password: string): Promise<void>;
  vaultRecover(recoveryKey: string, newPassword: string): Promise<void>;
  vaultChangePassword(current: string, next: string): Promise<void>;
  vaultLock(): Promise<void>;
  workspaceLoad(): Promise<{ documents: RawRecord[]; folders: RawRecord[]; damaged: string[] }>;
  recordSave(kind: RecordKind, id: string, payload: unknown, touch: boolean): Promise<SavedMeta>;
  documentTrash(id: string): Promise<number>;
  documentRestore(id: string): Promise<void>;
  recordPurge(kind: RecordKind, id: string): Promise<void>;
  exportWrite(directory: string, files: { path: string; content: string }[]): Promise<number>;
  importRead(paths: string[]): Promise<ImportResult>;
  textFileSave(path: string, content: string): Promise<void>;
  captureShortcut(): Promise<ShortcutStatus>;
  captureShortcutSet(accelerator: string): Promise<ShortcutStatus>;
  pickFolder(): Promise<string | null>;
  pickImportFiles(): Promise<string[]>;
  pickSavePath(defaultName: string): Promise<string | null>;
  confirm(message: string, action: string): Promise<boolean>;
  onQuickCapture(handler: () => void): Promise<() => void>;
  /** Runs `flush` before the window closes, so pending edits reach disk. */
  onClose(flush: () => Promise<void>): Promise<void>;
  showWindow(): Promise<void>;
}

async function createTauriBackend(): Promise<Backend> {
  const [{ invoke }, { listen }, { getCurrentWindow }, dialog] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/window'),
    import('@tauri-apps/plugin-dialog'),
  ]);
  const textFilters = [{ name: 'Markdown and text', extensions: ['md', 'markdown', 'txt'] }];

  return {
    vaultState: () => invoke('vault_state'),
    vaultCreate: (password) => invoke('vault_create', { password }),
    vaultUnlock: (password) => invoke('vault_unlock', { password }),
    vaultRecover: (recoveryKey, newPassword) => invoke('vault_recover', { recoveryKey, newPassword }),
    vaultChangePassword: (current, next) => invoke('vault_change_password', { current, next }),
    vaultLock: () => invoke('vault_lock'),
    workspaceLoad: () => invoke('workspace_load'),
    recordSave: (kind, id, payload, touch) => invoke('record_save', { kind, id, payload, touch }),
    documentTrash: (id) => invoke('document_trash', { id }),
    documentRestore: (id) => invoke('document_restore', { id }),
    recordPurge: (kind, id) => invoke('record_purge', { kind, id }),
    exportWrite: (directory, files) => invoke('export_write', { directory, files }),
    importRead: (paths) => invoke('import_read', { paths }),
    textFileSave: (path, content) => invoke('text_file_save', { path, content }),
    captureShortcut: () => invoke('capture_shortcut'),
    captureShortcutSet: (accelerator) => invoke('capture_shortcut_set', { accelerator }),
    pickFolder: async () => {
      const picked = await dialog.open({ directory: true, multiple: false });
      return typeof picked === 'string' ? picked : null;
    },
    pickImportFiles: async () => {
      const picked = await dialog.open({ multiple: true, filters: textFilters });
      if (!picked) return [];
      return Array.isArray(picked) ? picked : [picked];
    },
    pickSavePath: (defaultName) => dialog.save({ defaultPath: defaultName }),
    confirm: (message, action) =>
      dialog.ask(message, { title: 'Nodara', kind: 'warning', okLabel: action, cancelLabel: 'Cancel' }),
    onQuickCapture: (handler) => listen('quick-capture', handler),
    onClose: async (flush) => {
      // Tauri closes the window once this handler settles.
      await getCurrentWindow().onCloseRequested(flush);
    },
    showWindow: () => getCurrentWindow().show(),
  };
}

let instance: Backend | null = null;

export async function initBackend(): Promise<Backend> {
  if ('__TAURI_INTERNALS__' in window) {
    instance = await createTauriBackend();
  } else if (import.meta.env.DEV) {
    // Design inspection in a plain browser. Never part of a release build.
    instance = (await import('./backend.fixture')).createFixtureBackend();
  } else {
    throw new Error('Nodara must run inside its desktop shell.');
  }
  return instance;
}

export function backend(): Backend {
  if (!instance) throw new Error('Backend used before it was initialised.');
  return instance;
}
