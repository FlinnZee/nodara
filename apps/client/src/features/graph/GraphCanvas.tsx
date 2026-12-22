import { useEffect, useImperativeHandle, useRef, type KeyboardEvent, type Ref } from 'react';
import type { GraphNode } from './data';
import { Scene, type SceneMode } from './scene';

/** What the zoom buttons can ask of whichever map is on screen. */
export interface MapHandle {
  zoomBy(factor: number): void;
  fit(): void;
}

interface GraphCanvasProps {
  nodes: GraphNode[];
  edges: [number, number][];
  mode: SceneMode;
  label: string;
  selectedId?: string | null;
  matches?: ReadonlySet<string> | null;
  interactive?: boolean;
  labels?: boolean;
  onSelect?(id: string | null): void;
  onOpen?(id: string): void;
  ref?: Ref<MapHandle>;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function GraphCanvas({
  nodes,
  edges,
  mode,
  label,
  selectedId = null,
  matches = null,
  interactive = true,
  labels = true,
  onSelect,
  onOpen,
  ref,
}: GraphCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene>(null);
  const events = useRef({ onSelect, onOpen });
  events.current = { onSelect, onOpen };
  const first = useRef({ mode, selectedId, matches, interactive, labels });

  useEffect(() => {
    const made = new Scene(canvas.current!, first.current, {
      onSelect: (id) => events.current.onSelect?.(id),
      onOpen: (id) => events.current.onOpen?.(id),
    });
    scene.current = made;
    return () => made.destroy();
  }, []);
  useEffect(() => scene.current?.setData(nodes, edges), [nodes, edges]);
  useEffect(
    () => scene.current?.update({ mode, selectedId, matches, interactive, labels }),
    [mode, selectedId, matches, interactive, labels],
  );
  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => scene.current?.zoomBy(factor),
    fit: () => scene.current?.fit(),
  }));

  const onKeyDown = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (arrow) {
      const next = scene.current?.neighbourTowards(...arrow);
      if (next) onSelect?.(next);
    } else if (event.key === 'Enter' && selectedId) onOpen?.(selectedId);
    else if (event.key === 'Escape' && selectedId) onSelect?.(null);
    else if (event.key === '+' || event.key === '=') scene.current?.zoomBy(1.25);
    else if (event.key === '-') scene.current?.zoomBy(0.8);
    else if (event.key === '0') scene.current?.fit();
    else return;
    event.preventDefault();
  };

  return (
    <canvas
      ref={canvas}
      className="graph-canvas"
      role={interactive ? 'application' : 'img'}
      aria-label={label}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={interactive ? onKeyDown : undefined}
    />
  );
}
