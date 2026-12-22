import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import '@fontsource-variable/onest/wght.css';
import '@fontsource/commit-mono/400.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/frame.css';
import './styles/home.css';
import './styles/graph.css';
import './styles/notes.css';
import './styles/plan.css';
import './styles/books.css';
import './styles/settings.css';
import './styles/gate.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { useStore } from './app/store';
import { Titlebar } from './app/Titlebar';
import { installUpdate, keepUpToDate, startedVersion, useUpdates } from './app/updates';
import { backend, initBackend } from './lib/backend';
import { messageOf } from './lib/text';

const root = createRoot(document.getElementById('root')!);

/** Everything goes to disk before the window closes. Only the person can decide to lose something. */
async function mayClose(): Promise<boolean> {
  const { phase, settle, unkeptKey } = useStore.getState();
  if (unkeptKey) {
    return backend().confirm('This recovery key is shown only once. Close Nodara without keeping it?', 'Close anyway');
  }
  if (phase !== 'ready' || (await settle())) {
    // Nobody is waiting for the app now, so this is the best moment for an update.
    if (useUpdates.getState().step !== 'ready') return true;
    await installUpdate(false);
    // Still here, so it did not work. The window closes all the same if nothing is left to save.
    if (useStore.getState().phase !== 'ready' || (await settle())) return true;
  }
  return backend().confirm('Your last changes could not be saved. Close Nodara and lose them?', 'Close and lose them');
}

/**
 * The page must never load again or lead elsewhere: unsaved edits, and the recovery key while it
 * is on screen, exist only in it. The reload keys are switched off in tauri.conf.json.
 */
function stayOnPage(): void {
  // The menu of a page offers Refresh. The menu of a text field and of selected text does not.
  window.addEventListener('contextmenu', (event) => {
    const editable = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]');
    if (!editable && getSelection()?.isCollapsed !== false) event.preventDefault();
  });
  // A file dropped where nothing takes it would open in place of the app.
  for (const name of ['dragover', 'drop'] as const) {
    window.addEventListener(name, (event) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    });
  }
}

function CannotStart({ error }: { error: unknown }) {
  return (
    <p style={{ maxWidth: 640, padding: 24, lineHeight: 1.6, overflowWrap: 'anywhere' }}>
      Nodara could not start. {messageOf(error)}
    </p>
  );
}

initBackend()
  .then(async (native) => {
    stayOnPage();
    // The window starts hidden so it never shows an unstyled frame. After an update that nobody
    // was watching, it waits in the taskbar instead of covering whatever they are doing.
    const unwatched = startedVersion();
    void (unwatched ? native.minimizeWindow() : Promise.resolve()).then(() => native.showWindow());
    // A vault from a newer version cannot be opened by this one, so this comes before opening it.
    keepUpToDate();
    await native.onClose(mayClose);
    await native.onQuickCapture(() => {
      if (useStore.getState().phase === 'ready') useStore.getState().setCaptureOpen(true);
    });
    try {
      await useStore.getState().boot();
    } catch (error) {
      // The window has no frame of its own, so without the title bar it could not be moved or closed.
      root.render(
        <>
          <Titlebar bare />
          <CannotStart error={error} />
        </>,
      );
      return;
    }
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  })
  .catch((error: unknown) => root.render(<CannotStart error={error} />));
