// Pure URL and version checks shared by the controller and focused tests.
export const MAX_BYTES = 1024 * 1024;
export const RENDER_LIMIT_MS = 3000;
// The controller asks a job to finish with what it has before the limit stops it.
// Send a message, never a clock reading: after a laptop sleeps, a page and a new
// worker can disagree about the time by as long as it slept.
export const FINISH_AFTER_MS = RENDER_LIMIT_MS - 400;
export type Profile = 'commonmark' | 'github' | 'technical';
export function isProfile(value: unknown): value is Profile { return value === 'commonmark' || value === 'github' || value === 'technical'; }
export type Stamp = { session: string; revision: number; generation: number; job: number };
export type Source = { kind: 'file' | 'web'; url: string; tabId: number; navigation: number }
  | { kind: 'selected'; url: string; file: File };
export function hostPattern(url: string): string {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Invalid site permission');
  // Browser host permissions cover all ports. Document grants still bind the exact URL.
  return `${parsed.protocol}//${parsed.hostname}/*`;
}
export function sameStamp(a: Stamp, b: Stamp): boolean {
  return sameSnapshot(a, b) && a.job === b.job;
}
export function sameSnapshot(a: Stamp, b: Stamp): boolean {
  return a.session === b.session && a.revision === b.revision && a.generation === b.generation;
}
export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
export function isStamp(x: unknown): x is Stamp {
  return isRecord(x) && typeof x.session === 'string' && Number.isSafeInteger(x.revision)
    && Number.isSafeInteger(x.generation) && Number.isSafeInteger(x.job) && Number(x.job) >= 0 && Number(x.revision) >= 0 && Number(x.generation) >= 0;
}
export function resourceURL(reference: string, base: string): string {
  const url = navigationURL(reference, base);
  if (!url.startsWith('https:') && !url.startsWith('file:')) throw new Error('Remote PNGs require HTTPS');
  return url;
}
export function navigationURL(reference: string, base: string): string {
  if (reference.length > 4096) throw new Error('Resource URL too long');
  const url = new URL(reference, base);
  const source = new URL(base);
  if (url.username || url.password) throw new Error('URL credentials are forbidden');
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw new Error('Unsupported resource scheme');
  if (url.protocol === 'file:' && source.protocol !== 'file:') throw new Error('Web documents cannot read files');
  if (source.protocol === 'https:' && url.protocol === 'http:') throw new Error('HTTPS downgrade blocked');
  if (url.protocol === 'file:' && url.host) throw new Error('Nonlocal file host blocked');
  url.hash = '';
  return url.href;
}
export async function boundedBytes(response: Response, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body) throw new Error(`Read failed (${response.status})`);
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) throw new Error('Resource exceeds 1 MiB');
      parts.push(value);
    }
  } finally { await reader.cancel(); reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
export function pngData(bytes: Uint8Array): string {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || !signature.every((n, i) => bytes[i] === n)) throw new Error('Only PNG image bytes are supported');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (width === 0 || height === 0 || width > 4096 || height > 4096 || width * height > 4_000_000) throw new Error('Image dimensions exceed prototype bound');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return 'data:image/png;base64,' + btoa(binary);
}
