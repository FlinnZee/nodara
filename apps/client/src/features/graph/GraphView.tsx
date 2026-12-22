import { useEffect, useMemo, useRef, useState } from 'react';
import { GRAPH_LABEL } from '../../app/commands';
import { GRAPH_MODES, liveNotes, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Mark } from '../../components/Mark';
import { Segmented } from '../../components/Segmented';
import { hueClass, hueFor, type Hue } from '../../lib/colour';
import { buildGraph } from '../../lib/graph';
import { formatCount, formatWhen, plural, snippet } from '../../lib/text';
import type { GraphMode } from '../../lib/types';
import { buildGraphData, hubOf, MAX_NODES, type ColourBy } from './data';
import { GraphCanvas, type MapHandle } from './GraphCanvas';
import { GraphTree } from './GraphTree';

const HINTS: Record<GraphMode, string> = {
  galaxy: 'Drag the space to turn it, or a note to move it. Scroll to zoom. Double-click a note to open it.',
  network: 'Drag a note and its links follow. Scroll to zoom. Double-click a note to open it.',
  clusters: 'One circle for each group, the largest in the middle. The most linked notes sit at the centre of a circle.',
  radial: 'Each ring is one link further from the centre. Click a note to centre the map on it.',
  mindmap: 'Branches follow links outward. Click a note to centre the map on it, or its button to fold the branch.',
  timeline: 'Notes stand over the day they were last edited. Lines join the ones that are linked.',
};

const LEGEND_SIZE = 7;

export function GraphView({ focusId }: { focusId?: string }) {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const mode = useStore((state) => state.prefs.graphMode);
  const { setPref, openNote } = useStore.getState();
  const [colourBy, setColourBy] = useState<ColourBy>('folder');
  const [showUnlinked, setShowUnlinked] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(focusId ?? null);
  const [centreId, setCentreId] = useState<string | null>(focusId ?? null);
  const map = useRef<MapHandle>(null);

  const treeMode = mode === 'radial' || mode === 'mindmap';
  const live = useMemo(() => liveNotes(notes), [notes]);
  const graph = useMemo(() => buildGraph(live), [live]);
  // The tree views grow from one note and limit themselves, so they need every note to grow into.
  const keep = !treeMode && live.length > MAX_NODES ? centreId : null;
  const data = useMemo(
    () =>
      buildGraphData(live, folders, graph, {
        colourBy,
        includeUnlinked: showUnlinked || treeMode,
        max: treeMode ? Infinity : MAX_NODES,
        keep,
      }),
    [live, folders, graph, colourBy, showUnlinked, treeMode, keep],
  );

  useEffect(() => {
    if (!focusId) return;
    setSelectedId(focusId);
    setCentreId(focusId);
  }, [focusId]);

  const matches = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    if (!wanted) return null;
    return new Set(data.nodes.filter((node) => node.title.toLowerCase().includes(wanted)).map((node) => node.id));
  }, [query, data.nodes]);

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
    return [...groups].sort((a, b) => b[1].count - a[1].count);
  }, [data.nodes]);

  const focusOn = (id: string) => {
    setCentreId(id);
    setSelectedId(id);
  };

  return (
    <div className="graph">
      <header className="graph-bar">
        <h1>Graph</h1>
        <Segmented<GraphMode>
          label="Map view"
          className="graph-modes"
          value={mode}
          onChange={(next) => setPref('graphMode', next)}
          options={GRAPH_MODES.map((value) => ({
            value,
            label: (
              <>
                <Icon name={value} size={16} />
                {GRAPH_LABEL[value]}
              </>
            ),
          }))}
        />
        <label className="graph-find">
          <Icon name="search" size={15} />
          <input
            type="search"
            aria-label="Find a note in the graph"
            placeholder="Find in graph"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              const first = matches && [...matches][0];
              if (event.key === 'Enter' && first) (treeMode ? focusOn : setSelectedId)(first);
              if (event.key === 'Escape') setQuery('');
            }}
          />
          {matches && <span>{matches.size}</span>}
        </label>
      </header>

      <div className="graph-stage">
        {live.length === 0 ? (
          <div className="graph-empty">
            <Mark size={140} />
            <h2>Nothing to map yet</h2>
            <p>Write a few notes and link them with double square brackets. They gather here.</p>
          </div>
        ) : treeMode ? (
          centre && (
            <GraphTree
              key={mode}
              ref={map}
              nodes={data.nodes}
              adjacency={data.adjacency}
              focusId={centre}
              selectedId={selectedId}
              layout={mode}
              matches={matches}
              onSelect={setSelectedId}
              onFocus={focusOn}
              onOpen={openNote}
            />
          )
        ) : (
          <GraphCanvas
            ref={map}
            nodes={data.nodes}
            edges={data.edges}
            mode={mode}
            selectedId={selectedId}
            matches={matches}
            onSelect={setSelectedId}
            onOpen={openNote}
            label={`Map of ${plural(data.nodes.length, 'note')} and their links. Arrow keys move between notes, Enter opens one.`}
          />
        )}

        {live.length > 0 && (
          <>
            {/* The tree views colour by branch, so grouping applies to the other maps only. */}
            {!treeMode && (
              <div className="graph-options">
                <Segmented<ColourBy>
                  label="Group notes by"
                  value={colourBy}
                  onChange={setColourBy}
                  options={[
                    { value: 'folder', label: 'By folder' },
                    { value: 'tag', label: 'By tag' },
                  ]}
                />
                <ul className="legend">
                  {legend.slice(0, LEGEND_SIZE).map(([group, entry]) => (
                    <li key={group} className={hueClass(entry.hue)}>
                      <i className="dot" />
                      {group}
                      <span>{entry.count}</span>
                    </li>
                  ))}
                  {legend.length > LEGEND_SIZE && <li>and {legend.length - LEGEND_SIZE} more</li>}
                </ul>
                <label className="check">
                  <input type="checkbox" className="tick" checked={showUnlinked} onChange={(event) => setShowUnlinked(event.target.checked)} />
                  Unlinked notes
                </label>
              </div>
            )}
            <div className="graph-zoom" role="group" aria-label="Zoom">
              <button type="button" className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => map.current?.zoomBy(1.3)}>
                <Icon name="plus" size={16} />
              </button>
              <button type="button" className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => map.current?.zoomBy(0.77)}>
                <Icon name="minus" size={16} />
              </button>
              <button type="button" className="icon-btn" title="Fit the map to the window" aria-label="Fit the map to the window" onClick={() => map.current?.fit()}>
                <Icon name="fit" size={16} />
              </button>
            </div>
            <p className="graph-hint">
              {treeMode && centreNode?.degree === 0
                ? 'This note has no links yet. Link it from another note, or search for a linked note to centre the map on.'
                : HINTS[mode]}
              {data.omitted > 0 &&
                ` Showing ${formatCount(data.nodes.length)} notes, the most linked${keep ? ' and those around the one you came from' : ''}; ${formatCount(data.omitted)} are left out.`}
            </p>
          </>
        )}

        <p className="visually-hidden" aria-live="polite">
          {selected && `${selected.title}, ${selected.group}, ${plural(selected.degree, 'link')}`}
        </p>
        {selected && selectedNote && (
          <aside className={`graph-card ${hueClass(selected.hue)}`} key={selected.id} aria-label="Selected note">
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setSelectedId(null)}>
              <Icon name="close" size={15} />
            </button>
            <p className="graph-card-group">
              <i className="dot" />
              {selected.group}
            </p>
            <h2>{selected.title}</h2>
            <p>{snippet(selectedNote, 190) || 'No text yet'}</p>
            {selectedNote.tags.length > 0 && (
              <p className="tag-line">
                {selectedNote.tags.slice(0, 4).map((tag) => (
                  <span key={tag} className={`tag ${hueClass(hueFor(tag))}`}>
                    {tag}
                  </span>
                ))}
              </p>
            )}
            <p className="quiet">
              {plural(graph.outgoing.get(selected.id)?.length ?? 0, 'link')} out, {formatCount(graph.incoming.get(selected.id)?.length ?? 0)} in.
              Edited {formatWhen(selectedNote.updatedAt)}.
            </p>
            <div className="button-row">
              <button type="button" className="btn btn-primary" onClick={() => openNote(selected.id)}>
                Open note
              </button>
              {mode !== 'mindmap' && selected.degree > 0 && (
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
