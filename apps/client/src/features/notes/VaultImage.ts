import Image from '@tiptap/extension-image';
import { imageId, imageSource, imageUrl } from '../../lib/images';

const REFERENCE = 'data-vault-image';

/** Shows images from the vault. The document holds only a reference; the picture is decrypted for display. */
export const VaultImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        // Written under another name, or the browser would try to load the reference itself.
        renderHTML: ({ src }: { src?: unknown }) => {
          const id = imageId(String(src ?? ''));
          return id ? { [REFERENCE]: id } : { src };
        },
        parseHTML: (element: HTMLElement) => {
          const id = element.getAttribute(REFERENCE);
          return id ? imageSource(id) : element.getAttribute('src');
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: `img[${REFERENCE}]` }, ...(this.parent?.() ?? [])];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('figure');
      dom.className = 'note-image';
      const id = imageId(String(node.attrs.src ?? ''));
      const explain = (text: string) => {
        dom.classList.add('is-missing');
        dom.textContent = node.attrs.alt ? `${node.attrs.alt}. ${text}` : text;
      };
      if (!id) {
        explain('This picture is on the web. Nodara does not fetch it.');
        return { dom };
      }
      const picture = document.createElement('img');
      picture.alt = node.attrs.alt ?? '';
      dom.append(picture);
      imageUrl(id).then(
        (url) => (picture.src = url),
        () => {
          picture.remove();
          explain('This picture is not in the vault any more.');
        },
      );
      return { dom };
    };
  },
});
