import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../app/store';
import { diffLines } from '../../lib/diff';
import { formatDateTime, formatWhen, messageOf, wordCount } from '../../lib/text';
import type { Note, NoteVersion } from '../../lib/types';

/** Earlier versions of a note, each compared with what the note says now. */
export function History({ note, onRestored }: { note: Note; onRestored(): void }) {
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let gone = false;
    useStore
      .getState()
      .versions(note.id)
      .then(
        (found) => !gone && setVersions(found),
        (failure: unknown) => !gone && setError(messageOf(failure)),
      );
    return () => {
      gone = true;
    };
  }, [note.id]);

  const version = versions?.[chosen];
  const parts = useMemo(() => (version ? diffLines(version.text, note.text) : []), [version, note.text]);
  const same = parts.every((part) => part.kind === 'same');

  if (error) return <p className="history-empty error">{error}</p>;
  if (!versions) return <p className="history-empty quiet">Opening earlier versions</p>;
  if (!version) {
    return (
      <p className="history-empty quiet">
        No earlier versions yet. Nodara keeps one, encrypted, whenever you return to a note after ten minutes away and
        every ten minutes while you keep writing.
      </p>
    );
  }

  return (
    <div className="history">
      <ul className="history-list scroll" aria-label="Versions">
        {versions.map((item, index) => (
          <li key={item.savedAt}>
            <button type="button" aria-current={index === chosen ? 'true' : undefined} onClick={() => setChosen(index)}>
              <strong>{formatWhen(item.savedAt)}</strong>
              <span>{wordCount(item.text)} words</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="history-diff scroll">
        <header>
          <div>
            <h2>{formatDateTime(version.savedAt)}</h2>
            <p className="quiet">
              {same ? 'The text is the same as now.' : 'Struck lines were removed since. Marked lines were added.'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={note.deletedAt !== null}
            onClick={() => void useStore.getState().restoreVersion(note.id, version).then(onRestored, (failure: unknown) => setError(messageOf(failure)))}
          >
            Restore this version
          </button>
        </header>
        {parts.map((part, index) => (
          <p key={index} className={`diff is-${part.kind}`}>
            {part.kind === 'removed' ? <del>{part.text}</del> : part.kind === 'added' ? <ins>{part.text}</ins> : part.text}
          </p>
        ))}
      </div>
    </div>
  );
}
