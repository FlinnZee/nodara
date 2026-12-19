import { useEffect, useRef } from 'react';
import { HUES, type Hue } from '../../lib/colour';
import type { GraphNode } from './model';

interface GraphCanvasProps {
  nodes: GraphNode[];
  edges: [number, number][];
  /** `2d` lays the map flat; `3d` gives it depth and lets it turn. */
  mode: '2d' | '3d';
  selectedId?: string | null;
  /** When false the map only turns: no hover, drag, zoom or selection. */
  interactive?: boolean;
  onSelect?(id: string | null): void;
  onOpen?(id: string): void;
  label: string;
}

interface Palette {
  hues: Record<Hue, string>;
  text: string;
  ground: string;
  edge: string;
  accent: string;
  star: string;
}

const FOCAL = 620;
const REPULSION = 2600;
const SPRING_LENGTH = 70;
const STAR_COUNT = 150;

function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const hues = { slate: token('--c-slate'), accent: token('--accent') } as Record<Hue, string>;
  for (const hue of HUES) hues[hue] = token(`--c-${hue}`);
  return {
    hues,
    text: token('--text'),
    ground: token('--ground'),
    edge: token('--c-slate'),
    accent: token('--accent'),
    star: token('--muted'),
  };
}

/** Points spread evenly over a sphere, so the same notes always start in the same places. */
function spherePoint(index: number, count: number, radius: number): [number, number, number] {
  const y = count > 1 ? 1 - (2 * index) / (count - 1) : 0;
  const ring = Math.sqrt(1 - y * y);
  const angle = index * 2.399963;
  return [Math.cos(angle) * ring * radius, y * radius, Math.sin(angle) * ring * radius];
}

export function GraphCanvas({ nodes, edges, mode, selectedId, interactive = true, onSelect, onOpen, label }: GraphCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Everything the animation loop reads lives here, so React re-renders never restart it.
  const live = useRef({ nodes, edges, mode, selectedId, interactive, onSelect, onOpen });
  live.current = { nodes, edges, mode, selectedId, interactive, onSelect, onOpen };
  const layoutKey = `${nodes.map((node) => `${node.id}:${node.hue}`).join(',')}|${edges.map(([a, b]) => `${a}-${b}`).join(',')}`;
  const remembered = useRef(new Map<string, [number, number, number]>());

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nodeList = live.current.nodes;
    const edgeList = live.current.edges;
    const count = nodeList.length;
    const position = new Float32Array(count * 3);
    const velocity = new Float32Array(count * 3);
    const screen = new Float32Array(count * 4);
    const order = Array.from({ length: count }, (_, index) => index);
    const startRadius = 50 * Math.cbrt(Math.max(count, 1));
    nodeList.forEach((node, index) => {
      const [x, y, z] = remembered.current.get(node.id) ?? spherePoint(index, count, startRadius);
      position.set([x, y, z], index * 3);
    });
    const linked = new Map<number, Set<number>>();
    for (const [a, b] of edgeList) {
      (linked.get(a) ?? linked.set(a, new Set()).get(a)!).add(b);
      (linked.get(b) ?? linked.set(b, new Set()).get(b)!).add(a);
    }
    const stars = Array.from({ length: STAR_COUNT }, (_, index) => spherePoint((index * 37) % STAR_COUNT, STAR_COUNT, 900));
    const labelled = new Set(
      [...order].sort((a, b) => nodeList[b].degree - nodeList[a].degree).slice(0, 14),
    );

    let palette = readPalette(canvas);
    let width = 0;
    let height = 0;
    // Notes that already have a place only need to relax, not explode outwards again.
    let energy = nodeList.every((node) => remembered.current.has(node.id)) ? 0.3 : 1;
    let yaw = 0.5;
    let pitch = -0.28;
    let depth = live.current.mode === '3d' ? 1 : 0;
    let fit = 1;
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let hovered = -1;
    let dragging = false;
    let moved = 0;
    let lastX = 0;
    let lastY = 0;
    let frame = 0;
    let dirty = true;

    const step = () => {
      const flat = live.current.mode === '2d';
      for (let i = 0; i < count; i += 1) {
        const ix = i * 3;
        for (let j = i + 1; j < count; j += 1) {
          const jx = j * 3;
          const dx = position[ix] - position[jx];
          const dy = position[ix + 1] - position[jx + 1];
          const dz = position[ix + 2] - position[jx + 2];
          const squared = Math.max(dx * dx + dy * dy + dz * dz, 36);
          const force = REPULSION / (squared * Math.sqrt(squared));
          velocity[ix] += dx * force;
          velocity[ix + 1] += dy * force;
          velocity[ix + 2] += dz * force;
          velocity[jx] -= dx * force;
          velocity[jx + 1] -= dy * force;
          velocity[jx + 2] -= dz * force;
        }
      }
      for (const [a, b] of edgeList) {
        const ax = a * 3;
        const bx = b * 3;
        const dx = position[bx] - position[ax];
        const dy = position[bx + 1] - position[ax + 1];
        const dz = position[bx + 2] - position[ax + 2];
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const pull = ((distance - SPRING_LENGTH) / distance) * 0.03;
        velocity[ax] += dx * pull;
        velocity[ax + 1] += dy * pull;
        velocity[ax + 2] += dz * pull;
        velocity[bx] -= dx * pull;
        velocity[bx + 1] -= dy * pull;
        velocity[bx + 2] -= dz * pull;
      }
      for (let i = 0; i < count * 3; i += 3) {
        velocity[i] -= position[i] * 0.012;
        velocity[i + 1] -= position[i + 1] * 0.012;
        velocity[i + 2] -= position[i + 2] * (flat ? 0.2 : 0.012);
        for (let axis = 0; axis < 3; axis += 1) {
          velocity[i + axis] *= 0.82;
          position[i + axis] += velocity[i + axis] * energy;
        }
      }
      energy *= 0.992;
    };

    const project = () => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosX = Math.cos(pitch);
      const sinX = Math.sin(pitch);
      let reach = 1;
      for (let i = 0; i < count; i += 1) {
        const x = position[i * 3];
        const y = position[i * 3 + 1];
        const z = position[i * 3 + 2];
        reach = Math.max(reach, Math.hypot(x, y, z));
        const x1 = x * cosY + z * sinY;
        const z1 = -x * sinY + z * cosY;
        const y1 = y * cosX - z1 * sinX;
        const z2 = y * sinX + z1 * cosX;
        const scale = 1 / (1 + (depth * z2) / FOCAL);
        screen[i * 4] = width / 2 + panX + x1 * scale * fit * zoom;
        screen[i * 4 + 1] = height / 2 + panY + y1 * scale * fit * zoom;
        screen[i * 4 + 2] = z2;
        screen[i * 4 + 3] = scale;
      }
      const target = Math.min(width, height) / (2.15 * reach);
      fit += (target - fit) * (energy > 0.05 ? 0.12 : 0.04);
      return { cosY, sinY, cosX, sinX };
    };

    const radiusOf = (index: number) =>
      (3.5 + 2.4 * Math.sqrt(nodeList[index].degree)) * screen[index * 4 + 3] * Math.min(Math.max(fit * zoom, 0.7), 1.8);

    const draw = () => {
      const { cosY, sinY, cosX, sinX } = project();
      const current = live.current;
      const selected = current.selectedId ? nodeList.findIndex((node) => node.id === current.selectedId) : -1;
      const near = selected >= 0 ? linked.get(selected) : hovered >= 0 ? linked.get(hovered) : undefined;
      const focus = selected >= 0 ? selected : hovered;
      context.clearRect(0, 0, width, height);

      if (depth > 0.02) {
        context.fillStyle = palette.star;
        for (const [x, y, z] of stars) {
          const x1 = x * cosY + z * sinY;
          const z1 = -x * sinY + z * cosY;
          const y1 = y * cosX - z1 * sinX;
          const z2 = y * sinX + z1 * cosX;
          if (z2 < 0) continue;
          context.globalAlpha = 0.32 * depth * (z2 / 900);
          context.fillRect(width / 2 + x1 * 0.9, height / 2 + y1 * 0.9, 1.5, 1.5);
        }
      }

      context.lineCap = 'round';
      for (const [a, b] of edgeList) {
        const hot = focus >= 0 && (a === focus || b === focus);
        const fade = Math.min(screen[a * 4 + 3], screen[b * 4 + 3]);
        context.globalAlpha = hot ? 0.95 : focus >= 0 ? 0.16 : Math.min(0.55, 0.42 * fade);
        context.strokeStyle = hot ? palette.accent : palette.edge;
        context.lineWidth = hot ? 2 : 1.1;
        context.beginPath();
        context.moveTo(screen[a * 4], screen[a * 4 + 1]);
        context.lineTo(screen[b * 4], screen[b * 4 + 1]);
        context.stroke();
      }

      order.sort((a, b) => screen[b * 4 + 2] - screen[a * 4 + 2]);
      context.font = `500 12px 'Geist Variable', 'Segoe UI', sans-serif`;
      context.textBaseline = 'middle';
      for (const index of order) {
        const node = nodeList[index];
        const x = screen[index * 4];
        const y = screen[index * 4 + 1];
        const radius = radiusOf(index);
        const lit = index === focus || near?.has(index);
        const dimmed = focus >= 0 && !lit;
        context.globalAlpha = dimmed ? 0.28 : Math.min(1, 0.45 + 0.55 * screen[index * 4 + 3]);
        context.fillStyle = palette.hues[node.hue];
        if (index === focus) {
          context.shadowColor = palette.hues[node.hue];
          context.shadowBlur = 22;
        }
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
        context.shadowBlur = 0;
        if (index === focus) {
          context.globalAlpha = 1;
          context.strokeStyle = palette.text;
          context.lineWidth = 2;
          context.beginPath();
          context.arc(x, y, radius + 4, 0, Math.PI * 2);
          context.stroke();
        }
        if (current.interactive && !dimmed && (lit || (focus < 0 && labelled.has(index)))) {
          const text = node.title.length > 28 ? `${node.title.slice(0, 27)}…` : node.title;
          context.globalAlpha = lit ? 1 : 0.86;
          context.lineWidth = 4;
          context.strokeStyle = palette.ground;
          context.strokeText(text, x + radius + 7, y);
          context.fillStyle = palette.text;
          context.fillText(text, x + radius + 7, y);
        }
      }
      context.globalAlpha = 1;
    };

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const three = live.current.mode === '3d';
      const turning = three && !dragging && !still && hovered < 0;
      const targetDepth = three ? 1 : 0;
      const settling = Math.abs(depth - targetDepth) > 0.002 || (!three && (Math.abs(yaw) > 0.002 || Math.abs(pitch) > 0.002));
      if (energy > 0.02) {
        step();
        // Two steps a frame early on, so a fresh map settles in a few seconds.
        if (energy > 0.3) step();
      }
      if (energy <= 0.02 && !turning && !settling && !dirty) return;
      if (turning) yaw += 0.0022;
      depth += (targetDepth - depth) * 0.1;
      if (!three) {
        // Unwind to face-on by the shortest way round.
        yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 0.88;
        pitch *= 0.88;
      }
      dirty = false;
      draw();
    };

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      dirty = true;
    };

    const hit = (event: PointerEvent | MouseEvent): number => {
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      let best = -1;
      let bestDistance = Infinity;
      for (let i = 0; i < count; i += 1) {
        const distance = Math.hypot(screen[i * 4] - x, screen[i * 4 + 1] - y);
        if (distance < radiusOf(i) + 7 && distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      }
      return best;
    };

    const onDown = (event: PointerEvent) => {
      dragging = true;
      moved = 0;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        moved += Math.abs(dx) + Math.abs(dy);
        lastX = event.clientX;
        lastY = event.clientY;
        if (live.current.mode === '3d') {
          yaw += dx * 0.006;
          pitch = Math.max(-1.3, Math.min(1.3, pitch - dy * 0.006));
        } else {
          panX += dx;
          panY += dy;
        }
      } else {
        const next = hit(event);
        if (next === hovered) return;
        hovered = next;
        canvas.style.cursor = next >= 0 ? 'pointer' : 'grab';
      }
      dirty = true;
    };
    const onUp = (event: PointerEvent) => {
      dragging = false;
      if (moved < 5) {
        const index = hit(event);
        live.current.onSelect?.(index >= 0 ? nodeList[index].id : null);
      }
      dirty = true;
    };
    const onLeave = () => {
      hovered = -1;
      dirty = true;
    };
    const onDouble = (event: MouseEvent) => {
      const index = hit(event);
      if (index >= 0) live.current.onOpen?.(nodeList[index].id);
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom = Math.max(0.4, Math.min(5, zoom * Math.exp(-event.deltaY * 0.0012)));
      dirty = true;
    };

    if (still) for (let i = 0; i < 400; i += 1) step();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const themeWatch = new MutationObserver(() => {
      palette = readPalette(canvas);
      dirty = true;
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
    if (live.current.interactive) {
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerup', onUp);
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('dblclick', onDouble);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.style.cursor = 'grab';
    }
    resize();
    frame = requestAnimationFrame(tick);
    const requestDraw = () => {
      energy = Math.max(energy, 0.35);
      dirty = true;
    };
    canvas.addEventListener('graph:refresh', requestDraw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      themeWatch.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('dblclick', onDouble);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('graph:refresh', requestDraw);
      nodeList.forEach((node, index) => {
        remembered.current.set(node.id, [position[index * 3], position[index * 3 + 1], position[index * 3 + 2]]);
      });
    };
    // The loop is rebuilt only when the set of notes or links changes.
  }, [layoutKey]);

  // A new mode or selection needs the layout to relax again and a fresh frame.
  useEffect(() => {
    canvasRef.current?.dispatchEvent(new Event('graph:refresh'));
  }, [mode, selectedId]);

  return <canvas ref={canvasRef} className="graph-canvas" role="img" aria-label={label} />;
}
