// Test-only replacement for the Mermaid adapter. The unmodified, pinned browser bundle
// runs at the top of this classic worker. Only the fixed XY fixture can enter it.
import example from './fixtures/mermaid-r4-xy.mmd';

const errorInfo = e => ({name:e.name, message:e.message, stack:String(e.stack).split('\n').slice(0, 5).join('\n')});
export async function renderMermaid(sources) {
  if (sources.length !== 1 || sources[0] !== example.trimEnd()) throw new Error('Not the R4 XY fixture');
  const source = sources[0], engine = self.mermaid;
  const options = {startOnLoad:false, securityLevel:'strict', suppressErrorRendering:true, maxTextSize:8192, maxEdges:256};
  engine.initialize(options);
  const observation = {kind:'r4-xy-observation', worker:self instanceof DedicatedWorkerGlobalScope,
    document:typeof document, window:typeof window, extensionAPI:!!globalThis.chrome?.runtime};
  // Distinguish an absent plugin, a strict label parser failure, and a render failure.
  observation.numericControl = (await engine.parse('xychart\nbar [10, 30, 20]')).diagramType;
  observation.detected = engine.detectType(source);
  try { observation.parsed = (await engine.parse(source)).diagramType; }
  catch (e) { observation.parseError = errorInfo(e); }
  try {
    const light = await engine.render('orchard', source);
    engine.initialize({...options, theme:'dark'});
    const dark = await engine.render('orchard', source);
    return [{kind:'svg', light:light.svg, dark:dark.svg}]; // Real result, still subject to the reader's SVG checks.
  } catch (e) {
    observation.renderError = errorInfo(e);
    return [{kind:'error', message:`Mermaid 12.3.0: ${e.message}. Source retained.`}];
  } finally {
    observation.httpResources = performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).map(r => r.name);
    self.postMessage(observation); // The test observes this locally; the product renderer ignores it.
  }
}
