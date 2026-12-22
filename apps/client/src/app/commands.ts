import { dayKey } from '../lib/text';
import type { GraphMode, Palette } from '../lib/types';
import { GRAPH_MODES, report, useStore } from './store';

export interface Command {
  id: string;
  label: string;
  keys?: string;
  /** Extra words people may type for it. */
  words?: string;
  run(): void;
}

export const GRAPH_LABEL: Record<GraphMode, string> = {
  galaxy: 'Galaxy',
  network: 'Network',
  clusters: 'Clusters',
  radial: 'Radial',
  mindmap: 'Mind map',
  timeline: 'Timeline',
};

export const PALETTE_LABEL: Record<Palette, string> = {
  marine: 'Marine',
  bordeaux: 'Bordeaux',
  cobalt: 'Cobalt',
  saffron: 'Saffron',
  mist: 'Mist',
};

/** Starts a note that belongs to whatever list is open. */
export async function newNoteHere(): Promise<void> {
  const state = useStore.getState();
  const filter = state.view.kind === 'notes' ? state.view.filter : null;
  const note = await state.createNote({
    folderId: filter?.type === 'folder' ? filter.id : null,
    tags: filter?.type === 'tag' ? [filter.tag] : [],
    favorite: filter?.type === 'favorites',
  });
  if (filter && ['folder', 'tag', 'favorites', 'all'].includes(filter.type)) state.select(note.id);
  else state.openNote(note.id);
}

export function commands(): Command[] {
  const state = useStore.getState();
  const { go, setPref, selectedId, notes, view } = state;
  const selected = selectedId && !notes[selectedId]?.book ? notes[selectedId] : undefined;
  const list: Command[] = [
    { id: 'new', label: 'New note', keys: 'Ctrl N', run: () => report(newNoteHere()) },
    { id: 'capture', label: 'Quick capture', keys: 'Ctrl Shift N', words: 'inbox', run: () => state.setCaptureOpen(true) },
    { id: 'daily', label: "Open today's note", words: 'daily journal', run: () => report(state.openDay(dayKey())) },
    { id: 'home', label: 'Go to Home', keys: 'Ctrl 1', words: 'today', run: () => go({ kind: 'home' }) },
    { id: 'notes', label: 'Go to Notes', keys: 'Ctrl 2', run: () => go({ kind: 'notes', filter: { type: 'all' } }) },
    { id: 'tasks', label: 'Go to Tasks', keys: 'Ctrl 3', words: 'todo', run: () => go({ kind: 'tasks' }) },
    { id: 'calendar', label: 'Go to Calendar', keys: 'Ctrl 4', run: () => go({ kind: 'calendar' }) },
    { id: 'graph', label: 'Go to Graph', keys: 'Ctrl 5', words: 'mind map 3d', run: () => go({ kind: 'graph' }) },
    { id: 'books', label: 'Go to Books', keys: 'Ctrl 6', words: 'novel studio shelf', run: () => go({ kind: 'books' }) },
    { id: 'new-book', label: 'New book', words: 'novel thesis memoir write', run: () => go({ kind: 'books', adding: true }) },
    { id: 'favorites', label: 'Show favorites', words: 'starred', run: () => go({ kind: 'notes', filter: { type: 'favorites' } }) },
    { id: 'inbox', label: 'Go to Inbox', run: () => go({ kind: 'notes', filter: { type: 'inbox' } }) },
    { id: 'trash', label: 'Go to Trash', run: () => go({ kind: 'notes', filter: { type: 'trash' } }) },
    { id: 'typing', label: state.prefs.typing === 'english' ? 'Type in Sinhala' : 'Type in English', keys: 'Ctrl Space', words: 'singlish wijesekara unicode', run: () => state.setTyping(state.prefs.typing === 'english' ? state.prefs.sinhala : 'english') },
    { id: 'sinhala-keys', label: 'Show the Sinhala keys', words: 'keyboard wijesekara singlish', run: () => state.setKeysOpen(true) },
    { id: 'light', label: 'Use the light theme', run: () => setPref('theme', 'light') },
    { id: 'dark', label: 'Use the dark theme', run: () => setPref('theme', 'dark') },
    { id: 'settings', label: 'Open settings', keys: 'Ctrl ,', run: () => go({ kind: 'settings', tab: 'appearance' }) },
    { id: 'data', label: 'Back up or export', words: 'import markdown json', run: () => go({ kind: 'settings', tab: 'data' }) },
    { id: 'keys', label: 'Keyboard shortcuts', words: 'help keys', run: () => go({ kind: 'settings', tab: 'keys' }) },
    { id: 'tour', label: 'Take the tour', words: 'help welcome', run: () => state.setTourOpen(true) },
    { id: 'lock', label: 'Lock the vault', keys: 'Ctrl Shift L', run: () => report(state.lock()) },
    ...GRAPH_MODES.map((mode) => ({
      id: `graph-${mode}`,
      label: `Graph as ${GRAPH_LABEL[mode].toLowerCase()}`,
      words: 'mind map view',
      run: () => {
        setPref('graphMode', mode);
        go({ kind: 'graph' });
      },
    })),
    ...(Object.keys(PALETTE_LABEL) as Palette[]).map((palette) => ({
      id: `palette-${palette}`,
      label: `Colour theme: ${PALETTE_LABEL[palette]}`,
      words: 'palette color',
      run: () => setPref('palette', palette),
    })),
  ];
  if (selectedId && notes[selectedId]?.book && view.kind === 'book' && view.tab === 'write') {
    list.unshift({ id: 'focus', label: state.focused ? 'Leave focus' : 'Focus on this page', keys: 'Ctrl .', run: () => state.setFocused(!state.focused) });
  }
  if (selected && selected.deletedAt === null) {
    list.unshift(
      { id: 'focus', label: state.focused ? 'Leave focus' : 'Focus on this note', keys: 'Ctrl .', run: () => state.setFocused(!state.focused) },
      {
        id: 'favorite',
        label: selected.favorite ? 'Remove from favorites' : 'Add to favorites',
        run: () => state.updateNote(selected.id, { favorite: !selected.favorite }, false),
      },
      { id: 'around', label: 'See this note in the graph', words: 'mind map', run: () => go({ kind: 'graph', focusId: selected.id }) },
      { id: 'bin', label: 'Move this note to trash', words: 'delete', run: () => report(state.trashNote(selected.id)) },
    );
  }
  return list;
}

export function findCommands(query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands().filter((command) => {
    const terms = `${command.label} ${command.words ?? ''}`.toLowerCase().split(/[\s:]+/);
    return words.every((word) => terms.some((term) => term.startsWith(word)));
  });
}
