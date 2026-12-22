import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Mark } from '../components/Mark';
import { TypingSwitch } from '../features/typing/TypingSwitch';
import { UpdateChip } from '../features/updates/Updates';
import { backend } from '../lib/backend';
import { useStore } from './store';

/** Nodara draws its own window frame, so the sidebar and the title bar are one field of colour. */
export function Titlebar({ bare = false }: { bare?: boolean }) {
  const [maximized, setMaximized] = useState(false);
  const saveState = useStore((state) => state.saveState);
  const locking = useStore((state) => state.locking);
  const ready = useStore((state) => state.phase === 'ready');

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void backend()
      .onMaximized(setMaximized)
      .then((unlisten) => {
        if (gone) unlisten();
        else stop = unlisten;
      });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-name" data-tauri-drag-region>
        <Mark size={22} />
        Nodara
      </div>
      <div className="titlebar-end" data-tauri-drag-region>
        {!bare && (
          <span className={`save-state${saveState === 'error' ? ' is-error' : ''}`} role="status">
            {locking ? 'Locking' : saveState === 'saving' ? 'Saving' : saveState === 'error' ? 'Not saved, trying again' : 'Saved'}
          </span>
        )}
        {!bare && ready && <UpdateChip />}
        {!bare && ready && <TypingSwitch />}
        <div className="window-buttons">
          <button type="button" aria-label="Minimise" onClick={() => void backend().minimizeWindow()}>
            <Icon name="minimise" size={14} />
          </button>
          <button type="button" aria-label={maximized ? 'Restore' : 'Maximise'} onClick={() => void backend().toggleMaximizeWindow()}>
            <Icon name={maximized ? 'restore' : 'maximise'} size={13} />
          </button>
          <button type="button" className="is-close" aria-label="Close" onClick={() => void backend().closeWindow()}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    </header>
  );
}
