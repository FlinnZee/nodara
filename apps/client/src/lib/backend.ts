import type { ExportFile, ImportResult, RawRecord, RecordKind, SavedMeta, ShortcutStatus } from './types';

/** A kind of file, as the open and save dialogs offer it. */
export interface FileKind {
  name: string;
  extensions: string[];
}

export const BACKUP_FILE: FileKind = { name: 'Nodara backup', extensions: ['nodara'] };

/** Everything the interface asks of the native core. */
export interface Backend {
  /** `replaceable`: the vault came from a backup and nothing has been written since, so another may take its place. */
  vaultState(): Promise<{ exists: boolean; unlocked: boolean; replaceable: boolean }>;
  vaultCreate(password: string): Promise<string>;
  vaultUnlock(password: string): Promise<void>;
  vaultRecover(recoveryKey: string, newPassword: string): Promise<void>;
  vaultChangePassword(current: string, next: string): Promise<void>;
  vaultLock(): Promise<void>;
  workspaceLoad(): Promise<{ documents: RawRecord[]; folders: RawRecord[]; damaged: string[] }>;
  recordSave(kind: RecordKind, id: string, payload: unknown, touch: boolean): Promise<SavedMeta>;
  documentTrash(id: string): Promise<number>;
  documentRestore(id: string): Promise<void>;
  folderPurge(id: string): Promise<void>;
  /** Deletes notes for good, with their versions and the images no other note or version shows. */
  documentsPurge(ids: string[]): Promise<void>;
  /** Earlier states of a note, newest first. */
  versionList(id: string): Promise<{ savedAt: number; payload: unknown }[]>;
  /** Keeps the saved state of a note as a version. */
  versionSnapshot(id: string): Promise<void>;
  attachmentSave(id: string, type: string, bytes: Uint8Array): Promise<void>;
  attachmentLoad(id: string): Promise<{ type: string; bytes: Uint8Array }>;
  /** Writes an encrypted copy of the whole vault. */
  backupWrite(path: string): Promise<void>;
  /** Brings a backup in on a device without a vault, or with a replaceable one. */
  backupRestore(path: string): Promise<void>;
  exportWrite(directory: string, files: ExportFile[]): Promise<number>;
  importRead(paths: string[]): Promise<ImportResult>;
  textFileSave(path: string, content: string): Promise<void>;
  captureShortcut(): Promise<ShortcutStatus>;
  captureShortcutSet(accelerator: string): Promise<ShortcutStatus>;
  pickFolder(): Promise<string | null>;
  pickImportFiles(): Promise<string[]>;
  pickBackupFile(): Promise<string | null>;
  /** Windows adds the extension when the person leaves it out. */
  pickSavePath(defaultName: string, kind: FileKind): Promise<string | null>;
  confirm(message: string, action: string): Promise<boolean>;
  onQuickCapture(handler: () => void): Promise<() => void>;
  /** Asks `mayClose` before the window closes, so pending edits reach the disk. False keeps it open. */
  onClose(mayClose: () => Promise<boolean>): Promise<void>;
  showWindow(): Promise<void>;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  /** Reports whether the window is maximised, now and on every change. */
  onMaximized(handler: (maximized: boolean) => void): Promise<() => void>;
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
    folderPurge: (id) => invoke('folder_purge', { id }),
    documentsPurge: (ids) => invoke('documents_purge', { ids }),
    versionList: (id) => invoke('version_list', { id }),
    versionSnapshot: (id) => invoke('version_snapshot', { id }),
    attachmentSave: (id, type, bytes) => invoke('attachment_save', bytes, { headers: { 'x-id': id, 'x-type': type } }),
    attachmentLoad: async (id) => {
      const framed = new Uint8Array(await invoke<ArrayBuffer>('attachment_load', { id }));
      const start = 1 + framed[0];
      return { type: new TextDecoder().decode(framed.subarray(1, start)), bytes: framed.subarray(start) };
    },
    backupWrite: (path) => invoke('backup_write', { path }),
    backupRestore: (path) => invoke('backup_restore', { path }),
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
    pickBackupFile: async () => {
      // A backup that was given another ending can still be found under all files.
      const filters = [BACKUP_FILE, { name: 'All files', extensions: ['*'] }];
      const picked = await dialog.open({ multiple: false, filters });
      return typeof picked === 'string' ? picked : null;
    },
    pickSavePath: (defaultName, kind) => dialog.save({ defaultPath: defaultName, filters: [kind] }),
    confirm: (message, action) =>
      dialog.ask(message, { title: 'Nodara', kind: 'warning', okLabel: action, cancelLabel: 'Cancel' }),
    onQuickCapture: (handler) => listen('quick-capture', handler),
    onClose: async (mayClose) => {
      // Tauri closes the window once this handler settles, unless it was told not to.
      await getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await mayClose())) event.preventDefault();
      });
    },
    showWindow: () => getCurrentWindow().show(),
    minimizeWindow: () => getCurrentWindow().minimize(),
    toggleMaximizeWindow: () => getCurrentWindow().toggleMaximize(),
    closeWindow: () => getCurrentWindow().close(),
    onMaximized: async (handler) => {
      const current = getCurrentWindow();
      const report = async () => handler(await current.isMaximized());
      await report();
      return current.onResized(() => void report());
    },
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
