import { backend } from './backend';

/** "Ctrl+Alt+Space" as people read it. */
export const spaced = (accelerator: string): string => accelerator.replace(/\+/g, ' ');

/** The keys that open quick capture from any app, or null while there are none that work. */
export async function captureKeys(): Promise<string | null> {
  try {
    const { accelerator, registered } = await backend().captureShortcut();
    return registered ? accelerator : null;
  } catch {
    return null;
  }
}
