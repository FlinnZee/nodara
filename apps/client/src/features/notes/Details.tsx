import type { JSONContent } from '@tiptap/react';
import { useMemo } from 'react';
import { useStore } from '../../app/store';
import { linkFirstMention, unlinkedMentions } from '../../lib/mentions';
import { displayTitle, formatDateTime, plainText } from '../../lib/text';
import type { Note } from '../../lib/types';
import type { SheetProps } from './NoteSheet';

function headingsOf(doc: JSONContent): { level: number; text: string }[] {
  return (doc.content ?? [])
    .filter((node) => node.type === 'heading')
    .map((node) => ({ level: Number(node.attrs?.level ?? 1), text: plainText({ type: 'doc', content: [node] }) }))
    .filter((heading) => heading.text);
}

function showHeading(index: number): void {
  const headings = [...document.querySelectorAll('.sheet:not(.is-beside) .prose :is(h1, h2, h3, h4, h5, h6)')].filter(
    (heading) => heading.textContent?.trim(),
  );
  headings[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** What a note contains and what it is joined to. */
export function Details({ note, graph, live }: SheetProps) {
  const { openNote, updateNote, go } = useStore.getState();
  const byId = useMemo(() => new Map(live.map((item) => [item.id, item])), [live]);
  const known = (ids: string[] | undefined) => (ids ?? []).map((id) => byId.get(id)).filter((item) => item !== undefined);
  const outgoing = known(graph.outgoing.get(note.id));
  const incoming = known(graph.incoming.get(note.id));
  const missing = graph.unresolved.get(note.id) ?? [];
  const mentions = useMemo(() => unlinkedMentions(note, live), [note.title, live]);
  const headings = useMemo(() => headingsOf(note.doc), [note.doc]);

  const list = (items: Note[]) => (
    <ul className="plain-list">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" onClick={() => openNote(item.id)}>
            {displayTitle(item)}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <aside className="details scroll" aria-label="Outline and links">
      {headings.length > 0 && (
        <section>
          <h2>Outline</h2>
          <ul className="plain-list">
            {headings.map((heading, index) => (
              <li key={index} style={{ paddingLeft: (heading.level - 1) * 12 }}>
                <button type="button" onClick={() => showHeading(index)}>
                  {heading.text}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Links to</h2>
        {outgoing.length + missing.length === 0 && <p className="quiet">Nothing yet. Type [[ in the note.</p>}
        {list(outgoing)}
        {missing.map((title) => (
          <p key={title} className="quiet">
            {title} (not written yet)
          </p>
        ))}
      </section>
      <section>
        <h2>Linked from</h2>
        {incoming.length === 0 ? <p className="quiet">No other note links here.</p> : list(incoming)}
      </section>
      {mentions.length > 0 && (
        <section>
          <h2>Mentioned, not linked</h2>
          <ul className="plain-list">
            {mentions.map((item) => (
              <li key={item.id} className="mention">
                <button type="button" onClick={() => openNote(item.id)}>
                  {displayTitle(item)}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => updateNote(item.id, { doc: linkFirstMention(item.doc, note.title) })}
                >
                  Link
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {outgoing.length + incoming.length > 0 && (
        <button type="button" className="btn" onClick={() => go({ kind: 'graph', focusId: note.id })}>
          See it in the graph
        </button>
      )}
      <p className="quiet stamps">
        Written {formatDateTime(note.createdAt)}
        <br />
        Edited {formatDateTime(note.updatedAt)}
      </p>
    </aside>
  );
}
