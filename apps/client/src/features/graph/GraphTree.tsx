import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { hueClass } from '../../lib/colour';
import { plural } from '../../lib/text';
import type { GraphNode } from './data';
import type { MapHandle } from './GraphCanvas';
import { growTree, placeMindMap, placeRadial, RING, ROOT_HALF, shorten, type Branch, type PlacedNode } from './tree';

interface GraphTreeProps {
  nodes: GraphNode[];
  adjacency: Map<string, string[]>;
  focusId: string;
  selectedId: string | null;
  layout: 'radial' | 'mindmap';
  matches: ReadonlySet<string> | null;
  onSelect(id: string | null): void;
  onFocus(id: string): void;
  onOpen(id: string): void;
  ref?: Ref<MapHandle>;
}

/** The map as a tree that grows out from one note: in rings, or as a mind map with branches that fold. */
export function GraphTree({ nodes, adjacency, focusId, selectedId, layout, matches, onSelect, onFocus, onOpen, ref }: GraphTreeProps) {
  const stage = useRef<SVGSVGElement>(null);
  const drag = useRef({ active: false, moved: 0, x: 0, y: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [handled, setHandled] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState<string | null>(null);
  const radial = layout === 'radial';

  const tree = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const grown = growTree(focusId, byId, adjacency, radial ? 3 : 4, radial ? undefined : folded);
    if (!grown) return null;
    const placed = radial ? placeRadial(grown.root) : placeMindMap(grown.root);
    const shown = new Map(placed.map((item) => [item.id, item]));
    const parentOf = new Map<string, string>();
    const collect = (branch: Branch) =>
      branch.children.forEach((child) => {
        parentOf.set(child.node.id, branch.node.id);
        collect(child);
      });
    collect(grown.root);
    // Links between two shown notes that the tree itself does not draw.
    const cross: [PlacedNode, PlacedNode][] = [];
    if (radial) {
      for (const a of placed) {
        for (const id of adjacency.get(a.id) ?? []) {
          const b = shown.get(id);
          if (b && a.id < b.id && parentOf.get(a.id) !== b.id && parentOf.get(b.id) !== a.id) cross.push([a, b]);
        }
      }
    }
    const margin = radial ? 170 : 56;
    const xs = placed.flatMap((item) => [item.x - margin, item.x + margin, item.x + item.side * (item.width + margin)]);
    const ys = placed.map((item) => item.y);
    return {
      placed,
      cross,
      parentOf,
      rings: radial ? Math.max(...placed.map((item) => item.depth)) : 0,
      beyond: grown.beyond,
      bounds: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys) - 48, bottom: Math.max(...ys) + 48 },
    };
  }, [nodes, adjacency, focusId, radial, folded]);

  /** The way back from the note under the pointer to the centre. */
  const trail = useMemo(() => {
    const ids = new Set<string>();
    for (let id = over ?? undefined; id && tree; id = tree.parentOf.get(id)) ids.add(id);
    return ids;
  }, [over, tree]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  const bounds = tree?.bounds;
  const fit = () => {
    if (!bounds || !size.width) return;
    // The zoom buttons and the hint lie over the bottom edge.
    const height = size.height - 44;
    const scale = Math.min(1.35, size.width / (bounds.right - bounds.left), height / (bounds.bottom - bounds.top));
    setView({
      scale,
      x: size.width / 2 - ((bounds.left + bounds.right) / 2) * scale,
      y: height / 2 - ((bounds.top + bounds.bottom) / 2) * scale,
    });
  };
  // Re-centre whenever the map is redrawn around another note or the pane changes size.
  // Before paint, so a map that has just opened is in place and does not glide in from the corner.
  useLayoutEffect(fit, [bounds, size]);

  const zoomAt = (factor: number, px: number, py: number) =>
    setView((current) => {
      const scale = Math.max(Math.min(0.2, current.scale), Math.min(3, current.scale * factor));
      const ratio = scale / current.scale;
      return { scale, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
    });
  useImperativeHandle(ref, () => ({ zoomBy: (factor) => zoomAt(factor, size.width / 2, size.height / 2), fit }));

  useEffect(() => {
    const host = stage.current!;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = host.getBoundingClientRect();
      // Follow the wheel directly; the glide is only for moves the map makes itself.
      setHandled(true);
      clearTimeout(settle);
      settle = setTimeout(() => setHandled(false), 160);
      zoomAt(Math.exp(-event.deltaY * 0.0012), event.clientX - box.left, event.clientY - box.top);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearTimeout(settle);
      host.removeEventListener('wheel', onWheel);
    };
  }, []);

  const onPointerDown = (event: ReactPointerEvent) => {
    drag.current = { active: event.button === 0, moved: 0, x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const state = drag.current;
    if (!state.active) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    state.moved += Math.abs(dx) + Math.abs(dy);
    state.x = event.clientX;
    state.y = event.clientY;
    if (state.moved > 4) {
      setHandled(true);
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    }
  };
  const endDrag = () => {
    drag.current.active = false;
    setHandled(false);
  };
  // A drag that ends on a note must not also count as a click on it.
  const clicked = (action: () => void) => () => {
    if (drag.current.moved <= 4) action();
  };

  const toggle = (id: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const isDim = (id: string) => (matches ? !matches.has(id) : trail.size > 0 && !trail.has(id));

  return (
    <svg
      ref={stage}
      className={`graph-tree${handled ? ' is-handled' : ''}`}
      role="group"
      aria-label={radial ? 'Notes in rings around the centre note' : 'Mind map branching from the centre note'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
      onClick={(event) => {
        if (event.target === event.currentTarget) clicked(() => onSelect(null))();
      }}
      onDoubleClick={(event) => {
        if (event.target === event.currentTarget) fit();
      }}
    >
      {tree && size.width > 0 && (
        <g className="tree-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          {Array.from({ length: tree.rings }, (_, index) => (
            <circle key={index} className="tree-ring" r={(index + 1) * RING} />
          ))}
          {tree.cross.map(([a, b]) => (
            <line key={`${a.id}${b.id}`} className="tree-cross" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          ))}
          {tree.placed.map(
            (item) =>
              item.path && (
                <path
                  key={item.id}
                  className={`tree-link ${hueClass(item.hue)}${isDim(item.id) ? ' is-dim' : ''}`}
                  style={{ d: `path("${item.path}")`, strokeWidth: Math.max(1.5, 4 - item.depth * 0.8) }}
                />
              ),
          )}
          {tree.placed.map((item) => {
            const root = item.depth === 0;
            const outside = item.side * item.width;
            return (
              <g
                key={item.id}
                className={`tree-node ${hueClass(item.hue)}${root ? ' is-root' : ''}${item.depth === 1 ? ' is-branch' : ''}${isDim(item.id) ? ' is-dim' : ''}${item.id === selectedId ? ' is-selected' : ''}`}
                style={{ transform: `translate(${item.x}px, ${item.y}px)` }}
              >
                <g
                  className="tree-face"
                  role="button"
                  tabIndex={0}
                  aria-label={root ? `${item.title}, centre note. Press Enter to open.` : `${item.title}. Press Enter to centre the map here.`}
                  onPointerEnter={() => setOver(root ? null : item.id)}
                  onPointerLeave={() => setOver(null)}
                  onClick={clicked(() => (root ? onSelect(item.id) : onFocus(item.id)))}
                  onDoubleClick={() => onOpen(item.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') (root ? onOpen : onFocus)(item.id);
                  }}
                >
                  <title>{item.title}</title>
                  {radial ? (
                    <>
                      <circle r={root ? 22 : Math.max(6, 12 - item.depth * 2)} />
                      <text
                        x={root ? 0 : item.side * 18}
                        y={root ? 42 : 0}
                        textAnchor={root ? 'middle' : item.side < 0 ? 'end' : 'start'}
                        dominantBaseline="central"
                      >
                        {shorten(item.title, 26)}
                      </text>
                    </>
                  ) : (
                    <>
                      <rect
                        x={root ? -ROOT_HALF : item.side < 0 ? -item.width : 0}
                        y={root ? -23 : -15}
                        width={item.width}
                        height={root ? 46 : 30}
                        rx={root ? 10 : 7}
                      />
                      <text x={root ? 0 : outside / 2} textAnchor="middle" dominantBaseline="central">
                        {shorten(item.title, root ? 21 : 26)}
                      </text>
                    </>
                  )}
                </g>
                {!radial && !root && (item.children > 0 || item.folded > 0) && (
                  <g
                    className="tree-fold"
                    style={{ transform: `translate(${outside + item.side * 15}px, 0)` }}
                    role="button"
                    tabIndex={0}
                    aria-expanded={item.folded === 0}
                    aria-label={item.folded ? `Unfold ${plural(item.folded, 'note')}` : `Fold the branch under ${item.title}`}
                    onClick={clicked(() => toggle(item.id))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        toggle(item.id);
                      }
                    }}
                  >
                    <circle r="9.5" />
                    <text textAnchor="middle" dominantBaseline="central">
                      {item.folded || '–'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      )}
      {tree && tree.beyond > 0 && (
        <text className="tree-note" x={20} y={28}>
          {plural(tree.beyond, 'more linked note')} further out. Centre the map on an outer note to reach {tree.beyond === 1 ? 'it' : 'them'}.
        </text>
      )}
    </svg>
  );
}
