// The Nodara lattice. Geometry matches scripts/build-brand.mjs, which produces
// the standalone brand files; tones come from the theme so both variants stay matched.
const AXES = [-90, -30, 30, 90, 150, 210].map((degrees) => (degrees * Math.PI) / 180);
const FULL = { inner: 100, outer: 186, center: 27, innerNode: 14.5, outerNode: 21, stroke: 5 };
// Below about 40px the hairlines vanish, so the small mark is drawn heavier.
const SMALL = { inner: 106, outer: 200, center: 36, innerNode: 21, outerNode: 28, stroke: 12 };

const point = (radius: number, angle: number): [number, number] => [
  256 + radius * Math.cos(angle),
  256 + radius * Math.sin(angle),
];

interface MarkProps {
  size?: number;
  className?: string;
  title?: string;
  /** Adds a slow pulse through the nodes, for large decorative uses. */
  alive?: boolean;
}

export function Mark({ size = 24, className, title, alive }: MarkProps) {
  const geometry = size <= 40 ? SMALL : FULL;
  const inner = AXES.map((angle) => point(geometry.inner, angle));
  const outer = AXES.map((angle) => point(geometry.outer, angle));
  const edges = [
    ...inner.map(([x, y]) => `M256 256L${x} ${y}`),
    ...inner.map(([x, y], i) => `M${x} ${y}L${inner[(i + 1) % 6][0]} ${inner[(i + 1) % 6][1]}`),
    ...inner.map(([x, y], i) => `M${x} ${y}L${outer[i][0]} ${outer[i][1]}`),
  ].join('');

  return (
    <svg
      className={[className, alive && 'mark-alive'].filter(Boolean).join(' ') || undefined}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {alive && (
        <>
          <circle className="mark-halo" cx="256" cy="256" r={geometry.inner} />
          <circle className="mark-halo is-late" cx="256" cy="256" r={geometry.inner} />
        </>
      )}
      <path d={edges} fill="none" stroke="var(--mark-edge)" strokeWidth={geometry.stroke} strokeLinecap="round" />
      {outer.map(([x, y], i) => (
        <circle key={`o${i}`} className="mark-node" style={{ ['--i' as string]: i + 6 }} cx={x} cy={y} r={geometry.outerNode} fill="var(--mark-outer)" />
      ))}
      {inner.map(([x, y], i) => (
        <circle key={`i${i}`} className="mark-node" style={{ ['--i' as string]: i }} cx={x} cy={y} r={geometry.innerNode} fill="var(--mark-inner)" />
      ))}
      <circle className="mark-node" cx="256" cy="256" r={geometry.center} fill="var(--mark-center)" />
    </svg>
  );
}
