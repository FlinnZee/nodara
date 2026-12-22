import type { Book } from '../../lib/book/model';
import { hueClass } from '../../lib/colour';
import { Picture } from './fields';

/** The cover: the picture somebody chose, or one set from the title in the colour of the book. */
export function Cover({ book }: { book: Pick<Book, 'title' | 'subtitle' | 'author' | 'cover' | 'hue'> }) {
  if (book.cover) return <Picture source={book.cover} alt="" className="cover" />;
  return (
    <span className={`cover is-set ${hueClass(book.hue)}`} aria-hidden="true">
      <strong>{book.title.trim() || 'Untitled book'}</strong>
      {book.subtitle.trim() && <span>{book.subtitle}</span>}
      {book.author.trim() && <em>{book.author}</em>}
    </span>
  );
}
