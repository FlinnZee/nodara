export const HUES = ['violet', 'blue', 'cyan', 'green', 'amber', 'orange', 'rose', 'red'] as const;
export type Hue = (typeof HUES)[number] | 'slate' | 'accent';

/** A stable hue for a tag, folder or any other key: the same key always gets the same colour. */
export function hueFor(key: string): Hue {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  // A final scramble, so short keys that differ by a letter still land on different hues.
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return HUES[(hash >>> 0) % HUES.length];
}

export const hueClass = (hue: Hue): string => `hue-${hue}`;
