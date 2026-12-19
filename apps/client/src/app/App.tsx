import { useEffect } from 'react';
import { QuickCapture } from '../features/capture/QuickCapture';
import { GraphView } from '../features/graph/GraphView';
import { Home } from '../features/home/Home';
import { NotesView } from '../features/notes/NotesView';
import { SearchPalette } from '../features/search/SearchPalette';
import { Settings } from '../features/settings/Settings';
import { Tour } from '../features/tour/Tour';
import { Setup } from '../features/vault/Setup';
import { Unlock } from '../features/vault/Unlock';
import { Sidebar } from './Sidebar';
import { useStore } from './store';

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey) return;
      const state = useStore.getState();
      const key = event.key.toLowerCase();
      if (key === 'k' && !event.shiftKey) {
        event.preventDefault();
        state.setSearchOpen(!state.searchOpen);
      } else if (key === 'n' && event.shiftKey) {
        event.preventDefault();
        state.setCaptureOpen(true);
      } else if (key === 'n') {
        event.preventDefault();
        void state.createNote().then((note) => state.openNote(note.id));
      } else if (key === 'g' && !event.shiftKey) {
        event.preventDefault();
        state.go({ kind: 'graph' });
      } else if (key === 'l' && event.shiftKey) {
        event.preventDefault();
        void state.lock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Workspace() {
  const view = useStore((state) => state.view);
  const captureOpen = useStore((state) => state.captureOpen);
  const searchOpen = useStore((state) => state.searchOpen);
  const tourOpen = useStore((state) => state.tourOpen);
  const toast = useStore((state) => state.toast);
  const openNote = useStore((state) => state.openNote);
  useGlobalShortcuts();

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        {view.kind === 'home' && <Home />}
        {view.kind === 'notes' && <NotesView filter={view.filter} />}
        {view.kind === 'graph' && <GraphView focusId={view.focusId} />}
        {view.kind === 'settings' && <Settings tab={view.tab} />}
      </main>
      {searchOpen && <SearchPalette />}
      {captureOpen && <QuickCapture />}
      {tourOpen && <Tour />}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.noteId && (
            <button type="button" className="btn-text" onClick={() => openNote(toast.noteId!)}>
              Open
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function App() {
  const phase = useStore((state) => state.phase);
  if (phase === 'setup') return <Setup />;
  if (phase === 'locked') return <Unlock />;
  if (phase === 'ready') return <Workspace />;
  return null;
}
