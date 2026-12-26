// The pinned browser package embeds its own WASM and starts a disposable worker.
import { D2 } from './d2-client';
import { isRecord } from './policy';
import { MAX_D2, MAX_D2_SOURCE, MAX_SVG, MAX_SVG_JOB, type D2Result } from './diagram-policy';

export async function renderD2(sources: string[]): Promise<D2Result[]> {
  const fallback: D2Result = { kind: 'error', message: 'D2 diagram unsupported or invalid. Source retained.' };
  if (sources.length > MAX_D2) throw new Error('Too many D2 diagrams');
  const results: D2Result[] = sources.map(() => fallback);
  let remaining = MAX_SVG_JOB;
  const engine = new D2();
  // Dispose rejects pending calls and terminates the actual layout worker. Chrome
  // may let that worker run for two more seconds, but its reply is already ignored.
  // The enclosing document worker remains subject to the controller's hard deadline.
  const timer = setTimeout(() => { void engine.dispose(); }, 1500);
  try {
    for (const [index, source] of sources.entries()) {
      if (source.length > MAX_D2_SOURCE || !source.trim()) continue;
      try {
        // String input supplies one virtual file only. Never resolve imports or assets.
        const { diagram } = await engine.compile(source, { layout: 'dagre', animateDuration: 0 });
        // Check effective configuration, not words in labels or comments.
        if (!isRecord(diagram) || !Array.isArray(diagram.shapes) || !Array.isArray(diagram.connections)) continue;
        const config = diagram.config;
        if (config != null && !isRecord(config)) continue;
        if (config && Object.entries(config).some(([key, value]) => value != null &&
            !(key === 'sketch' && value === false) && !(['themeID', 'animateDuration'].includes(key) && value === 0))) continue;
        if (!diagram.shapes.length || diagram.shapes.length > 128 || diagram.connections.length > 256 ||
            [diagram.layers, diagram.scenarios, diagram.steps].some(list => list != null && (!Array.isArray(list) || list.length)) || diagram.legend ||
            [diagram.root, ...diagram.shapes, ...diagram.connections].some((item: unknown) => !isRecord(item) || item.icon || item.link || item.tooltip || item.animated || ('language' in item && item.language))) continue;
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
    await engine.dispose();
  }
  return results;
}
