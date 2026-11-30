// Strict text STL parsing in the document worker. Authored normals never control shading.
import { MAX_STL, MAX_STL_SOURCE, MAX_STL_INPUT, MAX_STL_FACETS, MAX_STL_TOTAL_FACETS, isSTLMesh, type STLMesh, type STLResult } from './stl-policy';
type Point = [number, number, number];
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const fail = (reason: string): never => { throw new Error(reason); };
export function parseSTL(source: string): STLMesh {
  if (source.length > MAX_STL_SOURCE) return fail('Input limit exceeded');
  if (/[^\t\r\n\x20-\x7e]/.test(source)) return fail('Unsupported ASCII characters (binary, Unicode or controls)');
  const lines = source.replace(/\r\n?/g, '\n').trim().split('\n');
  const first = /^solid(?:[ \t]+(.*))?$/.exec(lines.shift()?.trim() ?? '');
  const last = /^endsolid(?:[ \t]+(.*))?$/.exec(lines.pop()?.trim() ?? '');
  if (!first || !last) return fail('Expected one ASCII solid with endsolid');
  const name = first[1]?.trim() ?? '';
  if (name.length > 120) return fail('Solid name limit exceeded');
  if (last[1]?.trim() && last[1].trim() !== name) return fail('Solid names do not match');
  const tokens = lines.join('\n').trim().split(/[ \t\n]+/);
  let cursor = 0;
  const word = (expected: string): void => { if (tokens[cursor++] !== expected) fail(`Expected ${expected}`); };
  const scalar = (): number => {
    const token = tokens[cursor++] ?? '';
    if (!number.test(token)) return fail('Expected a finite decimal number');
    const value = Number(token);
    if (!Number.isFinite(value) || Math.abs(value) > 1000000) return fail('Coordinate or normal exceeds the finite 1000000 bound');
    if (value === 0 && /[1-9]/.test(token.split(/[eE]/)[0] ?? '')) return fail('Number underflows the supported precision');
    return value;
  };
  const point = (): Point => [scalar(), scalar(), scalar()];
  const points: Point[] = [];
  if (tokens.length === 1 && tokens[0] === '') return fail('Empty mesh');
  while (cursor < tokens.length) {
    if (points.length / 3 >= MAX_STL_FACETS) return fail('Facet limit exceeded');
    word('facet'); word('normal'); point(); word('outer'); word('loop');
    for (let i = 0; i < 3; i++) { word('vertex'); points.push(point()); }
    word('endloop'); word('endfacet');
  }
  const low: Point = [Infinity, Infinity, Infinity], high: Point = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (const axis of [0, 1, 2] as const) { low[axis] = Math.min(low[axis], p[axis]); high[axis] = Math.max(high[axis], p[axis]); }
  const half: Point = [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2];
  const radius = Math.hypot(...half);
  if (!Number.isFinite(radius) || radius <= 1e-12) return fail('Collapsed mesh or extent below supported precision');
  // Translate before centering so a tiny mesh far from zero does not lose its midpoint to rounding.
  const normalized: Point[] = points.map(p => [((p[0] - low[0]) - half[0]) / radius, ((p[1] - low[1]) - half[1]) / radius, ((p[2] - low[2]) - half[2]) / radius]);
  for (let i = 0; i < normalized.length; i += 3) {
    const a = normalized[i], b = normalized[i + 1], c = normalized[i + 2];
    if (!a || !b || !c) return fail('Incomplete facet');
    const u = b.map((n, j) => n - (a[j] ?? 0)), v = c.map((n, j) => n - (a[j] ?? 0));
    const [ux = 0, uy = 0, uz = 0] = u, [vx = 0, vy = 0, vz = 0] = v;
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) <= 1e-12) return fail('Degenerate facet or facet below supported precision');
  }
  const mesh: STLMesh = { kind: 'mesh', positions: normalized.flat(), description: `ASCII STL${name ? ': ' + name : ''}. ${points.length / 3} facets. Bounds X ${low[0]} to ${high[0]}, Y ${low[1]} to ${high[1]}, Z ${low[2]} to ${high[2]}. Units unspecified. Orthographic solid overview; Z is up. Open STL source for the original text.` };
  if (!isSTLMesh(mesh)) return fail('Normalized mesh exceeds supported bounds');
  return mesh;
}
export function parseSTLs(sources: string[]): STLResult[] {
  let input = 0, facets = 0;
  return sources.slice(0, MAX_STL).map(source => {
    try {
      input += source.length;
      if (input > MAX_STL_INPUT) return fail('Document input limit exceeded');
      const mesh = parseSTL(source);
      facets += mesh.positions.length / 9;
      if (facets > MAX_STL_TOTAL_FACETS) return fail('Document facet limit exceeded');
      return mesh;
    } catch (error) { return { kind: 'error', message: `STL: ${error instanceof Error ? error.message.slice(0, 210) : 'Invalid mesh'}. Source retained.` }; }
  });
}
