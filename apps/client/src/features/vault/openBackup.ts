import { useStore } from '../../app/store';
import { backend } from '../../lib/backend';

/** Asks for a backup file and brings it in. False when none was chosen. */
export async function openBackup(): Promise<boolean> {
  const path = await backend().pickBackupFile();
  if (!path) return false;
  await backend().backupRestore(path);
  await useStore.getState().boot();
  return true;
}
