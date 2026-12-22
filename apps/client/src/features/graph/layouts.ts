import type { Hue } from '../../lib/colour';
import type { GraphNode } from './data';

export interface Caption {
  text: string;
  count?: number;
  x: number;
  y: number;
}

/** Places for every note, in the units the scene draws in, with whatever explains them. */
export interface FlatLayout {
  at: [number, number][];
  captions: Caption[];
  /** Filled circles behind a group of notes. */
  discs: { x: number; y: number; r: number; hue: Hue }[];
  /** A horizontal line the notes stand on. */
  axis: { from: number; to: number; y: number } | null;
}

const GOLDEN_ANGLE = 2.399963;
const SPACING = 25;

export const radiusOf = (degree: number): number => 3.6 + 2 * Math.sqrt(degree);

/** One circle per folder or tag, the largest in the middle and the rest packed around it. */
export function clusterLayout(nodes: GraphNode[]): FlatLayout {
  const groups = new Map<string, number[]>();
  nodes.forEach((node, index) => {
    const members = groups.get(node.group);
    if (members) members.push(index);
    else groups.set(node.group, [index]);
  });
  const ordered = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

  const at: [number, number][] = nodes.map(() => [0, 0]);
  const captions: Caption[] = [];
  const discs: FlatLayout['discs'] = [];
  let step = 0;
  let last = 0;
  for (const [name, members] of ordered) {
    members.sort((a, b) => nodes[b].degree - nodes[a].degree || nodes[a].title.localeCompare(nodes[b].title));
    const inner = members.length === 1 ? 0 : SPACING * Math.sqrt(members.length);
    const r = inner + 34;
    // Walk outward along a spiral until the circle, with room for its name, touches no other.
    // Where the last circle found no room, another of its size will not either, so go on from there.
    if (r !== last) step = 0;
    last = r;
    let x = 0;
    let y = 0;
    for (; ; step += 1) {
      const out = (r / 5) * Math.sqrt(step);
      x = Math.cos(step * 0.21) * out * 1.35;
      y = Math.sin(step * 0.21) * out;
      const touches = discs.some((disc) => {
        const [dx, dy, reach] = [(disc.x - x) * 0.94, disc.y - y, disc.r + r + 34];
        return dx * dx + dy * dy < reach * reach;
      });
      if (!touches) break;
    }
    discs.push({ x, y, r, hue: nodes[members[0]].hue });
    captions.push({ text: name, count: members.length, x, y: y - r - 13 });
    members.forEach((member, position) => {
      const out = members.length === 1 ? 0 : SPACING * Math.sqrt(position + 0.4);
      at[member] = [x + Math.cos(position * GOLDEN_ANGLE) * out, y + Math.sin(position * GOLDEN_ANGLE) * out];
    });
  }
  return { at, captions, discs, axis: null };
}

const MAX_COLUMNS = 24;
const COLUMN_WIDTH = 104;
/** A crowded day spreads sideways once it is taller than this many notes. */
const MIN_STACK = 28;
const STACK_WIDTH = 304;

const dayOf = (at: number): Date => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};
const weekOf = (at: number): Date => {
  const day = dayOf(at);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7));
};
const monthOf = (at: number): Date => {
  const day = dayOf(at);
  return new Date(day.getFullYear(), day.getMonth(), 1);
};

/** Room a title takes beside its note, in the units of the layout. */
const labelRoom = (title: string) => Math.min(title.length, 30) * 8.6 + 44;

/**
 * Notes over the day they were last edited; over weeks or months once there are too many days.
 * Each takes the lowest line where its title does not run into another note.
 */
export function timelineLayout(nodes: GraphNode[]): FlatLayout {
  const dayLabel: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  const scales: [(at: number) => Date, Intl.DateTimeFormatOptions][] = [
    [dayOf, dayLabel],
    [weekOf, dayLabel],
    [monthOf, { month: 'short', year: 'numeric' }],
  ];
  const columnsBy = (start: (at: number) => Date) => {
    const columns = new Map<number, number[]>();
    nodes.forEach((node, index) => {
      const key = start(node.at).getTime();
      const members = columns.get(key);
      if (members) members.push(index);
      else columns.set(key, [index]);
    });
    return [...columns].sort((a, b) => a[0] - b[0]);
  };
  let [start, format] = scales[0];
  let columns = columnsBy(start);
  for (let next = 1; columns.length > MAX_COLUMNS && next < scales.length; next += 1) {
    [start, format] = scales[next];
    columns = columnsBy(start);
  }

  const widthOf = (count: number) => {
    // About as many notes high as makes the whole day the shape of a window.
    const stack = Math.max(MIN_STACK, Math.ceil(2.4 * Math.sqrt(count)));
    return { stack, width: (Math.ceil(count / stack) - 1) * STACK_WIDTH };
  };
  const total = columns.reduce((sum, [, members]) => sum + widthOf(members.length).width + COLUMN_WIDTH, 0);
  const at: [number, number][] = nodes.map(() => [0, 0]);
  const captions: Caption[] = [];
  const lines: number[] = [];
  let from = (COLUMN_WIDTH - total) / 2;
  for (const [key, members] of columns) {
    const { stack, width } = widthOf(members.length);
    captions.push({ text: new Date(key).toLocaleDateString('en-GB', format), x: from + width / 2, y: 26 });
    members.sort((a, b) => nodes[a].at - nodes[b].at);
    members.forEach((member, position) => {
      const x = from + Math.floor(position / stack) * STACK_WIDTH;
      let line = lines.findIndex((free) => free <= x);
      if (line < 0) line = lines.length;
      lines[line] = x + labelRoom(nodes[member].title);
      at[member] = [x, -26 - line * 40];
    });
    from += width + COLUMN_WIDTH;
  }
  const axis = columns.length ? { from: -total / 2, to: total / 2, y: 0 } : null;
  return { at, captions, discs: [], axis };
}
