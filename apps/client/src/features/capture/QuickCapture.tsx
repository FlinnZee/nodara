import { useState } from 'react';
import { useStore } from '../../app/store';

/** A fast capture sheet. Anything saved here lands in the inbox. */
export function QuickCapture() {
  const capture = useStore((state) => state.capture);
  const close = () => useStore.getState().setCaptureOpen(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [tags, setTags] = useState('');

  const canSave = title.trim().length > 0 || text.trim().length > 0;
  const save = () => {
    if (!canSave) return;
    const parsed = tags
      .split(/[,\s]+/)
      .map((tag) => tag.replace(/^#/, '').trim())
      .filter(Boolean);
    void capture({ title, text, tags: [...new Set(parsed)] });
  };

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Quick capture"
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
          if (event.key === 'Enter' && event.ctrlKey) save();
        }}
      >
        <div className="capture">
          <input
            className="capture-title"
            aria-label="Title"
            placeholder="Title (optional)"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <textarea
            aria-label="Note"
            placeholder="Capture a thought…"
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <input
            className="capture-tags"
            aria-label="Tags"
            placeholder="Tags, separated by spaces"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
        </div>
        <div className="capture-foot">
          <span className="kbd">Saves to Inbox · Ctrl Enter</span>
          <div className="button-row">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!canSave} onClick={save}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
