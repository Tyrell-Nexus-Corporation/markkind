// The pinned browser package embeds its own WASM and starts a disposable worker.
import { D2 } from '@d2lang/d2';
import { D2_CUTOFF_MS } from './policy';
import { MAX_D2, MAX_D2_SOURCE, MAX_SVG, MAX_SVG_JOB, type D2Result } from './diagram-policy';

export async function renderD2(sources: string[], until = performance.now() + D2_CUTOFF_MS): Promise<D2Result[]> {
  const fallback: D2Result = { kind: 'error', message: 'D2 diagram unsupported or invalid. Source retained.' };
  if (sources.length > MAX_D2) throw new Error('Too many D2 diagrams');
  const results: D2Result[] = sources.map(() => fallback);
  let remaining = MAX_SVG_JOB;
  if (until <= performance.now()) return results;
  const engine = new D2();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // version() waits for WASM without submitting document input. In D2 0.5.0
    // dispose() itself waits for readiness, so never block fallback on cleanup.
    const ready = await Promise.race([
      engine.version().then(() => true, () => false),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), until - performance.now()); }),
    ]);
    clearTimeout(timer);
    const budget = Math.min(1500, until - performance.now());
    if (!ready || budget <= 0) return results;
    // One timer for all fences and both palettes. Disposal rejects pending calls.
    let expired = false;
    timer = setTimeout(() => { expired = true; void engine.dispose(); }, budget);
    for (const [index, source] of sources.entries()) {
      if (expired) break;
      if (source.length > MAX_D2_SOURCE || !source.trim()) continue;
      try {
        // String input supplies one virtual file only. Never resolve imports or assets.
        const { diagram } = await engine.compile(source, { layout: 'dagre', animateDuration: 0 });
        // Check effective configuration, not words in labels or comments.
        const config = diagram.config;
        if (config && Object.entries(config).some(([key, value]) => value != null &&
            !(key === 'sketch' && value === false) && !(['themeID', 'animateDuration'].includes(key) && value === 0))) continue;
        if (!diagram.shapes.length || diagram.shapes.length > 128 || diagram.connections.length > 256 ||
            diagram.layers?.length || diagram.scenarios?.length || diagram.steps?.length || diagram.legend ||
            [diagram.root, ...diagram.shapes, ...diagram.connections].some(item => item.icon || item.link || item.tooltip || item.animated || ('language' in item && item.language))) continue;
        const render = (themeID: number) => engine.render(diagram, { themeID, noXMLTag: true, pad: 24, sketch: false, animateInterval: 0 });
        const light = await render(0);
        if (light.length > MAX_SVG || light.length > remaining) continue;
        const dark = await render(200);
        if (dark.length > MAX_SVG || light.length + dark.length > remaining) continue;
        remaining -= light.length + dark.length;
        results[index] = { kind: 'svg', light, dark };
      } catch { /* Never expose engine errors or discard adjacent blocks. */ }
    }
  } finally {
    clearTimeout(timer);
    void engine.dispose();
  }
  return results;
}
