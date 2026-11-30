// Fixed mesh and raster budgets at both worker boundaries. No DOM or engine imports.
import { isRecord } from './policy';
export const MAX_STL = 4;
export const MAX_STL_SOURCE = 131072;
export const MAX_STL_INPUT = 262144;
export const MAX_STL_FACETS = 512;
export const MAX_STL_TOTAL_FACETS = 1024;
export const STL_WIDTH = 640;
export const STL_HEIGHT = 400;
export const MAX_STL_PIXEL_TESTS = 8000000;
export type STLMesh = { kind: 'mesh'; positions: number[]; description: string };
export type STLResult = STLMesh | { kind: 'error'; message: string };
export type STLView = { yaw: number; pitch: number; zoom: number };
export const initialSTLView = (): STLView => ({ yaw: 30, pitch: 25, zoom: 1 });
export function isSTLMesh(value: unknown): value is STLMesh {
  if (!isRecord(value) || value.kind !== 'mesh' || typeof value.description !== 'string' || value.description.length > 512 ||
      !Array.isArray(value.positions) || !value.positions.length || value.positions.length % 9 || value.positions.length > MAX_STL_FACETS * 9) return false;
  const keys = Object.keys(value);
  if (keys.length !== 3 || !keys.every(key => key === 'kind' || key === 'positions' || key === 'description') || Object.keys(value.positions).length !== value.positions.length) return false;
  for (const n of value.positions) if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1) return false;
  return true;
}
export function isSTLResults(value: unknown): value is STLResult[] {
  if (!Array.isArray(value) || value.length > MAX_STL || Object.keys(value).length !== value.length) return false;
  let facets = 0;
  for (const item of value) {
    if (isRecord(item) && item.kind === 'error' && typeof item.message === 'string' && item.message.length <= 256 && Object.keys(item).length === 2 && Object.hasOwn(item, 'kind') && Object.hasOwn(item, 'message')) continue;
    if (!isSTLMesh(item)) return false;
    facets += item.positions.length / 9;
    if (facets > MAX_STL_TOTAL_FACETS) return false;
  }
  return true;
}
export function isSTLView(value: unknown): value is STLView {
  return isRecord(value) && typeof value.yaw === 'number' && Number.isFinite(value.yaw) && value.yaw >= 0 && value.yaw < 360 &&
    typeof value.pitch === 'number' && Number.isFinite(value.pitch) && Math.abs(value.pitch) <= 90 &&
    typeof value.zoom === 'number' && Number.isFinite(value.zoom) && value.zoom >= 0.5 && value.zoom <= 2;
}
