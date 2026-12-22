import { useEffect } from 'react';
import { Calendar } from '../features/calendar/Calendar';
import { QuickCapture } from '../features/capture/QuickCapture';
import { GraphView } from '../features/graph/GraphView';
import { Home } from '../features/home/Home';
import { NotesView } from '../features/notes/NotesView';
import { SearchPalette } from '../features/search/SearchPalette';
import { Settings } from '../features/settings/Settings';
import { Tasks } from '../features/tasks/Tasks';
import { Tour } from '../features/tour/Tour';
import { Setup } from '../features/vault/Setup';
import { Unlock } from '../features/vault/Unlock';
import type { View } from '../lib/types';
import { newNoteHere } from './commands';
import { Sidebar } from './Sidebar';
import { isCovered, report, useStore } from './store';
import { Titlebar } from './Titlebar';

const PLACES: Record<string, View> = {
  '1': { kind: 'home' },
  '2': { kind: 'notes', filter: { type: 'all' } },
  '3': { kind: 'tasks' },
  '4': { kind: 'calendar' },
  '5': { kind: 'graph' },
  ',': { kind: 'settings', tab: 'appearance' },
};

/** What Ctrl and a key do, or null when they mean nothing here. */
function actionFor(key: string, shift: boolean): (() => void) | null {
  const state = useStore.getState();
  if (shift) {
    if (key === 'l') return () => report(state.lock());
    return key === 'n' ? () => state.setCaptureOpen(true) : null;
  }
  if (key === 'k') return () => state.setSearchOpen(!state.searchOpen);
  if (key === 'n') return () => report(newNoteHere());
  if (key === 'g') return () => state.go({ kind: 'graph' });
  if (key === '.' && state.selectedId) return () => state.setFocused(!state.focused);
  return PLACES[key] ? () => state.go(PLACES[key]) : null;
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const state = useStore.getState();
      const covered = isCovered(state);
      if (event.key === 'Escape') {
        // An open menu, a dialog or the editor may be what Escape was meant for.
        const taken = event.defaultPrevented || covered || document.querySelector(':popover-open') !== null;
        if (state.focused && !taken) state.setFocused(false);
        return;
      }
      if (!event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const action = actionFor(key, event.shiftKey);
      if (!action) return;
      event.preventDefault();
      // Nothing may change unseen under a dialog. Locking always works, and Ctrl K closes its own.
      if (!covered || key === 'l' || (key === 'k' && state.searchOpen)) action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Locks the vault after a stretch without any input. */
function useAutoLock() {
  const autoLock = useStore((state) => state.prefs.autoLock);
  useEffect(() => {
    if (autoLock === 'never') return;
    let last = Date.now();
    const seen = () => (last = Date.now());
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, seen, { passive: true });
    // Checking the clock, instead of one long timer, still locks after the computer has slept.
    const timer = setInterval(() => {
      if (Date.now() - last >= Number(autoLock) * 60_000) report(useStore.getState().lock(true));
    }, 5000);
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, seen);
    };
  }, [autoLock]);
}

function Workspace() {
  const view = useStore((state) => state.view);
  const captureOpen = useStore((state) => state.captureOpen);
  const searchOpen = useStore((state) => state.searchOpen);
  const tourOpen = useStore((state) => state.tourOpen);
  const focused = useStore((state) => state.focused);
  const covered = useStore(isCovered);
  const toast = useStore((state) => state.toast);
  const { openNote, showToast } = useStore.getState();
  useGlobalShortcuts();
  useAutoLock();

  return (
    <div className={`shell${focused ? ' is-focused' : ''}`}>
      <Titlebar />
      <Sidebar />
      <main className="main" inert={covered}>
        {view.kind === 'home' && <Home />}
        {view.kind === 'notes' && <NotesView filter={view.filter} />}
        {view.kind === 'tasks' && <Tasks />}
        {view.kind === 'calendar' && <Calendar initialDay={view.day} />}
        {view.kind === 'graph' && <GraphView focusId={view.focusId} />}
        {view.kind === 'settings' && <Settings tab={view.tab} />}
      </main>
      {searchOpen && <SearchPalette />}
      {captureOpen && <QuickCapture />}
      {tourOpen && <Tour />}
      {toast && (
        <div className="toast" role="status" key={toast.message}>
          <span>{toast.message}</span>
          {toast.noteId && (
            <button type="button" onClick={() => openNote(toast.noteId!)}>
              Open
            </button>
          )}
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo!();
                showToast(null);
              }}
            >
              Undo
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
