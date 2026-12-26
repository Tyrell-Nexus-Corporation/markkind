// Runs only in the opaque renderer's dedicated worker; it has no broker channel.
// elkjs 0.12.2 exports its constructor and assigns self.onmessage. Initialize it
// before installing our handler, not when the first ELK diagram requests layout.
import 'elkjs/lib/elk-worker.min.js';
import { parseDocument } from './markdown';
import { isProfile, isRecord, isStamp, MAX_BYTES } from './policy';
import { isHighlightSources } from './highlight-policy';
import { MAX_SVG_JOB } from './diagram-policy';
// One worker runs one job. The controller sends this shortly before its hard limit.
let finish: () => void;
const finished = new Promise<void>(resolve => { finish = resolve; });
self.onmessage = async (event: MessageEvent<unknown>) => {
  const data = event.data;
  if (isRecord(data) && data.kind === 'finish') { finish(); return; }
  if (isRecord(data) && data.kind === 'highlight' && isStamp(data.stamp) && isHighlightSources(data.sources)) {
    try {
      const highlights = (await import('./highlight')).renderHighlights(data.sources);
      self.postMessage({ kind: 'highlights', stamp: data.stamp, highlights });
    } catch { self.postMessage({ kind: 'highlights', stamp: data.stamp, highlights: null }); }
    return;
  }
  if (!isRecord(data) || !isStamp(data.stamp) || typeof data.text !== 'string' || data.text.length > MAX_BYTES || typeof data.stall !== 'boolean' || !isProfile(data.profile)) return;
  const { text, stamp, stall } = data;
  self.postMessage({ kind: 'started', stamp, extensionAPI: typeof chrome !== 'undefined' && !!chrome.runtime });
  if (stall) {
    let last = performance.now();
    while (true) {
      // A synchronous infinite job with observable liveness, selected only by the trusted diagnostic control.
      if (performance.now() - last > 50) { self.postMessage({ kind: 'heartbeat', stamp }); last = performance.now(); }
    }
  }
  try {
    const parsed = parseDocument(text, data.profile);
    const math = parsed.math.length ? (await import('./math')).renderMath(parsed.math) : [];
    const mermaid = parsed.mermaid.length ? await (await import('./mermaid')).renderMermaid(parsed.mermaid) : [];
    const d2 = parsed.d2.length ? await (await import('./d2')).renderD2(parsed.d2, finished) : [];
    const geojson = parsed.geojson.length ? (await import('./geojson')).renderGeoJSONs(parsed.geojson) : [];
    const remainingSVG = MAX_SVG_JOB - geojson.reduce((n, r) => n + (r.kind === 'svg' ? r.light.length + r.dark.length : 0), 0);
    const topojson = parsed.topojson.length ? (await import('./topojson')).renderTopoJSONs(parsed.topojson, remainingSVG) : [];
    const stl = parsed.stl.length ? (await import('./stl')).parseSTLs(parsed.stl) : [];
    self.postMessage({ kind: 'result', stamp, html: parsed.html, refs: parsed.refs, math, mermaid, d2, geojson, topojson, stl });
  } catch {
    self.postMessage({ kind: 'error', stamp });
  }
};
