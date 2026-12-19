import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { HUES, hueClass, type Hue } from '../../lib/colour';
import type { GraphNode } from './model';

interface GraphTreeProps {
  nodes: GraphNode[];
  adjacency: Map<string, string[]>;
  focusId: string;
  layout: 'radial' | 'mindmap';
  onFocus(id: string): void;
  onOpen(id: string): void;
}

interface Branch {
  node: GraphNode;
  depth: number;
  parent: Branch | null;
  children: Branch[];
  leaves: number;
}

interface Placed {
  id: string;
  title: string;
  hue: Hue;
  depth: number;
  x: number;
  y: number;
  /** Pill width in the mind map; 0 in the radial view. */
  width: number;
  side: 1 | -1;
  /** The curve from the parent, absent on the centre note. */
  path: string | null;
}

const MAX_SHOWN = 120;
const RING = 150;
const SLOT = 46;
const COLUMN = 240;
const ROOT_HALF = 86;

const shorten = (title: string, length: number) => (title.length > length ? `${title.slice(0, length - 1)}…` : title);
const pillWidth = (title: string) => Math.min(200, Math.max(76, shorten(title, 24).length * 7.3 + 28));

/** Breadth-first from the centre note, so every note sits at its shortest distance. */
function grow(focusId: string, byId: Map<string, GraphNode>, adjacency: Map<string, string[]>, maxDepth: number) {
  const rootNode = byId.get(focusId);
  if (!rootNode) return null;
  const root: Branch = { node: rootNode, depth: 0, parent: null, children: [], leaves: 1 };
  const seen = new Set([focusId]);
  const queue = [root];
  let shown = 1;
  let beyond = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const branch = queue[head];
    const next = (adjacency.get(branch.node.id) ?? [])
      .map((id) => byId.get(id))
      .filter((node): node is GraphNode => node !== undefined && !seen.has(node.id))
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title));
    for (const node of next) {
      seen.add(node.id);
      if (branch.depth >= maxDepth || shown >= MAX_SHOWN) {
        beyond += 1;
        continue;
      }
      const child: Branch = { node, depth: branch.depth + 1, parent: branch, children: [], leaves: 1 };
      branch.children.push(child);
      queue.push(child);
      shown += 1;
    }
  }
  const count = (branch: Branch): number =>
    (branch.leaves = branch.children.length ? branch.children.reduce((sum, child) => sum + count(child), 0) : 1);
  count(root);
  return { root, beyond };
}

function placeRadial(root: Branch): Placed[] {
  const placed: Placed[] = [];
  const polar = (angle: number, radius: number): [number, number] => [Math.sin(angle) * radius, -Math.cos(angle) * radius];
  const visit = (branch: Branch, from: number, to: number, parentAngle: number, hue: Hue) => {
    const angle = (from + to) / 2;
    const radius = branch.depth * RING;
    const [x, y] = polar(angle, radius);
    let path: string | null = null;
    if (branch.depth === 1) {
      path = `M0 0C${x / 3} ${y / 3},${(x * 2) / 3} ${(y * 2) / 3},${x} ${y}`;
    } else if (branch.parent) {
      const [px, py] = polar(parentAngle, radius - RING);
      const [ax, ay] = polar(parentAngle, radius - RING / 2);
      const [bx, by] = polar(angle, radius - RING / 2);
      path = `M${px} ${py}C${ax} ${ay},${bx} ${by},${x} ${y}`;
    }
    placed.push({ id: branch.node.id, title: branch.node.title, hue, depth: branch.depth, x, y, width: 0, side: x < -1 ? -1 : 1, path });
    let cursor = from;
    branch.children.forEach((child, index) => {
      const span = ((to - from) * child.leaves) / branch.leaves;
      visit(child, cursor, cursor + span, angle, branch.depth === 0 ? HUES[index % HUES.length] : hue);
      cursor += span;
    });
  };
  visit(root, 0, Math.PI * 2, 0, 'accent');
  return placed;
}

function placeMindMap(root: Branch): Placed[] {
  const placed: Placed[] = [
    { id: root.node.id, title: root.node.title, hue: 'accent', depth: 0, x: 0, y: 0, width: ROOT_HALF * 2, side: 1, path: null },
  ];
  // Whole branches go to whichever side is lighter, so the map stays balanced.
  const sides: { side: 1 | -1; branches: { branch: Branch; hue: Hue }[]; leaves: number }[] = [
    { side: 1, branches: [], leaves: 0 },
    { side: -1, branches: [], leaves: 0 },
  ];
  root.children.forEach((branch, index) => {
    const target = sides[0].leaves <= sides[1].leaves ? sides[0] : sides[1];
    target.branches.push({ branch, hue: HUES[index % HUES.length] });
    target.leaves += branch.leaves;
  });

  const visit = (branch: Branch, top: number, side: 1 | -1, hue: Hue, fromX: number, fromY: number) => {
    const width = pillWidth(branch.node.title);
    const x = side * (ROOT_HALF + 54 + (branch.depth - 1) * COLUMN);
    const y = top + (branch.leaves * SLOT) / 2;
    const middle = (fromX + x) / 2;
    placed.push({
      id: branch.node.id,
      title: branch.node.title,
      hue,
      depth: branch.depth,
      x,
      y,
      width,
      side,
      path: `M${fromX} ${fromY}C${middle} ${fromY},${middle} ${y},${x} ${y}`,
    });
    let cursor = top;
    for (const child of branch.children) {
      visit(child, cursor, side, hue, x + side * width, y);
      cursor += child.leaves * SLOT;
    }
  };
  for (const { side, branches, leaves } of sides) {
    let cursor = (-leaves * SLOT) / 2;
    for (const { branch, hue } of branches) {
      visit(branch, cursor, side, hue, side * ROOT_HALF, 0);
      cursor += branch.leaves * SLOT;
    }
  }
  return placed;
}

export function GraphTree({ nodes, adjacency, focusId, layout, onFocus, onOpen }: GraphTreeProps) {
  const stageRef = useRef<SVGSVGElement>(null);
  const drag = useRef({ active: false, moved: 0, x: 0, y: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [panning, setPanning] = useState(false);

  const tree = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const grown = grow(focusId, byId, adjacency, layout === 'radial' ? 3 : 4);
    if (!grown) return null;
    const placed = layout === 'radial' ? placeRadial(grown.root) : placeMindMap(grown.root);
    const shown = new Map(placed.map((item) => [item.id, item]));
    // Links between two shown notes that the tree itself does not draw.
    const cross: [Placed, Placed][] = [];
    if (layout === 'radial') {
      const treeEdges = new Set<string>();
      const collect = (branch: Branch) =>
        branch.children.forEach((child) => {
          treeEdges.add(`${branch.node.id}|${child.node.id}`);
          collect(child);
        });
      collect(grown.root);
      for (const a of placed) {
        for (const id of adjacency.get(a.id) ?? []) {
          const b = shown.get(id);
          if (b && a.id < b.id && !treeEdges.has(`${a.id}|${b.id}`) && !treeEdges.has(`${b.id}|${a.id}`)) cross.push([a, b]);
        }
      }
    }
    const margin = layout === 'radial' ? 170 : 40;
    const xs = placed.flatMap((item) => [item.x - margin, item.x + item.side * item.width + item.side * margin]);
    const ys = placed.map((item) => item.y);
    const rings = layout === 'radial' ? Math.max(...placed.map((item) => item.depth)) : 0;
    return {
      placed,
      cross,
      rings,
      beyond: grown.beyond,
      bounds: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys) - 50, bottom: Math.max(...ys) + 50 },
    };
  }, [nodes, adjacency, focusId, layout]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => setSize({ width: stage.clientWidth, height: stage.clientHeight }));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Re-centre whenever the map is redrawn around another note or the pane changes size.
  const bounds = tree?.bounds;
  useEffect(() => {
    if (!bounds || !size.width) return;
    const scale = Math.min(1.15, size.width / (bounds.right - bounds.left), size.height / (bounds.bottom - bounds.top));
    setView({
      scale,
      x: size.width / 2 - ((bounds.left + bounds.right) / 2) * scale,
      y: size.height / 2 - ((bounds.top + bounds.bottom) / 2) * scale,
    });
  }, [bounds, size]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = stage.getBoundingClientRect();
      const px = event.clientX - box.left;
      const py = event.clientY - box.top;
      setView((current) => {
        const scale = Math.max(0.25, Math.min(2.5, current.scale * Math.exp(-event.deltaY * 0.0012)));
        const ratio = scale / current.scale;
        return { scale, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
      });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (event: ReactPointerEvent) => {
    drag.current = { active: true, moved: 0, x: event.clientX, y: event.clientY };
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
      setPanning(true);
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    }
  };
  const endDrag = () => {
    drag.current.active = false;
    setPanning(false);
  };
  // A drag that ends on a note must not also count as a click on it.
  const clicked = (action: () => void) => () => {
    if (drag.current.moved <= 4) action();
  };

  if (!tree) return null;
  const radial = layout === 'radial';

  return (
    <svg
      ref={stageRef}
      className={`graph-tree${panning ? ' is-panning' : ''}`}
      role="group"
      aria-label={radial ? 'Notes in rings around the centre note' : 'Mind map branching from the centre note'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
    >
      <defs>
        <linearGradient id="tree-root" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--accent)' }} />
          <stop offset="1" style={{ stopColor: 'var(--accent-2)' }} />
        </linearGradient>
      </defs>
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
              <path key={item.id} className={`tree-link ${hueClass(item.hue)}`} style={{ d: `path("${item.path}")` }} />
            ),
        )}
        {tree.placed.map((item) => {
          const root = item.depth === 0;
          const label = shorten(item.title, radial ? 26 : 24);
          return (
            <g
              key={item.id}
              className={`tree-node ${hueClass(item.hue)}${root ? ' is-root' : ''}`}
              style={{ transform: `translate(${item.x}px, ${item.y}px)` }}
              role="button"
              tabIndex={0}
              aria-label={root ? `${item.title}, centre note. Press Enter to open.` : `${item.title}. Press Enter to centre the map here.`}
              onClick={clicked(() => (root ? onOpen(item.id) : onFocus(item.id)))}
              onDoubleClick={() => onOpen(item.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') (root ? onOpen : onFocus)(item.id);
              }}
            >
              <title>{item.title}</title>
              {radial ? (
                <>
                  <circle r={root ? 20 : Math.max(6, 11 - item.depth * 2)} />
                  <text
                    x={root ? 0 : item.side * 16}
                    y={root ? 40 : 0}
                    textAnchor={root ? 'middle' : item.side < 0 ? 'end' : 'start'}
                    dominantBaseline="middle"
                  >
                    {label}
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={root ? -ROOT_HALF : item.side < 0 ? -item.width : 0}
                    y={root ? -22 : -16}
                    width={item.width}
                    height={root ? 44 : 32}
                    rx={root ? 22 : 16}
                  />
                  <text x={root ? 0 : (item.side * item.width) / 2} textAnchor="middle" dominantBaseline="central">
                    {shorten(item.title, root ? 20 : 24)}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </g>
      {tree.beyond > 0 && (
        <text className="tree-note" x={16} y={24}>
          {tree.beyond} more linked {tree.beyond === 1 ? 'note is' : 'notes are'} further out. Centre the map on an outer note to reach them.
        </text>
      )}
    </svg>
  );
}
