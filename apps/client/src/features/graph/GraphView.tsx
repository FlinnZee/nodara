import { GitFork, Orbit, Radar, Waypoints, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { liveNotes, useStore } from '../../app/store';
import { Mark } from '../../components/Mark';
import { hueClass, hueFor, type Hue } from '../../lib/colour';
import { buildGraph } from '../../lib/graph';
import { formatCount, plural, snippet } from '../../lib/text';
import type { GraphMode } from '../../lib/types';
import { GraphCanvas } from './GraphCanvas';
import { GraphTree } from './GraphTree';
import { buildGraphData, hubOf, MAX_NODES, type ColourBy } from './model';

const MODES: { id: GraphMode; label: string; icon: ReactNode; hint: string }[] = [
  {
    id: 'galaxy',
    label: 'Galaxy',
    icon: <Orbit size={15} strokeWidth={1.6} />,
    hint: 'Drag to turn. Scroll to zoom. Click a note to select it, double-click to open.',
  },
  {
    id: 'network',
    label: 'Network',
    icon: <Waypoints size={15} strokeWidth={1.6} />,
    hint: 'Drag to move. Scroll to zoom. Click a note to select it, double-click to open.',
  },
  {
    id: 'radial',
    label: 'Radial',
    icon: <Radar size={15} strokeWidth={1.6} />,
    hint: 'Each ring is one link further from the centre. Click a note to centre the map on it.',
  },
  {
    id: 'mindmap',
    label: 'Mind map',
    icon: <GitFork size={15} strokeWidth={1.6} />,
    hint: 'Branches follow links outward from the centre. Click a note to centre the map on it.',
  },
];

const LEGEND_SIZE = 7;

export function GraphView({ focusId }: { focusId?: string }) {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const mode = useStore((state) => state.prefs.graphMode);
  const setPref = useStore((state) => state.setPref);
  const openNote = useStore((state) => state.openNote);
  const [colourBy, setColourBy] = useState<ColourBy>('folder');
  const [showUnlinked, setShowUnlinked] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(focusId ?? null);
  const [centreId, setCentreId] = useState<string | null>(focusId ?? null);

  const treeMode = mode === 'radial' || mode === 'mindmap';
  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);
  const data = useMemo(
    () => buildGraphData(live, folders, graph, colourBy, showUnlinked || treeMode),
    [live, folders, graph, colourBy, showUnlinked, treeMode],
  );

  useEffect(() => {
    if (!focusId) return;
    setSelectedId(focusId);
    setCentreId(focusId);
  }, [focusId]);

  const centre = (centreId && data.nodes.some((node) => node.id === centreId) ? centreId : null) ?? hubOf(data.nodes);
  const selected = data.nodes.find((node) => node.id === selectedId);
  const selectedNote = selected ? notes[selected.id] : undefined;
  const centreNode = data.nodes.find((node) => node.id === centre);

  const legend = useMemo(() => {
    const groups = new Map<string, { hue: Hue; count: number }>();
    for (const node of data.nodes) {
      const entry = groups.get(node.group) ?? { hue: node.hue, count: 0 };
      entry.count += 1;
      groups.set(node.group, entry);
    }
    return [...groups.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [data.nodes]);

  const focusOn = (id: string) => {
    setCentreId(id);
    setSelectedId(id);
  };

  return (
    <div className="graph">
      <header className="graph-bar">
        <h1>Graph</h1>
        <span className="count num">
          {plural(live.length, 'note')}, {plural(graph.edgeCount, 'link')}
        </span>
        <div className="segmented" role="group" aria-label="Map view">
          {MODES.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === mode} onClick={() => setPref('graphMode', item.id)}>
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {/* The tree views colour by branch, so these two controls apply to the flat and 3D maps only. */}
        {!treeMode && (
          <>
            <div className="segmented" role="group" aria-label="Colour notes by">
              <button type="button" aria-pressed={colourBy === 'folder'} onClick={() => setColourBy('folder')}>
                By folder
              </button>
              <button type="button" aria-pressed={colourBy === 'tag'} onClick={() => setColourBy('tag')}>
                By tag
              </button>
            </div>
            <label className="check-row graph-toggle">
              <input type="checkbox" checked={showUnlinked} onChange={(event) => setShowUnlinked(event.target.checked)} />
              <span>Unlinked notes</span>
            </label>
          </>
        )}
      </header>

      <div className="graph-stage">
        {live.length === 0 ? (
          <div className="graph-empty">
            <Mark size={150} alive />
            <h2>Nothing to map yet</h2>
            <p>Write a few notes and link them with double square brackets. They will gather here.</p>
          </div>
        ) : treeMode ? (
          centre && (
            <GraphTree
              key={mode}
              nodes={data.nodes}
              adjacency={data.adjacency}
              focusId={centre}
              layout={mode}
              onFocus={focusOn}
              onOpen={openNote}
            />
          )
        ) : (
          <GraphCanvas
            nodes={data.nodes}
            edges={data.edges}
            mode={mode === 'galaxy' ? '3d' : '2d'}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onOpen={openNote}
            label={`Map of ${plural(data.nodes.length, 'note')} and their links`}
          />
        )}

        {live.length > 0 && (
          <>
            {!treeMode && (
            <div className="graph-legend">
              {legend.slice(0, LEGEND_SIZE).map(([group, entry]) => (
                <span key={group} className={`chip ${hueClass(entry.hue)}`}>
                  <i />
                  {group}
                  <span className="num">{entry.count}</span>
                </span>
              ))}
              {legend.length > LEGEND_SIZE && <span className="chip">{legend.length - LEGEND_SIZE} more</span>}
            </div>
            )}
            <p className="graph-hint">
              {treeMode && centreNode?.degree === 0
                ? 'This note has no links yet. Link it from another note, or choose a linked note to centre the map.'
                : MODES.find((item) => item.id === mode)?.hint}
              {!treeMode && data.omitted > 0 &&
                ` Showing the ${formatCount(MAX_NODES)} most linked notes; ${formatCount(data.omitted)} are left out.`}
            </p>
          </>
        )}

        {selected && selectedNote && (
          <aside className={`graph-card ${hueClass(selected.hue)}`} key={selected.id} aria-label="Selected note">
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setSelectedId(null)}>
              <X size={16} strokeWidth={1.5} />
            </button>
            <span className="chip">{selected.group}</span>
            <h2>{selected.title}</h2>
            <p className="snippet">{snippet(selectedNote, 180) || 'No text yet'}</p>
            {selectedNote.tags.length > 0 && (
              <div className="tags">
                {selectedNote.tags.slice(0, 4).map((tag) => (
                  <span key={tag} className={`chip ${hueClass(hueFor(tag))}`}>
                    {tag}
                  </span>
                ))}
              </div>
            )}
            <p className="counts num">
              {plural(graph.outgoing.get(selected.id)?.length ?? 0, 'link')} out,{' '}
              {formatCount(graph.incoming.get(selected.id)?.length ?? 0)} in
            </p>
            <div className="button-row">
              <button type="button" className="btn btn-primary" onClick={() => openNote(selected.id)}>
                Open note
              </button>
              {!treeMode && selected.degree > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    focusOn(selected.id);
                    setPref('graphMode', 'mindmap');
                  }}
                >
                  Mind map from here
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
