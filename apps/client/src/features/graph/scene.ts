import { HUES, type Hue } from '../../lib/colour';
import { reducedMotion } from '../../lib/motion';
import type { GraphNode } from './data';
import { clusterLayout, radiusOf, timelineLayout, type FlatLayout } from './layouts';

export type SceneMode = 'galaxy' | 'network' | 'clusters' | 'timeline';

export interface SceneState {
  mode: SceneMode;
  selectedId: string | null;
  /** Notes to pick out of the rest, or null when nothing is being looked for. */
  matches: ReadonlySet<string> | null;
  /** When false the map only turns: no hover, drag, zoom or selection. */
  interactive: boolean;
  labels: boolean;
}

export interface SceneEvents {
  onSelect(id: string | null): void;
  onOpen(id: string): void;
}

interface Colours {
  hues: Record<Hue, string>;
  text: string;
  muted: string;
  ground: string;
  edge: string;
  font: string;
}

const FOCAL = 620;
const REPULSION = 2600;
const SPRING_LENGTH = 72;
const STAR_COUNT = 170;
const LABELS_AT_REST = 14;
const PADDING = 56;
const MIN_SCALE = 0.15;

/** Points spread evenly over a sphere, so the same notes always start in the same places. */
function spherePoint(index: number, count: number, radius: number): [number, number, number] {
  const y = count > 1 ? 1 - (2 * index) / (count - 1) : 0;
  const ring = Math.sqrt(1 - y * y);
  const angle = index * 2.399963;
  return [Math.cos(angle) * ring * radius, y * radius, Math.sin(angle) * ring * radius];
}

const spreadOf = (count: number) => 50 * Math.cbrt(Math.max(count, 1));

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Draws the notes and their links on a canvas and moves them between layouts. */
export class Scene {
  private readonly context: CanvasRenderingContext2D;
  private readonly still = reducedMotion();
  private readonly stars = Array.from({ length: STAR_COUNT }, (_, index) =>
    spherePoint((index * 37) % STAR_COUNT, STAR_COUNT, 900),
  );
  private readonly observer: ResizeObserver;
  private readonly themeWatch: MutationObserver;
  private readonly cleanups: (() => void)[] = [];

  private nodes: GraphNode[] = [];
  private edges: [number, number][] = [];
  private linked: Set<number>[] = [];
  private position = new Float32Array();
  private velocity = new Float32Array();
  /** Per note: x and y on the canvas, distance from the viewer, perspective scale. */
  private screen = new Float32Array();
  /** Per note, eased 0 to 1: how much it is picked out, and how visible its label is. */
  private lit = new Float32Array();
  private labelled = new Float32Array();
  private order: number[] = [];
  private layout: FlatLayout | null = null;
  private layoutShown = 0;

  private colours: Colours;
  private width = 0;
  private height = 0;
  private energy = 1;
  private yaw = 0.5;
  private pitch = -0.28;
  private spin = 0;
  private depth: number;
  private dimmed = 0;
  private scale = 0;
  private offsetX = 0;
  private offsetY = 0;
  private wanted = { scale: 1, x: 0, y: 0 };
  /** The scale at which the whole map was last in view. */
  private fitted = 1;
  /** Set once the person zooms or pans; until then the map keeps itself in view. */
  private moved = false;
  private hovered = -1;
  private held = -1;
  private turning = false;
  private frame = 0;
  private dirty = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private state: SceneState,
    private readonly events: SceneEvents,
  ) {
    this.context = canvas.getContext('2d')!;
    this.depth = state.mode === 'galaxy' ? 1 : 0;
    this.colours = this.readColours();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.themeWatch = new MutationObserver(() => this.recolour());
    this.themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
    void document.fonts.ready.then(() => (this.dirty = true));
    if (state.interactive) this.listen();
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.themeWatch.disconnect();
    for (const cleanup of this.cleanups) cleanup();
  }

  setData(nodes: GraphNode[], edges: [number, number][]): void {
    const before = new Map(this.nodes.map((node, index) => [node.id, index]));
    const old = { position: this.position, lit: this.lit, labelled: this.labelled };
    const count = nodes.length;
    const spread = spreadOf(count);
    this.nodes = nodes;
    this.edges = edges;
    this.position = new Float32Array(count * 3);
    this.velocity = new Float32Array(count * 3);
    this.screen = new Float32Array(count * 4);
    this.lit = new Float32Array(count);
    this.labelled = new Float32Array(count);
    this.order = nodes.map((_, index) => index);
    this.hovered = -1;
    this.held = -1;
    let fresh = 0;
    nodes.forEach((node, index) => {
      const known = before.get(node.id);
      if (known === undefined) {
        this.position.set(spherePoint(index, count, spread), index * 3);
        fresh += 1;
      } else {
        this.position.set(old.position.subarray(known * 3, known * 3 + 3), index * 3);
        this.lit[index] = old.lit[known];
        this.labelled[index] = old.labelled[known];
      }
    });
    this.linked = nodes.map(() => new Set<number>());
    for (const [a, b] of edges) {
      this.linked[a].add(b);
      this.linked[b].add(a);
    }
    // Notes that already have a place only need to relax, not spread out all over again.
    this.energy = fresh ? 1 : Math.max(this.energy, 0.3);
    this.arrange();
  }

  update(state: SceneState): void {
    const remode = state.mode !== this.state.mode;
    this.state = state;
    this.dirty = true;
    if (!remode) return;
    this.moved = false;
    this.energy = 1;
    if (state.mode === 'galaxy') this.unfold();
    this.recolour();
    this.arrange();
  }

  /** The flat views press every note onto one plane, and forces within a plane never lift one off it. */
  private unfold(): void {
    const count = this.nodes.length;
    for (let i = 0; i < count; i += 1) this.position[i * 3 + 2] = spherePoint(i, count, spreadOf(count))[2];
  }

  zoomBy(factor: number, x = this.width / 2, y = this.height / 2): void {
    const from = this.wanted;
    const scale = clamp(from.scale * factor, Math.min(MIN_SCALE, this.fitted), 8);
    const ratio = scale / from.scale;
    const [px, py] = [x - this.width / 2, y - this.height / 2];
    this.wanted = { scale, x: px - (px - from.x) * ratio, y: py - (py - from.y) * ratio };
    this.moved = true;
    this.dirty = true;
  }

  fit(): void {
    this.moved = false;
    this.dirty = true;
  }

  /** The nearest note in a direction from the selected one, or the note closest to the middle. */
  neighbourTowards(dx: number, dy: number): string | null {
    const from = this.indexOf(this.state.selectedId);
    const x0 = from < 0 ? this.width / 2 : this.screen[from * 4];
    const y0 = from < 0 ? this.height / 2 : this.screen[from * 4 + 1];
    let best = -1;
    let bestScore = Infinity;
    this.nodes.forEach((_, index) => {
      if (index === from) return;
      const x = this.screen[index * 4] - x0;
      const y = this.screen[index * 4 + 1] - y0;
      const along = x * dx + y * dy;
      if (from >= 0 && along <= 1) return;
      const score = from < 0 ? Math.hypot(x, y) : along + 2.4 * Math.abs(x * dy - y * dx);
      if (score < bestScore) {
        best = index;
        bestScore = score;
      }
    });
    return best < 0 ? null : this.nodes[best].id;
  }

  private indexOf(id: string | null): number {
    return id === null ? -1 : this.nodes.findIndex((node) => node.id === id);
  }

  private readColours(): Colours {
    const style = getComputedStyle(this.canvas);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const hues = { grey: token('--hue-grey') } as Record<Hue, string>;
    for (const hue of HUES) hues[hue] = token(`--hue-${hue}`);
    return {
      hues,
      text: token('--text'),
      muted: token('--muted'),
      ground: token('--ground'),
      edge: token('--edge'),
      font: style.fontFamily,
    };
  }

  private recolour(): void {
    // The canvas takes its colours from the stage around it, which React updates in the same commit.
    this.colours = this.readColours();
    this.dirty = true;
  }

  private arrange(): void {
    const { mode } = this.state;
    if (mode === 'clusters') this.layout = clusterLayout(this.nodes);
    else if (mode === 'timeline') this.layout = timelineLayout(this.nodes);
    else this.layout = null;
    this.layoutShown = 0;
    this.dirty = true;
    if (!this.still) return;
    for (let step = 0; step < 420; step += 1) this.step();
    this.energy = 0;
    this.layoutShown = 1;
  }

  private step(): void {
    const { nodes, position, velocity, layout } = this;
    const count = nodes.length;
    if (layout) {
      for (let i = 0; i < count; i += 1) {
        if (i === this.held) continue;
        const target = [layout.at[i][0], layout.at[i][1], 0];
        for (let axis = 0; axis < 3; axis += 1) {
          const at = i * 3 + axis;
          velocity[at] = (velocity[at] + (target[axis] - position[at]) * 0.045) * 0.74;
          position[at] += velocity[at];
        }
      }
      this.energy *= 0.985;
      return;
    }

    const flat = this.state.mode !== 'galaxy';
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
    for (const [a, b] of this.edges) {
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
    for (let i = 0; i < count; i += 1) {
      const at = i * 3;
      velocity[at] -= position[at] * 0.012;
      velocity[at + 1] -= position[at + 1] * 0.012;
      velocity[at + 2] -= position[at + 2] * (flat ? 0.2 : 0.012);
      for (let axis = 0; axis < 3; axis += 1) {
        velocity[at + axis] *= 0.82;
        if (i !== this.held) position[at + axis] += velocity[at + axis] * this.energy;
      }
    }
    this.energy *= 0.992;
  }

  /** Keeps the whole map in view until the person moves it themselves. */
  private frameMap(): void {
    // A note being dragged outward must not make the whole map shrink away under the pointer.
    if (this.moved || this.held >= 0 || !this.nodes.length) return;
    const { position, layout } = this;
    let [left, right, top, bottom, reach] = [Infinity, -Infinity, Infinity, -Infinity, 1];
    this.nodes.forEach((_, index) => {
      const [x, y, z] = position.subarray(index * 3, index * 3 + 3);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      reach = Math.max(reach, Math.hypot(x, y, z));
    });
    if (this.state.mode === 'galaxy') {
      // With titles there are also buttons and a hint along the bottom edge, which the map stays above.
      const below = this.state.labels ? PADDING : 0;
      this.fitted = Math.min(3.4, Math.min(this.width, this.height - below) / (2.15 * reach));
      this.wanted = { scale: this.fitted, x: 0, y: -below / 2 };
      return;
    }
    if (layout) {
      // The layout says where everything is going, so the camera can lead instead of chasing.
      left = Math.min(...layout.at.map(([x]) => x), ...layout.discs.map((disc) => disc.x - disc.r), layout.axis?.from ?? Infinity);
      right = Math.max(...layout.at.map(([x]) => x), ...layout.discs.map((disc) => disc.x + disc.r), layout.axis?.to ?? -Infinity);
      top = Math.min(...layout.at.map(([, y]) => y - 16), ...layout.captions.map((caption) => caption.y - 16));
      bottom = Math.max(...layout.at.map(([, y]) => y + 16), ...layout.discs.map((disc) => disc.y + disc.r), ...layout.captions.map((caption) => caption.y + 10));
    }
    const { labels } = this.state;
    const pad = labels ? PADDING : 20;
    // Titles are written to the right of their notes and need room there.
    const before = labels && !layout ? 150 : pad;
    const after = labels && !layout?.discs.length ? 170 : pad;
    const scale = clamp(
      Math.min((this.width - before - after) / Math.max(right - left, 40), (this.height - pad * 2) / Math.max(bottom - top, 40)),
      0.01,
      layout ? 1.7 : 2.6,
    );
    this.fitted = scale;
    this.wanted = {
      scale,
      x: (-(left + right) / 2) * scale + (before - after) / 2,
      y: (-(top + bottom) / 2) * scale,
    };
  }

  private project(): void {
    const { position, screen, scale } = this;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const cosX = Math.cos(this.pitch);
    const sinX = Math.sin(this.pitch);
    for (let i = 0; i < this.nodes.length; i += 1) {
      const x = position[i * 3];
      const y = position[i * 3 + 1];
      const z = position[i * 3 + 2];
      const x1 = x * cosY + z * sinY;
      const z1 = -x * sinY + z * cosY;
      const y1 = y * cosX - z1 * sinX;
      const z2 = y * sinX + z1 * cosX;
      const near = 1 / (1 + (this.depth * z2) / FOCAL);
      screen[i * 4] = this.width / 2 + this.offsetX + x1 * near * scale;
      screen[i * 4 + 1] = this.height / 2 + this.offsetY + y1 * near * scale;
      screen[i * 4 + 2] = z2;
      screen[i * 4 + 3] = near;
    }
  }

  private drawnRadius(index: number): number {
    return radiusOf(this.nodes[index].degree) * this.screen[index * 4 + 3] * clamp(this.scale, 0.6, 1.3);
  }

  private tick = (): void => {
    this.frame = requestAnimationFrame(this.tick);
    const galaxy = this.state.mode === 'galaxy';
    const focus = this.focusIndex();
    const drifting = galaxy && !this.still && !this.turning && this.held < 0 && this.hovered < 0 && this.state.selectedId === null;
    if (this.held >= 0) this.energy = Math.max(this.energy, 0.22);
    if (this.energy > 0.02) {
      this.step();
      // Two steps a frame early on, so a new map settles in a few seconds.
      if (this.energy > 0.3 && !this.layout) this.step();
      this.dirty = true;
    }

    const ease = this.still ? 1 : 0.14;
    const depth = galaxy ? 1 : 0;
    if (Math.abs(this.depth - depth) > 0.002) {
      this.depth += (depth - this.depth) * Math.min(1, ease * 0.8);
      this.dirty = true;
    } else this.depth = depth;
    if (galaxy) {
      if (Math.abs(this.spin) > 0.0002 && !this.turning) {
        this.yaw += this.spin;
        this.spin *= 0.95;
        this.dirty = true;
      } else if (drifting) {
        this.yaw += 0.0021;
        this.dirty = true;
      }
    } else if (Math.abs(this.yaw) > 0.001 || Math.abs(this.pitch) > 0.001) {
      // Unwind to face-on by the shortest way round.
      const keep = this.still ? 0 : 0.88;
      this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)) * keep;
      this.pitch *= keep;
      this.dirty = true;
    }

    this.frameMap();
    const { wanted } = this;
    if (this.scale === 0) Object.assign(this, { scale: wanted.scale, offsetX: wanted.x, offsetY: wanted.y });
    const cameraGap = Math.abs(wanted.scale / this.scale - 1) * 200 + Math.abs(wanted.x - this.offsetX) + Math.abs(wanted.y - this.offsetY);
    if (cameraGap > 0.2) {
      this.scale += (wanted.scale - this.scale) * ease;
      this.offsetX += (wanted.x - this.offsetX) * ease;
      this.offsetY += (wanted.y - this.offsetY) * ease;
      this.dirty = true;
    }

    const { matches } = this.state;
    const picking = focus >= 0 || matches !== null;
    let changing = 0;
    const move = (from: number, to: number) => {
      const next = Math.abs(to - from) < 0.01 ? to : from + (to - from) * (this.still ? 1 : 0.18);
      changing += Math.abs(next - from);
      return next;
    };
    this.dimmed = move(this.dimmed, picking ? 1 : 0);
    this.layoutShown = move(this.layoutShown, this.layout ? 1 : 0);
    for (let i = 0; i < this.nodes.length; i += 1) {
      const on = matches ? matches.has(this.nodes[i].id) || i === focus : i === focus || (focus >= 0 && this.linked[focus].has(i));
      this.lit[i] = move(this.lit[i], on ? 1 : 0);
    }
    if (changing > 0) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    this.project();
    if (this.draw(focus)) this.dirty = true;
  };

  private focusIndex(): number {
    const selected = this.indexOf(this.state.selectedId);
    return selected >= 0 ? selected : this.held >= 0 ? this.held : this.hovered;
  }

  /** Draws one frame. Returns true while labels are still fading. */
  private draw(focus: number): boolean {
    const { context: pen, colours, screen, nodes, layout } = this;
    pen.clearRect(0, 0, this.width, this.height);
    if (this.depth > 0.02) this.drawStars();
    if (layout) this.drawLayout(layout);

    const arcs = layout?.axis ? this.layoutShown : 0;
    pen.lineCap = 'round';
    for (const [a, b] of this.edges) {
      const hot = focus >= 0 && (a === focus || b === focus) ? Math.min(this.lit[a], this.lit[b]) : 0;
      const [x1, y1, x2, y2] = [screen[a * 4], screen[a * 4 + 1], screen[b * 4], screen[b * 4 + 1]];
      // On the timeline links rise over the notes between the two they join.
      const lift = arcs * Math.min(Math.abs(x2 - x1) * 0.42, 190);
      const trace = () => {
        pen.beginPath();
        pen.moveTo(x1, y1);
        if (lift > 1) pen.quadraticCurveTo((x1 + x2) / 2, Math.min(y1, y2) - lift, x2, y2);
        else pen.lineTo(x2, y2);
      };
      pen.globalAlpha = Math.min(1, 0.9 * Math.min(screen[a * 4 + 3], screen[b * 4 + 3])) * (1 - 0.72 * this.dimmed);
      pen.strokeStyle = colours.edge;
      pen.lineWidth = 1.25;
      trace();
      pen.stroke();
      if (hot > 0.01) {
        const from = a === focus ? a : b;
        pen.globalAlpha = 1;
        pen.strokeStyle = colours.hues[nodes[from].hue];
        pen.lineWidth = 2.25;
        const length = Math.hypot(x2 - x1, y2 - y1) + lift * 1.6;
        // The highlight runs outward from the chosen note.
        pen.setLineDash([length * hot, length * 2]);
        if (from === b) pen.lineDashOffset = 0;
        pen.beginPath();
        const [sx, sy, ex, ey] = from === a ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
        pen.moveTo(sx, sy);
        if (lift > 1) pen.quadraticCurveTo((x1 + x2) / 2, Math.min(y1, y2) - lift, ex, ey);
        else pen.lineTo(ex, ey);
        pen.stroke();
        pen.setLineDash([]);
      }
    }

    this.order.sort((a, b) => screen[b * 4 + 2] - screen[a * 4 + 2]);
    for (const index of this.order) {
      const x = screen[index * 4];
      const y = screen[index * 4 + 1];
      const lit = this.lit[index];
      const radius = this.drawnRadius(index) * (1 + 0.16 * lit);
      const far = this.depth > 0.02 ? clamp(0.35 + 0.65 * screen[index * 4 + 3], 0.35, 1) : 1;
      pen.globalAlpha = 1;
      // A gap in the ground's colour keeps links from running into the note.
      pen.fillStyle = colours.ground;
      pen.beginPath();
      pen.arc(x, y, radius + 2, 0, Math.PI * 2);
      pen.fill();
      pen.globalAlpha = far * (1 - 0.74 * this.dimmed * (1 - lit));
      pen.fillStyle = colours.hues[nodes[index].hue];
      pen.beginPath();
      pen.arc(x, y, radius, 0, Math.PI * 2);
      pen.fill();
      if (index === focus && lit > 0) {
        pen.globalAlpha = lit;
        pen.strokeStyle = colours.text;
        pen.lineWidth = 2;
        pen.beginPath();
        pen.arc(x, y, radius + 2 + 3 * lit, 0, Math.PI * 2);
        pen.stroke();
      }
    }
    pen.globalAlpha = 1;
    return this.state.labels ? this.drawLabels(focus) : false;
  }

  private drawStars(): void {
    const { context: pen } = this;
    const [cosY, sinY, cosX, sinX] = [Math.cos(this.yaw), Math.sin(this.yaw), Math.cos(this.pitch), Math.sin(this.pitch)];
    pen.fillStyle = this.colours.muted;
    this.stars.forEach(([x, y, z], index) => {
      const x1 = x * cosY + z * sinY;
      const z1 = -x * sinY + z * cosY;
      const y1 = y * cosX - z1 * sinX;
      const z2 = y * sinX + z1 * cosX;
      if (z2 < 0) return;
      pen.globalAlpha = 0.6 * this.depth * (z2 / 900);
      pen.beginPath();
      pen.arc(this.width / 2 + x1 * 0.95, this.height / 2 + y1 * 0.95, index % 5 === 0 ? 1.3 : 0.75, 0, Math.PI * 2);
      pen.fill();
    });
    pen.globalAlpha = 1;
  }

  private drawLayout(layout: FlatLayout): void {
    const { context: pen, colours, scale } = this;
    const at = (x: number, y: number): [number, number] => [
      this.width / 2 + this.offsetX + x * scale,
      this.height / 2 + this.offsetY + y * scale,
    ];
    for (const disc of layout.discs) {
      const [x, y] = at(disc.x, disc.y);
      pen.globalAlpha = 0.13 * this.layoutShown;
      pen.fillStyle = colours.hues[disc.hue];
      pen.beginPath();
      pen.arc(x, y, disc.r * scale * (0.86 + 0.14 * this.layoutShown), 0, Math.PI * 2);
      pen.fill();
    }
    pen.globalAlpha = this.layoutShown;
    if (layout.axis) {
      const [x1, y] = at(layout.axis.from, layout.axis.y);
      const [x2] = at(layout.axis.to, layout.axis.y);
      pen.strokeStyle = colours.edge;
      pen.lineWidth = 1.25;
      pen.beginPath();
      pen.moveTo(x1, y);
      pen.lineTo(x2, y);
      for (let i = 0; i < this.nodes.length; i += 1) {
        pen.moveTo(this.screen[i * 4], this.screen[i * 4 + 1]);
        pen.lineTo(this.screen[i * 4], y);
      }
      pen.stroke();
    }
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    let clear = -Infinity;
    for (const caption of layout.captions) {
      const [x, y] = at(caption.x, caption.y);
      pen.font = `600 13px ${colours.font}`;
      const count = caption.count === undefined ? '' : `  ${caption.count}`;
      const width = pen.measureText(caption.text + count).width;
      // Dates share one line, so leave out the ones that would run into the last.
      if (layout.axis && x - width / 2 < clear) continue;
      clear = x + width / 2 + 10;
      pen.textAlign = 'left';
      pen.fillStyle = colours.text;
      pen.fillText(caption.text, x - width / 2, y);
      pen.fillStyle = colours.muted;
      pen.fillText(count, x - width / 2 + pen.measureText(caption.text).width, y);
    }
    pen.globalAlpha = 1;
  }

  /** Writes titles where they fit, the picked out and most linked notes first. */
  private drawLabels(focus: number): boolean {
    const { context: pen, colours, nodes, screen } = this;
    const room = this.layout ? Infinity : LABELS_AT_REST * clamp((this.scale / Math.max(this.wanted.scale, 0.01)) ** 2 * (this.moved ? this.scale : 1), 1, 30);
    const ranked = nodes
      .map((_, index) => index)
      .sort((a, b) => this.lit[b] - this.lit[a] || nodes[b].degree - nodes[a].degree || nodes[b].at - nodes[a].at);
    // A title must not cover another title or another note.
    const taken: [number, number, number, number][] = nodes.map((_, index) => {
      const [x, y, r] = [screen[index * 4], screen[index * 4 + 1], this.drawnRadius(index)];
      return [x - r, y - r, x + r, y + r];
    });
    const picking = focus >= 0 || this.state.matches !== null;
    let fading = false;
    let shown = 0;
    pen.font = `500 12.5px ${colours.font}`;
    pen.textAlign = 'left';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    for (const index of ranked) {
      const node = nodes[index];
      const text = node.title.length > 30 ? `${node.title.slice(0, 29).trimEnd()}…` : node.title;
      const width = pen.measureText(text).width;
      const radius = this.drawnRadius(index);
      const x = screen[index * 4] + radius + 8;
      const y = screen[index * 4 + 1];
      const box: [number, number, number, number] = [x - 3, y - 9, x + width + 3, y + 9];
      const wanted = picking ? this.lit[index] > 0.5 : shown < room;
      const clear = wanted && (index === focus || !taken.some(([l, t, r, b]) => box[0] < r && box[2] > l && box[1] < b && box[3] > t));
      const target = clear ? 1 : 0;
      if (target) {
        taken.push(box);
        shown += 1;
      }
      const now = this.labelled[index];
      const next = Math.abs(target - now) < 0.02 || this.still ? target : now + (target - now) * 0.16;
      this.labelled[index] = next;
      if (next !== now) fading = true;
      if (next < 0.02) continue;
      pen.globalAlpha = next * (this.depth > 0.02 ? clamp(0.3 + 0.7 * screen[index * 4 + 3], 0.4, 1) : 1);
      pen.strokeStyle = colours.ground;
      pen.lineWidth = 4;
      pen.strokeText(text, x, y);
      pen.fillStyle = colours.text;
      pen.fillText(text, x, y);
    }
    pen.globalAlpha = 1;
    return fading;
  }

  private resize(): void {
    const ratio = window.devicePixelRatio || 1;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.dirty = true;
  }

  private hit(x: number, y: number): number {
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < this.nodes.length; i += 1) {
      const distance = Math.hypot(this.screen[i * 4] - x, this.screen[i * 4 + 1] - y);
      if (distance < this.drawnRadius(i) + 7 && distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Moves a note by a distance on the canvas, at whatever depth it is. */
  private carry(index: number, dx: number, dy: number): void {
    const by = 1 / (this.scale * this.screen[index * 4 + 3]);
    const [x, y] = [dx * by, dy * by];
    const [cosY, sinY, cosX, sinX] = [Math.cos(this.yaw), Math.sin(this.yaw), Math.cos(this.pitch), Math.sin(this.pitch)];
    // The canvas's right and down directions, turned back into the map's own axes.
    this.position[index * 3] += x * cosY + y * sinX * sinY;
    this.position[index * 3 + 1] += y * cosX;
    this.position[index * 3 + 2] += x * sinY - y * sinX * cosY;
    this.velocity.fill(0, index * 3, index * 3 + 3);
  }

  private listen(): void {
    const { canvas } = this;
    let pressed = false;
    let travelled = 0;
    let last = { x: 0, y: 0 };
    const where = (event: MouseEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const on = <K extends keyof HTMLElementEventMap>(name: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      canvas.addEventListener(name, handler, options);
      this.cleanups.push(() => canvas.removeEventListener(name, handler, options));
    };

    on('pointerdown', (event) => {
      if (event.button !== 0) return;
      pressed = true;
      travelled = 0;
      last = where(event);
      this.held = this.hit(last.x, last.y);
      this.turning = this.held < 0;
      this.spin = 0;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    });
    on('pointermove', (event) => {
      const now = where(event);
      if (pressed) {
        const dx = now.x - last.x;
        const dy = now.y - last.y;
        travelled += Math.abs(dx) + Math.abs(dy);
        last = now;
        if (this.held >= 0) {
          if (travelled > 4) this.carry(this.held, dx, dy);
        } else if (this.state.mode === 'galaxy') {
          this.yaw += dx * 0.006;
          this.spin = dx * 0.006;
          this.pitch = clamp(this.pitch - dy * 0.006, -1.3, 1.3);
        } else {
          this.wanted = { ...this.wanted, x: this.wanted.x + dx, y: this.wanted.y + dy };
          this.offsetX += dx;
          this.offsetY += dy;
          this.moved = true;
        }
      } else {
        const next = this.hit(now.x, now.y);
        if (next === this.hovered) return;
        this.hovered = next;
        canvas.style.cursor = next >= 0 ? 'pointer' : 'grab';
      }
      this.dirty = true;
    });
    const release = () => {
      if (!pressed) return;
      pressed = false;
      const held = this.held;
      this.held = -1;
      this.turning = false;
      if (this.still) this.spin = 0;
      this.dirty = true;
      canvas.style.cursor = held >= 0 ? 'pointer' : 'grab';
      if (travelled < 5) this.events.onSelect(held >= 0 ? this.nodes[held].id : null);
      else if (this.layout) this.energy = 1;
    };
    on('pointerup', release);
    on('pointercancel', release);
    on('pointerleave', () => {
      this.hovered = -1;
      this.dirty = true;
    });
    on('dblclick', (event) => {
      const { x, y } = where(event);
      const index = this.hit(x, y);
      if (index >= 0) this.events.onOpen(this.nodes[index].id);
      else this.fit();
    });
    on(
      'wheel',
      (event) => {
        event.preventDefault();
        const { x, y } = where(event);
        this.zoomBy(Math.exp(-event.deltaY * 0.0014), x, y);
      },
      { passive: false },
    );
    canvas.style.cursor = 'grab';
  }
}
