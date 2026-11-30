// Validate and budget topology before the bundled converter allocates expanded geometry.
import { feature } from 'topojson-client';
import type { GeometryObject, Topology, Transform } from 'topojson-specification';
import { isRecord } from './policy';
import { renderGeoJSON } from './geojson';
import { MAX_GEOJSON, MAX_GEOJSON_SOURCE, MAX_GEOJSON_INPUT, MAX_GEOJSON_FEATURES, MAX_GEOJSON_POSITIONS, MAX_GEOJSON_PATH, type GeoJSONResult } from './geojson-policy';
import { MAX_SVG_JOB } from './diagram-policy';

type Position = [number, number, ...number[]];
type Metadata = { name: string | number };
type Arc = { points: Position[]; first: Position; last: Position };
const MAX_ARCS = 256;
const MAX_REFERENCES = 2048;
const MAX_EXPANDED_JSON = 262144;
const fail = (reason: string): never => { throw new Error(reason); };
const same = (a: Position, b: Position): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

function array(value: unknown, max: number, min = 1): unknown[] {
  if (!Array.isArray(value) || value.length < min) return fail('Empty or missing topology array');
  if (value.length > max) return fail('Topology collection or path limit exceeded');
  return value;
}
function pair(value: unknown): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return fail('Transform needs two finite numbers per scale and translate');
  const [x, y] = value;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return fail('Transform needs two finite numbers per scale and translate');
  return [x, y];
}
function position(value: unknown, quantized: boolean): Position {
  const values = array(value, 3, 2), [x, y] = values;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return fail('Positions need two or three finite numbers');
  if (quantized && (![x, y].every(n => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647))) return fail('Quantized coordinates must be signed 32-bit integers');
  const z = values[2];
  if (z !== undefined && (typeof z !== 'number' || !Number.isFinite(z))) return fail('Elevation must be finite');
  return z === undefined ? [x, y] : [x, y, z];
}
function geographic(p: Position): Position {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) return fail('Longitude must be within -180 to 180 and latitude within -90 to 90');
  return p;
}

export function convertTopoJSON(source: string): string {
  if (source.length > MAX_GEOJSON_SOURCE) return fail('Input limit exceeded');
  const data: unknown = JSON.parse(source);
  if (!isRecord(data) || data.type !== 'Topology' || !isRecord(data.objects)) return fail('Expected a Topology with named objects, not a URL or dataset reference');
  if (Object.hasOwn(data, 'crs')) return fail('Custom coordinate reference systems are unsupported');
  let transform: Transform | undefined;
  if (Object.hasOwn(data, 'transform')) {
    if (!isRecord(data.transform)) return fail('Invalid transform');
    transform = { scale: pair(data.transform.scale), translate: pair(data.transform.translate) };
    if (transform.scale.some(n => n <= 0)) return fail('Transform scales must be positive');
  }
  function absolute(p: Position): Position {
    return geographic(transform ? [p[0] * transform.scale[0] + transform.translate[0], p[1] * transform.scale[1] + transform.translate[1], ...p.slice(2)] : p);
  }
  let stored = 0, expanded = 0, references = 0, geometries = 0, parts = 0, features = 0;
  const arcs: Arc[] = array(data.arcs, MAX_ARCS, 0).map(value => {
    const points = array(value, MAX_GEOJSON_PATH, 2).map(p => position(p, !!transform));
    stored += points.length;
    if (stored > MAX_GEOJSON_POSITIONS) return fail('Stored position limit exceeded (2048)');
    let x = 0, y = 0;
    const decoded = points.map(p => {
      if (!transform) return absolute(p);
      x += p[0]; y += p[1];
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return fail('Delta accumulation is not a safe integer');
      return absolute([x, y, ...p.slice(2)]);
    });
    const first = decoded[0], last = decoded.at(-1);
    if (!first || !last) return fail('Empty arc');
    return { points, first, last };
  });
  function spend(count: number): void {
    expanded += count;
    if (expanded > MAX_GEOJSON_POSITIONS) return fail('Expanded position work limit exceeded (2048)');
  }
  function path(value: unknown, ring = false): number[] {
    const indexes: number[] = [];
    let first: Position | undefined, last: Position | undefined, count = 0;
    for (const ref of array(value, MAX_REFERENCES)) {
      if (typeof ref !== 'number' || !Number.isSafeInteger(ref)) return fail('Invalid arc reference; expected an integer');
      // The library uses bitwise complement for reversal. Range-check before it can coerce an index.
      const index = ref < 0 ? -ref - 1 : ref;
      const arc = arcs[index];
      if (!arc) return fail('Invalid arc reference; no such arc');
      if (++references > MAX_REFERENCES) return fail('Arc reference limit exceeded (2048)');
      spend(arc.points.length);
      const start = ref < 0 ? arc.last : arc.first, end = ref < 0 ? arc.first : arc.last;
      if (last && !same(last, start)) return fail('Disconnected arcs must share identical endpoints');
      count += arc.points.length - (last ? 1 : 0);
      if (count > MAX_GEOJSON_PATH) return fail('Expanded path limit exceeded (512 positions)');
      first ??= start; last = end; indexes.push(ref);
    }
    if (ring && (!first || !last || count < 4 || !same(first, last))) return fail('Polygon rings must be closed with at least four positions');
    return indexes;
  }
  function polygon(value: unknown): number[][] {
    const before = expanded;
    const rings = array(value, 16).map(r => path(r, true));
    if (expanded - before > MAX_GEOJSON_PATH) return fail('Expanded polygon work limit exceeded (512 positions)');
    return rings;
  }
  function point(value: unknown): Position {
    spend(1);
    const p = position(value, !!transform); absolute(p); return p;
  }
  function geometry(value: unknown, name: string, depth = 0): GeometryObject<Metadata> {
    if (!isRecord(value)) return fail('Expected a topology geometry');
    if (Object.hasOwn(value, 'crs')) return fail('Custom coordinate reference systems are unsupported');
    if (++geometries > 128 || depth > 4) return fail('Geometry count or nesting limit exceeded');
    if (value.properties != null && !isRecord(value.properties)) return fail('Geometry properties must be an object or null');
    if (value.id !== undefined && !(typeof value.id === 'string' || typeof value.id === 'number' && Number.isFinite(value.id))) return fail('Geometry ID must be a string or finite number');
    const label = isRecord(value.properties) ? value.properties.name ?? value.properties.title ?? value.id ?? name : value.id ?? name;
    const properties: Metadata = { name: typeof label === 'string' ? label.slice(0, 121) : typeof label === 'number' && Number.isFinite(label) ? label : name.slice(0, 121) };
    let result: GeometryObject<Metadata>, added = 1;
    switch (value.type) {
      case 'Point': result = { type: 'Point', coordinates: point(value.coordinates), properties }; break;
      case 'MultiPoint': {
        const coordinates = array(value.coordinates, 256).map(point); added = coordinates.length;
        result = { type: 'MultiPoint', coordinates, properties }; break;
      }
      case 'LineString': result = { type: 'LineString', arcs: path(value.arcs), properties }; break;
      case 'MultiLineString': {
        const lines = array(value.arcs, 128).map(p => path(p)); added = lines.length;
        result = { type: 'MultiLineString', arcs: lines, properties }; break;
      }
      case 'Polygon': result = { type: 'Polygon', arcs: polygon(value.arcs), properties }; break;
      case 'MultiPolygon': {
        const polygons = array(value.arcs, 64).map(polygon); added = polygons.length;
        result = { type: 'MultiPolygon', arcs: polygons, properties }; break;
      }
      case 'GeometryCollection': return { type: 'GeometryCollection', geometries: array(value.geometries, 128).map(g => geometry(g, name, depth + 1)), properties };
      default: return fail('Unsupported topology geometry type');
    }
    parts += added;
    if (parts > 256) return fail('Geometry part limit exceeded (256)');
    return result;
  }
  const objects = Object.entries(data.objects);
  if (!objects.length || objects.length > MAX_GEOJSON_FEATURES) return fail('Named object count must be within 1 to 64');
  // Construct only validated geometry and bounded text. Foreign members, bbox and property trees never reach the converter.
  const validated = objects.map(([name, value]) => {
    const object = geometry(value, name);
    features += object.type === 'GeometryCollection' ? object.geometries.length : 1;
    if (features > MAX_GEOJSON_FEATURES) return fail('Converted feature limit exceeded (64)');
    return object;
  });
  const topology: Topology = { type: 'Topology', objects: {}, arcs: arcs.map(a => a.points), transform };
  const converted = validated.flatMap(object => {
    const result = feature(topology, object);
    return result.type === 'FeatureCollection' ? result.features : [result];
  });
  const json = JSON.stringify({ type: 'FeatureCollection', features: converted });
  if (json.length > MAX_EXPANDED_JSON) return fail('Converted JSON output limit exceeded');
  return json;
}

export function renderTopoJSONs(sources: string[], outputBudget = MAX_SVG_JOB): GeoJSONResult[] {
  let input = 0, output = 0;
  return sources.slice(0, MAX_GEOJSON).map(source => {
    try {
      input += source.length;
      if (input > MAX_GEOJSON_INPUT) return fail('Input limit exceeded');
      const result = renderGeoJSON(convertTopoJSON(source));
      output += result.light.length + result.dark.length;
      if (output > outputBudget) return fail('Document SVG output limit exceeded');
      return { ...result, description: result.description.replace(/^GeoJSON/, 'TopoJSON') };
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'Invalid JSON' : error instanceof Error ? error.message : 'Unsupported data';
      return { kind: 'error', message: `TopoJSON: ${reason.slice(0, 210)}. Source retained.` };
    }
  });
}
