import type { JSONContent } from '@tiptap/react';
import { backend } from './backend';
import { newId } from './text';

/** Images live encrypted in the vault; documents refer to them as nodara-image:<id>. */
const SCHEME = 'nodara-image:';
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const imageSource = (id: string): string => SCHEME + id;
export const imageId = (src: string): string | null => (src.startsWith(SCHEME) ? src.slice(SCHEME.length) : null);

const urls = new Map<string, Promise<string>>();

/** Seals an image into the vault and returns the reference to put in a document. */
export async function storeImage(file: File): Promise<string> {
  const id = newId();
  const bytes = new Uint8Array(await file.arrayBuffer());
  await backend().attachmentSave(id, file.type, bytes);
  urls.set(id, Promise.resolve(URL.createObjectURL(file)));
  return imageSource(id);
}

/** A URL for showing an image, decrypted once and kept until the vault locks. */
export function imageUrl(id: string): Promise<string> {
  let url = urls.get(id);
  if (!url) {
    url = backend()
      .attachmentLoad(id)
      .then(({ type, bytes }) => URL.createObjectURL(new Blob([bytes as BlobPart], { type })));
    url.catch(() => urls.delete(id));
    urls.set(id, url);
  }
  return url;
}

export function forgetImages(): void {
  for (const url of urls.values()) void url.then(URL.revokeObjectURL, () => undefined);
  urls.clear();
}

export function imagesIn(doc: JSONContent): string[] {
  const ids: string[] = [];
  const visit = (node: JSONContent) => {
    const id = node.type === 'image' ? imageId(String(node.attrs?.src ?? '')) : null;
    if (id) ids.push(id);
    node.content?.forEach(visit);
  };
  visit(doc);
  return ids;
}
