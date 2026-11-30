// RFC 7946 coordinate overview, entirely inside the terminable worker. No basemap or loaders.
import { isRecord } from './policy';
import { MAX_SVG, MAX_SVG_JOB } from './diagram-policy';
import { MAX_GEOJSON, MAX_GEOJSON_SOURCE, MAX_GEOJSON_INPUT, MAX_GEOJSON_FEATURES, MAX_GEOJSON_POSITIONS, MAX_GEOJSON_PATH, type GeoJSONResult } from './geojson-policy';

type Position = [number, number, ...number[]];
type Shape = { kind: 'point'; point: Position } | { kind: 'line'; points: Position[] } | { kind: 'polygon'; rings: Position[][] };
type Feature = { label: string; type: string; shapes: Shape[] };
type Bounds = { west: number; south: number; east: number; north: number };
const palettes = {
  light: { paper: '#ffffff', ink: '#20252b', point: '#a02e55', line: '#155db0', area: '#d8e9dd', edge: '#29613e' },
  dark: { paper: '#20252b', ink: '#e6e9ed', point: '#ff9dbd', line: '#80baff', area: '#334d3e', edge: '#8cd4a1' }
};
const places = (shape: Shape): Position[] => shape.kind === 'point' ? [shape.point] : shape.kind === 'line' ? shape.points : shape.rings.flat();
function bounds(points: Position[]): Bounds {
  return points.reduce((box, [lon, lat]) => ({ west: Math.min(box.west, lon), south: Math.min(box.south, lat), east: Math.max(box.east, lon), north: Math.max(box.north, lat) }),
    { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity });
}
const extent = (b: Bounds): string => `longitude ${b.west} to ${b.east}, latitude ${b.south} to ${b.north} degrees`;
const fail = (reason: string): never => { throw new Error(reason); };

type Segment = [Position, Position];
function segments(points: Position[]): Segment[] {
  const result: Segment[] = [];
  let previous: Position | undefined;
  for (const point of points) { if (previous) result.push([previous, point]); previous = point; }
  return result;
}
const cross = (a: Position, b: Position, c: Position): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const onSegment = (a: Position, b: Position, p: Position): boolean => cross(a, b, p) === 0 && p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
function intersects([a, b]: Segment, [c, d]: Segment): boolean {
  const ac = cross(a, b, c), ad = cross(a, b, d), ca = cross(c, d, a), cb = cross(c, d, b);
  return (ac < 0 && ad > 0 || ac > 0 && ad < 0) && (ca < 0 && cb > 0 || ca > 0 && cb < 0) ||
    onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}
function inside(point: Position, edges: Segment[]): boolean {
  let result = false;
  for (const [a, b] of edges) {
    if (onSegment(a, b, point)) return false;
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}

function parseGeoJSON(source: string): Feature[] {
  const data: unknown = JSON.parse(source);
  let positions = 0, geometries = 0, parts = 0;
  function position(value: unknown): Position {
    if (!Array.isArray(value) || value.length < 2 || value.length > 3 || !value.every(n => typeof n === 'number' && Number.isFinite(n))) return fail('Positions need two or three finite numbers');
    const [lon, lat] = value;
    if (typeof lon !== 'number' || typeof lat !== 'number' || Math.abs(lon) > 180 || Math.abs(lat) > 90) return fail('Longitude must be within -180 to 180 and latitude within -90 to 90');
    if (++positions > MAX_GEOJSON_POSITIONS) return fail('Position limit exceeded (2048)');
    return [lon, lat, ...value.slice(2)];
  }
  function array(value: unknown, max: number): unknown[] {
    if (!Array.isArray(value) || !value.length) return fail('Empty or missing geometry');
    if (value.length > max) return fail('Geometry collection or path limit exceeded');
    return value;
  }
  function line(value: unknown, ring = false): Position[] {
    const points = array(value, MAX_GEOJSON_PATH).map(position);
    if (points.length < (ring ? 4 : 2)) return fail(ring ? 'A ring needs at least four positions' : 'A line needs at least two positions');
    const first = points[0], last = points.at(-1);
    if (!first || !last) return fail('Empty geometry');
    if (ring && (first.length !== last.length || first.some((n, i) => n !== last[i]))) return fail('Polygon rings must be closed with identical positions');
    if (points.every(p => p[0] === first[0] && p[1] === first[1])) return fail('Collapsed line or ring');
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a && b && Math.abs(a[0] - b[0]) > 180) return fail('Cut antimeridian crossings into separate parts before viewing');
    }
    if (ring) {
      // Translate before the area sum to avoid cancellation at small geographic extents.
      let area = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (a && b) area += (a[0] - first[0]) * (b[1] - first[1]) - (b[0] - first[0]) * (a[1] - first[1]);
      }
      if (area === 0) return fail('Polygon ring has zero area');
    }
    return points;
  }
  function polygon(value: unknown): Shape {
    const rings = array(value, 16).map(r => line(r, true));
    if (rings.reduce((n, r) => n + r.length, 0) > MAX_GEOJSON_PATH) return fail('Polygon path limit exceeded (512 positions)');
    const edges = rings.map(segments);
    // At most 512 positions per polygon. Reject ambiguous topology instead of
    // letting even-odd fill turn an invalid hole into an extra filled island.
    for (const ring of edges) for (const [i, a] of ring.entries()) {
      if (a[0][0] === a[1][0] && a[0][1] === a[1][1]) return fail('Repeated polygon vertex is unsupported');
      for (const [j, b] of ring.entries()) {
        if (j > i + 1 && !(i === 0 && j === ring.length - 1) && intersects(a, b)) return fail('Self-intersecting polygon rings are unsupported');
      }
    }
    for (const [i, a] of edges.entries()) for (const [j, b] of edges.entries()) {
      if (j <= i) continue;
      const aStart = a[0]?.[0], bStart = b[0]?.[0];
      if (!aStart || !bStart) return fail('Empty polygon ring');
      if (a.some(x => b.some(y => intersects(x, y)))) return fail('Touching or intersecting polygon rings are unsupported');
      if (i === 0 ? !inside(bStart, a) : inside(aStart, b) || inside(bStart, a)) return fail('Polygon holes must be inside the shell and must not overlap');
    }
    return { kind: 'polygon', rings };
  }
  function geometry(value: unknown, depth = 0): Shape[] {
    if (!isRecord(value) || typeof value.type !== 'string') return fail('Expected a GeoJSON geometry');
    if (Object.hasOwn(value, 'crs')) return fail('Custom coordinate reference systems are unsupported; use WGS84 longitude and latitude');
    if (++geometries > 128 || depth > 4) return fail('Geometry count or nesting limit exceeded');
    let shapes: Shape[];
    switch (value.type) {
      case 'Point': shapes = [{ kind: 'point', point: position(value.coordinates) }]; break;
      case 'LineString': shapes = [{ kind: 'line', points: line(value.coordinates) }]; break;
      case 'Polygon': shapes = [polygon(value.coordinates)]; break;
      case 'MultiPoint': shapes = array(value.coordinates, 256).map(p => ({ kind: 'point', point: position(p) })); break;
      case 'MultiLineString': shapes = array(value.coordinates, 128).map(p => ({ kind: 'line', points: line(p) })); break;
      case 'MultiPolygon': shapes = array(value.coordinates, 64).map(polygon); break;
      case 'GeometryCollection': return array(value.geometries, 128).flatMap(g => geometry(g, depth + 1));
      default: return fail('Unsupported GeoJSON geometry type');
    }
    parts += shapes.length;
    if (parts > 256) return fail('Geometry part limit exceeded (256)');
    return shapes;
  }
  function feature(value: unknown): Feature {
    if (!isRecord(value) || value.type !== 'Feature' || !(value.properties === null || isRecord(value.properties)) || !Object.hasOwn(value, 'geometry')) return fail('Expected a Feature with geometry and properties');
    if (Object.hasOwn(value, 'crs')) return fail('Custom coordinate reference systems are unsupported');
    const label = isRecord(value.properties) ? value.properties.name ?? value.properties.title ?? value.id : value.id;
    const text = typeof label === 'string' || typeof label === 'number' && Number.isFinite(label) ? String(label) : 'Unnamed feature';
    return { label: text.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120) + (text.length > 120 ? '…' : ''),
      type: value.geometry === null ? 'No geometry' : isRecord(value.geometry) && typeof value.geometry.type === 'string' ? value.geometry.type : 'Geometry',
      shapes: value.geometry === null ? [] : geometry(value.geometry) };
  }
  if (!isRecord(data)) return fail('Expected a GeoJSON object, not a URL or dataset reference');
  if (Object.hasOwn(data, 'crs')) return fail('Custom coordinate reference systems are unsupported; use WGS84 longitude and latitude');
  if (data.type === 'FeatureCollection') return array(data.features, MAX_GEOJSON_FEATURES).map(feature);
  if (data.type === 'Feature') return [feature(data)];
  return [{ label: 'Geometry', type: typeof data.type === 'string' ? data.type : 'Geometry', shapes: geometry(data) }];
}

export function renderGeoJSON(source: string): Extract<GeoJSONResult, { kind: 'svg' }> {
  const features = parseGeoJSON(source);
  const all = features.flatMap(f => f.shapes.flatMap(places));
  if (!all.length) return fail('No positions to display');
  const box = bounds(all);
  const scale = Math.min(576 / Math.max(0.000001, box.east - box.west), 336 / Math.max(0.000001, box.north - box.south));
  const centerX = (box.west + box.east) / 2, centerY = (box.south + box.north) / 2;
  const project = ([lon, lat]: Position): [number, number] => [320 + (lon - centerX) * scale, 200 - (lat - centerY) * scale];
  const number = (n: number): string => String(Math.round(n * 1000) / 1000);
  const path = (points: Position[]): string => points.map((point, i) => (i ? 'L' : 'M') + project(point).map(number).join(' ')).join('');
  const description = `GeoJSON overview. ${features.length} feature${features.length === 1 ? '' : 's'}. North up, east right. Bounds: ${extent(box)}. Equirectangular longitude/latitude view, not a distance or area scale. No basemap. Elevation ignored. Numbered descriptions follow.`;
  const descriptions = features.map(f => {
    const points = f.shapes.flatMap(places);
    const holes = f.shapes.reduce((n, s) => n + (s.kind === 'polygon' ? s.rings.length - 1 : 0), 0);
    return `${f.label} — ${f.type}${points.length ? `; ${points.length} positions; ${extent(bounds(points))}${holes ? `; ${holes} hole${holes === 1 ? '' : 's'}` : ''}` : '; nothing drawn'}.`;
  });
  const badges: { x: number; y: number; anchor: [number, number]; index: number }[] = [];
  features.forEach((f, index) => {
    const first = f.shapes[0], point = first && places(first)[0];
    if (!point) return;
    const anchor = project(point), x = Math.min(614, anchor[0] + 6), y = Math.max(32, anchor[1] - 22);
    const grid = Array.from({ length: 285 }, (_, i) => ({ x: 8 + i % 19 * 32, y: 32 + Math.floor(i / 19) * 24 }));
    grid.sort((a, b) => (a.x - x) ** 2 + (a.y - y) ** 2 - (b.x - x) ** 2 - (b.y - y) ** 2);
    const spot = [{ x, y }, ...grid].find(a => badges.every(b => Math.abs(a.x - b.x) >= 29 || Math.abs(a.y - b.y) >= 24));
    if (!spot) return fail('Feature label layout limit exceeded');
    badges.push({ ...spot, anchor, index });
  });
  function draw(mode: keyof typeof palettes): string {
    const p = palettes[mode];
    const shapes = features.flatMap(f => f.shapes);
    const paths = shapes.filter(s => s.kind === 'polygon').map(s => `<path d="${s.rings.map(r => path(r) + 'Z').join('')}" fill="${p.area}" fill-rule="evenodd" stroke="${p.edge}" stroke-width="2"/>`);
    paths.push(...shapes.filter(s => s.kind === 'line').map(s => `<path d="${path(s.points)}" fill="none" stroke="${p.line}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`));
    paths.push(...shapes.filter(s => s.kind === 'point').map(s => { const [x, y] = project(s.point).map(number); return `<circle cx="${x}" cy="${y}" r="5" fill="${p.point}" stroke="${p.paper}" stroke-width="1"/>`; }));
    const leaders = badges.map(({ x, y, anchor: [ax, ay] }) => `<line x1="${number(ax)}" y1="${number(ay)}" x2="${number(x + 12.5)}" y2="${number(y + 10)}" stroke="${p.ink}" stroke-width="1"/>`).join('');
    for (const { x, y, index } of badges) paths.push(`<rect x="${number(x)}" y="${number(y)}" width="25" height="20" rx="3" fill="${p.paper}"/><text x="${number(x + 12.5)}" y="${number(y + 15)}" text-anchor="middle" font-size="14" fill="${p.ink}">${index + 1}</text>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><title>GeoJSON coordinate overview</title><rect width="640" height="400" fill="${p.paper}"/><text x="320" y="20" text-anchor="middle" font-size="14" fill="${p.ink}">North ↑</text>${leaders}${paths.join('')}</svg>`;
    if (svg.length > MAX_SVG) return fail('SVG output limit exceeded');
    return svg;
  }
  return { kind: 'svg', light: draw('light'), dark: draw('dark'), description, features: descriptions };
}

export function renderGeoJSONs(sources: string[]): GeoJSONResult[] {
  let input = 0, output = 0;
  return sources.slice(0, MAX_GEOJSON).map(source => {
    try {
      input += source.length;
      if (source.length > MAX_GEOJSON_SOURCE || input > MAX_GEOJSON_INPUT) return fail('Input limit exceeded');
      const result = renderGeoJSON(source);
      output += result.light.length + result.dark.length;
      if (output > MAX_SVG_JOB) return fail('Document SVG output limit exceeded');
      return result;
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'Invalid JSON' : error instanceof Error ? error.message : 'Unsupported data';
      return { kind: 'error', message: `GeoJSON: ${reason.slice(0, 210)}. Source retained.` };
    }
  });
}
