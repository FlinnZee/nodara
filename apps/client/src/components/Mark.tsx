// Geometry matches scripts/build-brand.mjs, which produces the standalone brand files.
const AXES = [-90, -30, 30, 90, 150, 210].map((degrees) => (degrees * Math.PI) / 180);
const FULL = { inner: 100, outer: 186, center: 30, innerNode: 14.5, outerNode: 21, stroke: 6 };
// Below about 40px the hairlines vanish, so the small mark is drawn heavier.
const SMALL = { inner: 106, outer: 200, center: 46, innerNode: 21, outerNode: 30, stroke: 15 };

const point = (radius: number, angle: number): [number, number] => [
  256 + radius * Math.cos(angle),
  256 + radius * Math.sin(angle),
];

/** How many parts the mark is drawn from: its centre, six inner and six outer points. */
export const MARK_PARTS = 13;

interface MarkProps {
  size?: number;
  title?: string;
  /** Parts drawn so far, from the centre outward. All of them when left out. */
  parts?: number;
  className?: string;
}

/** The Nodara lattice, in the current text colour with a centre in the theme's bright colour. */
export function Mark({ size = 24, title, parts = MARK_PARTS, className }: MarkProps) {
  const geometry = size <= 40 ? SMALL : FULL;
  const inner = AXES.map((angle) => point(geometry.inner, angle));
  const outer = AXES.map((angle) => point(geometry.outer, angle));
  const hasInner = (index: number) => parts > 1 + (index % 6);
  const hasOuter = (index: number) => parts > 7 + index;
  const lines: [string, boolean][] = [
    ...inner.map(([x, y], i): [string, boolean] => [`M256 256L${x} ${y}`, hasInner(i)]),
    ...inner.map(([x, y], i): [string, boolean] => {
      const [nextX, nextY] = inner[(i + 1) % 6];
      return [`M${x} ${y}L${nextX} ${nextY}`, hasInner(i) && hasInner(i + 1)];
    }),
    ...inner.map(([x, y], i): [string, boolean] => [`M${x} ${y}L${outer[i][0]} ${outer[i][1]}`, hasOuter(i)]),
  ];

  return (
    <svg
      className={`mark${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {lines.map(([path, on]) => (
        <path key={path} d={path} pathLength="1" className={on ? undefined : 'is-off'} strokeWidth={geometry.stroke} />
      ))}
      {outer.map(([x, y], i) => (
        <circle key={`o${x},${y}`} className={hasOuter(i) ? undefined : 'is-off'} cx={x} cy={y} r={geometry.outerNode} />
      ))}
      {inner.map(([x, y], i) => (
        <circle key={`i${x},${y}`} className={hasInner(i) ? undefined : 'is-off'} cx={x} cy={y} r={geometry.innerNode} />
      ))}
      <circle className="mark-centre" cx="256" cy="256" r={geometry.center} />
    </svg>
  );
}
