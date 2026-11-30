// Bounds for local geographic data and its untrusted worker reply. No engine imports.
import { isRecord } from './policy';
import { MAX_SVG, MAX_SVG_JOB } from './diagram-policy';
export const MAX_GEOJSON = 8;
export const MAX_GEOJSON_SOURCE = 32768;
export const MAX_GEOJSON_INPUT = 131072;
export const MAX_GEOJSON_FEATURES = 64;
export const MAX_GEOJSON_POSITIONS = 2048;
export const MAX_GEOJSON_PATH = 512;
export type GeoJSONResult = { kind: 'svg'; light: string; dark: string; description: string; features: string[] } | { kind: 'error'; message: string };
export function isGeoJSONResults(value: unknown): value is GeoJSONResult[] {
  if (!Array.isArray(value) || value.length > MAX_GEOJSON) return false;
  let size = 0;
  for (const item of value) {
    if (!isRecord(item)) return false;
    if (item.kind === 'error' && typeof item.message === 'string' && item.message.length <= 256) continue;
    if (item.kind !== 'svg' || typeof item.light !== 'string' || typeof item.dark !== 'string' || item.light.length > MAX_SVG || item.dark.length > MAX_SVG ||
        typeof item.description !== 'string' || item.description.length > 512 || !Array.isArray(item.features) || item.features.length > MAX_GEOJSON_FEATURES) return false;
    for (const label of item.features) if (typeof label !== 'string' || label.length > 512) return false;
    size += item.light.length + item.dark.length;
    if (size > MAX_SVG_JOB) return false;
  }
  return true;
}
