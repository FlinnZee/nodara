// Generates the Nodara brand assets from one geometry definition, so every
// variant (light, dark, monochrome, app icon) shares the exact same lattice.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brand = join(root, 'assets', 'brand');

// Pointy-top hexagon: the six axes shared by the inner ring and the outer spurs.
const AXES = [-90, -30, 30, 90, 150, 210].map((deg) => (deg * Math.PI) / 180);
const n = (v) => Number(v.toFixed(2));

const MARK = { inner: 100, outer: 186, center: 27, innerNode: 14.5, outerNode: 21, stroke: 5 };
// Heavier, tighter drawing so the lattice survives at 16-32px.
const ICON = { inner: 94, outer: 174, center: 32, innerNode: 18.5, outerNode: 24.5, stroke: 9 };

const PALETTES = {
  light: { center: '#0a0a0a', inner: '#3d3d3d', outer: '#787878', edge: '#a6a6a6' },
  dark: { center: '#ffffff', inner: '#c6c6c6', outer: '#8c8c8c', edge: '#505050' },
  black: { center: '#000000', inner: '#000000', outer: '#000000', edge: '#000000' },
  white: { center: '#ffffff', inner: '#ffffff', outer: '#ffffff', edge: '#ffffff' },
};

function lattice(geometry, palette, cx = 256, cy = 256) {
  const at = (radius, angle) => [n(cx + radius * Math.cos(angle)), n(cy + radius * Math.sin(angle))];
  const inner = AXES.map((a) => at(geometry.inner, a));
  const outer = AXES.map((a) => at(geometry.outer, a));
  const line = ([x1, y1], [x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`;
  const edges = [
    ...inner.map((p) => line([cx, cy], p)),
    ...inner.map((p, i) => line(p, inner[(i + 1) % inner.length])),
    ...inner.map((p, i) => line(p, outer[i])),
  ].join('');
  const dots = (points, r, fill) =>
    points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`).join('');
  return [
    `<path d="${edges}" fill="none" stroke="${palette.edge}" stroke-width="${geometry.stroke}" stroke-linecap="round"/>`,
    dots(outer, geometry.outerNode, palette.outer),
    dots(inner, geometry.innerNode, palette.inner),
    dots([[cx, cy]], geometry.center, palette.center),
  ].join('');
}

const svg = (width, height, body, title = 'Nodara') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;

const mark = (palette) => svg(512, 512, lattice(MARK, palette));

// The wordmark is live text set in Geist 600; outline it before sending to print.
function lockup(palette, ink, muted) {
  const symbol = `<g transform="translate(0 0) scale(0.5)">${lattice(MARK, palette)}</g>`;
  const word = `<text x="268" y="134" font-family="Geist, Inter, system-ui, sans-serif" font-size="92" font-weight="600" letter-spacing="-2.5" fill="${ink}">Nodara</text>`;
  const tagline = `<text x="272" y="180" font-family="Geist, Inter, system-ui, sans-serif" font-size="24" font-weight="400" fill="${muted}">Your Ideas. Your Universe.</text>`;
  return svg(640, 256, symbol + word + tagline);
}

function appIcon(tile, border, palette) {
  const plate = `<rect x="16" y="16" width="480" height="480" rx="108" fill="${tile}" stroke="${border}" stroke-width="4"/>`;
  return svg(512, 512, plate + lattice(ICON, palette));
}

const files = {
  'mark-light.svg': mark(PALETTES.light),
  'mark-dark.svg': mark(PALETTES.dark),
  'logo-light.svg': lockup(PALETTES.light, '#0a0a0a', '#5c5c5c'),
  'logo-dark.svg': lockup(PALETTES.dark, '#ffffff', '#b4b4b4'),
  'monochrome/mark-black.svg': mark(PALETTES.black),
  'monochrome/mark-white.svg': mark(PALETTES.white),
  'app-icon-light.svg': appIcon('#ffffff', '#dcdcdc', PALETTES.light),
  'app-icon-dark.svg': appIcon('#050506', '#2a2a2a', PALETTES.dark),
};

await mkdir(join(brand, 'monochrome'), { recursive: true });
await mkdir(join(brand, 'raster'), { recursive: true });
for (const [name, content] of Object.entries(files)) {
  await writeFile(join(brand, name), content);
}

const rasters = [
  ['app-icon-light.svg', 'app-icon-light-1024.png', 1024],
  ['app-icon-dark.svg', 'app-icon-dark-1024.png', 1024],
  ['mark-light.svg', 'mark-light-512.png', 512],
  ['mark-dark.svg', 'mark-dark-512.png', 512],
  ['app-icon-light.svg', 'avatar-light-400.png', 400],
  ['app-icon-light.svg', 'favicon-32.png', 32],
];
for (const [source, target, size] of rasters) {
  await sharp(Buffer.from(files[source]), { density: 72 * (size / 512) })
    .resize(size, size)
    .png()
    .toFile(join(brand, 'raster', target));
}

console.log(`Wrote ${Object.keys(files).length} vectors and ${rasters.length} rasters to assets/brand`);
