import type { Folder } from './types';

/** Category colours for folders, tags and branches. Values live in tokens.css as --hue-*. */
export const HUES = ['blue', 'red', 'yellow', 'green', 'pink', 'teal', 'orange', 'plum'] as const;
export type Hue = (typeof HUES)[number] | 'grey';

/** A stable colour for a tag, folder or any other key: the same key always gets the same one. */
export function hueFor(key: string): Hue {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  // A final scramble, so short keys that differ by a letter still land on different colours.
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return HUES[(hash >>> 0) % HUES.length];
}

export const folderHue = (folder: Pick<Folder, 'id' | 'colour'>): Hue => folder.colour ?? hueFor(folder.id);

/** Sets --c, the colour an element and its children take their category colour from. */
export const hueClass = (hue: Hue): string => `hue-${hue}`;
