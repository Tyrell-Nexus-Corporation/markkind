// Shared bounds and the untrusted worker-result contract, without importing an engine.
import { isRecord } from './policy';
export const MAX_MERMAID = 16;
export const MAX_MERMAID_SOURCE = 8192;
export const MAX_D2 = 4;
export const MAX_D2_SOURCE = 4096;
export type D2Result = { kind: 'svg'; light: string; dark: string } | { kind: 'error'; message: string };
export function isD2Results(value: unknown): value is D2Result[] {
  return isMermaidResults(value) && value.length <= MAX_D2 &&
    value.every(item => item.kind === 'error' || Object.keys(item).length === 3);
}
export const MAX_SVG = 65536;
export const MAX_SVG_JOB = 524288;
export const MAX_SVG_EDGE = 4096;
export const MAX_SVG_PIXELS = 4 * 1024 * 1024;
export const MAX_MERMAID_NOTICE = 256;
export const MAX_TREEMAP_KEY = 16384;
export type TreemapKeyRow = { kind: 'section' | 'leaf'; depth: number; label: string; value: number };
export const MAX_RAILROAD_KEY = 16384;
export type RailroadKeyRow = { rule: string; expression: string; min: string; max: string | null };
type MermaidPresentation = { key?: never; repetitionKey?: never } | { key: TreemapKeyRow[]; repetitionKey?: never } | { key?: never; repetitionKey: RailroadKeyRow[] };
export type MermaidResult = ({ kind: 'svg'; light: string; dark: string; notice?: string } & MermaidPresentation) | { kind: 'error'; message: string };
export function isRailroadKey(value: unknown): value is RailroadKeyRow[] {
  if (!Array.isArray(value) || !value.length || value.length > 256 || Object.keys(value).length !== value.length) return false;
  let size = 0;
  const count = (n: unknown): n is string => typeof n === 'string' && /^(?:0|[1-9][0-9]{0,127})$/.test(n);
  for (const row of value) {
    if (!isRecord(row) || Object.keys(row).length !== 4 || !Object.keys(row).every(key => ['rule', 'expression', 'min', 'max'].includes(key))) return false;
    if (typeof row.rule !== 'string' || !row.rule || typeof row.expression !== 'string' || !row.expression || !count(row.min) || (row.max !== null && !count(row.max))) return false;
    if (row.max !== null && (row.max.length < row.min.length || (row.max.length === row.min.length && row.max < row.min))) return false;
    if ((size += row.rule.length + row.expression.length + row.min.length + (row.max?.length ?? 0)) > MAX_RAILROAD_KEY) return false;
  }
  return JSON.stringify(value).length <= MAX_RAILROAD_KEY;
}
export function isTreemapKey(value: unknown): value is TreemapKeyRow[] {
  if (!Array.isArray(value) || !value.length || value.length > 256 || Object.keys(value).length !== value.length) return false;
  let previousDepth = -1, previousKind = '', size = 0;
  for (const row of value) {
    if (!isRecord(row) || Object.keys(row).length !== 4 || !Object.keys(row).every(key => ['kind', 'depth', 'label', 'value'].includes(key))) return false;
    if ((row.kind !== 'section' && row.kind !== 'leaf') || typeof row.depth !== 'number' || !Number.isInteger(row.depth) || row.depth < 0 || row.depth > 16 || typeof row.label !== 'string' || typeof row.value !== 'number' || !Number.isFinite(row.value) || row.value < 0) return false;
    if (row.depth > previousDepth + 1 || (row.depth > previousDepth && previousDepth >= 0 && previousKind !== 'section')) return false;
    if ((size += row.label.length) > MAX_TREEMAP_KEY) return false;
    previousDepth = row.depth; previousKind = row.kind;
  }
  return JSON.stringify(value).length <= MAX_TREEMAP_KEY;
}
export function isMermaidResults(value: unknown): value is MermaidResult[] {
  if (!Array.isArray(value) || value.length > MAX_MERMAID || Object.keys(value).length !== value.length) return false;
  let size = 0;
  for (const item of value) {
    if (!isRecord(item)) return false;
    const keys = Object.keys(item);
    if (item.kind === 'error' && typeof item.message === 'string' && item.message.length <= 256 && keys.length === 2 && Object.hasOwn(item, 'kind') && Object.hasOwn(item, 'message')) continue;
    if (item.kind !== 'svg' || typeof item.light !== 'string' || typeof item.dark !== 'string' || item.light.length > MAX_SVG || item.dark.length > MAX_SVG) return false;
    const hasNotice = Object.hasOwn(item, 'notice');
    if (hasNotice && (typeof item.notice !== 'string' || !item.notice.length || item.notice.length > MAX_MERMAID_NOTICE)) return false;
    const hasKey = Object.hasOwn(item, 'key');
    if (hasKey && !isTreemapKey(item.key)) return false;
    const hasRepetitions = Object.hasOwn(item, 'repetitionKey');
    if (hasRepetitions && (hasKey || !isRailroadKey(item.repetitionKey))) return false;
    if (keys.length !== 3 + Number(hasNotice) + Number(hasKey) + Number(hasRepetitions) || !keys.every(key => ['kind', 'light', 'dark', 'notice', 'key', 'repetitionKey'].includes(key))) return false;
    size += item.light.length + item.dark.length + (typeof item.notice === 'string' ? item.notice.length : 0) + (hasKey ? JSON.stringify(item.key).length : 0) + (hasRepetitions ? JSON.stringify(item.repetitionKey).length : 0);
    if (size > MAX_SVG_JOB) return false;
  }
  return true;
}
