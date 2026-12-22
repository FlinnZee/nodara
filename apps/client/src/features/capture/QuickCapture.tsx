import { isWritten, report, useStore } from '../../app/store';
import { useReturnFocus } from '../../lib/focus';

/** A fast capture sheet. Anything saved here lands in the inbox; closing it keeps what was typed. */
export function QuickCapture() {
  const draft = useStore((state) => state.draft);
  const { capture, setCaptureOpen, setDraft } = useStore.getState();
  useReturnFocus();
  const close = () => setCaptureOpen(false);
  const written = isWritten(draft);
  const save = () => report(capture());

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div
        className="dialog capture"
        role="dialog"
        aria-modal="true"
        aria-label="Quick capture"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
          if (event.key === 'Enter' && event.ctrlKey) save();
        }}
      >
        <input className="capture-title" aria-label="Title" placeholder="Title, if it has one" value={draft.title} onChange={(event) => setDraft({ title: event.target.value })} />
        <textarea aria-label="Note" placeholder="Write it down before it goes" autoFocus value={draft.text} onChange={(event) => setDraft({ text: event.target.value })} />
        <footer>
          <input aria-label="Tags" placeholder="Tags" value={draft.tags} onChange={(event) => setDraft({ tags: event.target.value })} />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setDraft({ title: '', text: '', tags: '' });
              close();
            }}
          >
            {written ? 'Discard' : 'Cancel'}
          </button>
          <button type="button" className="btn btn-primary" title="Ctrl Enter" disabled={!written} onClick={save}>
            Save to inbox
          </button>
        </footer>
      </div>
    </div>
  );
}
