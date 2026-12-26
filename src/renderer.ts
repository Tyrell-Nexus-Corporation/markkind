// The frame has an opaque origin; its port reports data but carries no authority.
import DOMPurify from 'dompurify';
import workerSource from './worker.ts?worker';
import { isProfile, isRecord, isStamp, sameStamp, resourceURL, type Profile, type Stamp } from './policy';
import { headingIds } from './headings';
import { tableOfContents } from './table-of-contents';
import type { MathResult } from './math';
import { isD2Results, isMermaidResults, type D2Result, type MermaidResult } from './diagram-policy';
import { sanitizeD2 } from './d2-svg';
import { treemapKeyTable } from './treemap-key';
import { railroadKeyTable } from './railroad-key';
import { isGeoJSONResults, type GeoJSONResult } from './geojson-policy';
import { sanitizeDiagram, type DiagramImage } from './svg';
import { applyTheme, isMode, isPalette } from './theme';
import { codeSlots, applyHighlights } from './code-presentation';
import { HIGHLIGHT_DEADLINE } from './highlight-policy';
import { isSTLResults, type STLResult } from './stl-policy';
import { presentSTLs, type STLPresentation } from './stl-presentation';
let port: MessagePort | undefined;
let worker: Worker | undefined;
let workerURL: string | undefined;
let finishJob: (() => void) | undefined;
let finishing: Stamp | undefined;
let highlightTimer: ReturnType<typeof setTimeout> | undefined;
let current: Stamp | undefined;
const output = document.getElementById('document');
if (!output) throw new Error('Missing document surface');
const surface = output;
const contents = document.getElementById('reader:contents');
if (!(contents instanceof HTMLDetailsElement)) throw new Error('Missing table of contents');
const outline = tableOfContents(contents, surface);
type Presentation = { fragment: DocumentFragment; refs: string[]; math: MathResult[]; mermaid: MermaidResult[]; d2: D2Result[]; geojson: GeoJSONResult[]; topojson: GeoJSONResult[]; stl: STLResult[]; images: { url: string; data: string }[]; base: string; profile: Profile; stamp: Stamp };
let pending: Presentation | undefined;
let meshes: STLPresentation | undefined;
let diagrams: { node: HTMLImageElement; light: DiagramImage; dark: DiagramImage; themeKey: string }[] = [];
function diagramTheme(): void {
  const dark = document.documentElement.dataset.theme === 'dark';
  for (const image of diagrams) {
    if (image.node.dataset[image.themeKey] === (dark ? 'dark' : 'light')) continue;
    const value = dark ? image.dark : image.light;
    image.node.src = value.src; image.node.alt = value.description;
    image.node.width = value.width; image.node.height = value.height;
    image.node.dataset[image.themeKey] = dark ? 'dark' : 'light';
  }
}

function present(value: Presentation): void {
  const oldBlocks = [...surface.querySelectorAll('h1,h2,h3,h4,h5,h6,p,pre,li,table')];
  const anchor = oldBlocks.find(node => node.getBoundingClientRect().bottom > 0);
  const key = anchor?.textContent;
  const offset = anchor?.getBoundingClientRect().top ?? 0;
  const ratio = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
  meshes?.dispose();
  surface.replaceChildren(value.fragment);
  for (const [index, result] of value.math.entries()) {
    const slot = surface.querySelector(`[data-math="${index}"]`);
    if (!slot) continue;
    if (result.kind === 'error') {
      const message = document.createElement('span'); message.className = 'math-error'; message.textContent = result.message;
      slot.prepend(message);
      continue;
    }
    const fragment = DOMPurify.sanitize(result.value, {
      ALLOWED_TAGS: ['math','mrow','mi','mn','mo','ms','mtext','mspace','msqrt','mroot','mfrac','msup','msub','msubsup','mover','munder','munderover','mmultiscripts','mprescripts','none','mtable','mtr','mtd','mstyle','merror','mphantom','mpadded','menclose'],
      ALLOWED_ATTR: ['xmlns','display','mathvariant','displaystyle','scriptlevel','accent','accentunder','stretchy','fence','separator','lspace','rspace','symmetric','maxsize','minsize','columnalign','rowalign','columnspacing','rowspacing','linethickness','notation','width','height','depth'],
      ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true
    });
    // A null fragment means the sanitizer could not parse the MathML; the slot keeps its fallback.
    if (!fragment) continue;
    // Bound authored dimensions before native layout; no CSS, URI, or foreign-content attributes survive.
    for (const node of fragment.querySelectorAll('*')) {
      for (const name of ['lspace','rspace','maxsize','minsize','columnspacing','rowspacing','linethickness','width','height','depth']) {
        const dimension = node.getAttribute(name);
        if (dimension && !dimension.split(/\s+/).every(part => /^-?\d+(?:\.\d+)?(?:em|ex|px|pt)?$/.test(part) && Math.abs(parseFloat(part)) <= 32)) node.removeAttribute(name);
      }
      const level = node.getAttribute('scriptlevel');
      if (level && (!/^[+-]?\d$/.test(level) || Math.abs(Number(level)) > 2)) node.removeAttribute('scriptlevel');
    }
    if (fragment.querySelector('math')) slot.replaceChildren(fragment);
  }
  diagrams = [];
  const engines = [
    { key: 'mermaid', name: 'Mermaid', caption: 'Mermaid diagram (experimental)', source: 'Diagram source', results: value.mermaid },
    { key: 'd2', name: 'D2', caption: 'D2 diagram', source: 'Diagram source', results: value.d2 },
    { key: 'geojson', name: 'GeoJSON', caption: 'GeoJSON coordinate overview', source: 'GeoJSON source', results: value.geojson },
    { key: 'topojson', name: 'TopoJSON', caption: 'TopoJSON coordinate overview', source: 'TopoJSON source', results: value.topojson }
  ];
  for (const engine of engines) for (const [index, result] of engine.results.entries()) {
    const slot = surface.querySelector(`figure[data-${engine.key}="${index}"]`);
    const source = slot?.querySelector('pre');
    if (!slot || !source) continue;
    const caption = document.createElement('figcaption');
    const fail = (message: string): void => {
      caption.textContent = message; slot.classList.add('engine-unavailable');
      slot.replaceChildren(caption, source);
    };
    if (result.kind === 'error') { fail(result.message); continue; }
    try {
      const sanitize = engine.key === 'd2' ? sanitizeD2 : sanitizeDiagram;
      const light = sanitize(result.light), dark = sanitize(result.dark);
      const image = document.createElement('img'); image.className = engine.key === 'topojson' ? 'geojson-image topojson-image' : `${engine.key}-image`;
      image.addEventListener('error', () => {
        if (!image.isConnected) return;
        diagrams = diagrams.filter(item => item.node !== image);
        fail(`${engine.name} image could not be displayed. Source retained.`);
      });
      const details = document.createElement('details');
      const summary = document.createElement('summary'); summary.textContent = engine.source;
      details.append(summary, source); caption.textContent = engine.caption;
      const mermaid = engine.key === 'mermaid' ? value.mermaid[index] : undefined;
      if (mermaid?.kind === 'svg' && mermaid.notice) caption.append(' ', mermaid.notice);
      slot.replaceChildren(image, caption, details);
      if (mermaid?.kind === 'svg' || engine.key === 'd2') {
        const viewport = document.createElement('div'); viewport.className = `${engine.key}-viewport`;
        viewport.setAttribute('role', 'region');
        viewport.setAttribute('aria-label', `${engine.name} diagram at readable size`);
        image.replaceWith(viewport); viewport.append(image);
      }
      if (mermaid?.kind === 'svg' && mermaid.key) slot.insertBefore(treemapKeyTable(mermaid.key), details);
      if (mermaid?.kind === 'svg' && mermaid.repetitionKey) slot.insertBefore(railroadKeyTable(mermaid.repetitionKey), details);
      const geo = engine.key === 'geojson' ? value.geojson[index] : engine.key === 'topojson' ? value.topojson[index] : undefined;
      if (geo?.kind === 'svg') {
        light.description = dark.description = geo.description;
        const description = document.createElement('p'); description.textContent = geo.description;
        const features = document.createElement('ol'); features.className = 'geojson-features';
        for (const label of geo.features) {
          const item = document.createElement('li'); item.dir = 'auto'; item.textContent = label; features.append(item);
        }
        slot.insertBefore(description, details); slot.insertBefore(features, details);
      }
      diagrams.push({ node: image, light, dark, themeKey: `${engine.key}Theme` });
    } catch { fail(`${engine.name} output failed the SVG safety checks. Source retained.`); }
  }
  diagramTheme();
  meshes = presentSTLs(surface, value.stl);
  const headingId = headingIds(value.profile);
  for (const node of surface.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    node.id = headingId(node.textContent ?? '');
  }
  outline.update();
  // The colon keeps generated destinations separate from heading slugs. Never admit authored IDs or tabindex.
  for (const node of surface.querySelectorAll<HTMLElement>('li[data-footnote],sup > a[data-footnote]')) {
    const key = node.dataset.footnote ?? '';
    const note = node.tagName === 'LI';
    if (!(note ? /^[1-9]\d{0,2}$/ : /^[1-9]\d{0,2}:[1-9]\d{0,2}$/).test(key)) continue;
    node.id = `fn:${key}`;
    if (note) node.tabIndex = -1;
  }
  for (const link of surface.querySelectorAll('a[data-link]')) {
    const ref = link.getAttribute('data-link') ?? '';
    try {
      const url = new URL(ref, value.base);
      if (url.username || url.password || !['file:', 'https:', 'http:'].includes(url.protocol)) throw new Error('Unsupported link');
      link.setAttribute('href', ref.startsWith('#') ? ref : '#');
      link.addEventListener('click', event => {
        event.preventDefault();
        if (ref.startsWith('#')) {
          try {
            const target = document.getElementById(decodeURIComponent(ref.slice(1)));
            if (target && surface.contains(target)) {
              target.scrollIntoView();
              if (target.hasAttribute('data-footnote')) target.focus({ preventScroll: true });
            }
          } catch { /* Malformed fragment remains inert. */ }
        }
        else port?.postMessage({ kind: 'navigate', stamp: value.stamp, reference: ref });
      });
    } catch { link.removeAttribute('data-link'); link.setAttribute('title', 'Unsupported link'); }
  }
  for (const [index, ref] of value.refs.entries()) {
    try {
      const url = resourceURL(ref, value.base);
      const image = value.images.find(image => image.url === url);
      if (image) surface.querySelectorAll(`img[data-resource="${index}"]`).forEach(node => {
        node.setAttribute('src', image.data); node.setAttribute('data-approved-url', url);
        node.parentElement?.querySelector('.resource-note')?.remove();
        node.parentElement?.classList.remove('blocked-image');
      });
    } catch { /* Unsupported references remain visible blocked placeholders. */ }
  }
  const survivor = key ? [...surface.querySelectorAll('h1,h2,h3,h4,h5,h6,p,pre,li,table')].find(node => node.textContent === key) : undefined;
  if (survivor) scrollBy(0, survivor.getBoundingClientRect().top - offset);
  else scrollTo(0, ratio * Math.max(0, document.documentElement.scrollHeight - innerHeight));
  pending = undefined;
  port?.postMessage({ kind: 'updateAvailable', stamp: value.stamp, available: false });
}
function stop(): void {
  clearTimeout(highlightTimer); highlightTimer = undefined;
  worker?.terminate(); worker = undefined; finishJob = undefined;
  if (workerURL) URL.revokeObjectURL(workerURL);
  workerURL = undefined;
}
window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const controller = location.protocol === 'data:' && location.hash ? top : parent;
  if (port || event.source !== controller || !isRecord(event.data) || event.data.kind !== 'connect' || event.ports.length !== 1) return;
  const key = location.hash.slice(1);
  const [hello, proof] = key.split('.');
  if (key && (!proof || event.data.hello !== hello)) return;
  port = event.ports[0];
  if (!port) return;
  let parentDOM = false;
  try { parentDOM = !!parent.document.body; } catch { /* Expected cross-origin denial. */ }
  port.postMessage({ kind: 'ready', parentDOM, opaque: self.origin === 'null', extensionAPI: typeof chrome !== 'undefined' && !!chrome.runtime, ...(proof && {preview:proof}) });
  port.onmessage = (message: MessageEvent<unknown>) => {
    const data = message.data;
    if (!isRecord(data)) return;
    if (data.kind === 'presentation') {
      if (isMode(data.mode) && isPalette(data.palette)) {
        applyTheme(document.documentElement, { mode: data.mode, palette: data.palette }); diagramTheme(); meshes?.theme();
      }
      return;
    }
    if (!isStamp(data.stamp)) return;
    if (data.kind === 'apply' && current && sameStamp(data.stamp, current)) {
      getSelection()?.removeAllRanges();
      if (pending) present(pending);
      return;
    }
    if (data.kind === 'finish') {
      // A slow permission check can deliver this before its render message.
      finishing = data.stamp;
      if (current && sameStamp(finishing, current)) finishJob?.();
      return;
    }
    if (data.kind === 'stop') {
      stop(); current = data.stamp;
      meshes?.dispose(); meshes = undefined;
      pending = undefined;
      if (data.clear !== false) { surface.textContent = 'Document stopped. Resource handles removed.'; diagrams = []; outline.clear(); }
      port?.postMessage({ kind: 'stopped', stamp: current });
      return;
    }
    if (data.kind !== 'render' || typeof data.text !== 'string' || data.text.length > 1024 * 1024 || typeof data.base !== 'string' || !Array.isArray(data.images) || !isProfile(data.profile)) return;
    stop(); pending = undefined; current = data.stamp;
    const stamp = current;
    const highlightUntil = performance.now() + 2000;
    const mustFinish = () => !!finishing && sameStamp(finishing, stamp);
    const base = data.base;
    const profile = data.profile;
    const images = data.images.filter((x: unknown): x is { url: string; data: string } => isRecord(x) && typeof x.url === 'string' && typeof x.data === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x.data));
    workerURL = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    worker = new Worker(workerURL);
    const jobWorker = worker;
    let finishHighlights: ((value?: unknown) => void) | undefined;
    worker.onmessage = (result: MessageEvent<unknown>) => {
      const value = result.data;
      if (worker !== jobWorker || !isRecord(value) || !isStamp(value.stamp) || !current || !sameStamp(value.stamp, current) || !sameStamp(stamp, current)) return;
      if (finishHighlights) {
        if (value.kind === 'highlights') finishHighlights(value.highlights);
        return;
      }
      if (value.kind === 'started') { port?.postMessage(value); return; }
      if (value.kind === 'error') { stop(); port?.postMessage({ kind: 'error', stamp }); return; }
      if (value.kind !== 'result' || typeof value.html !== 'string' || value.html.length > 8 * 1024 * 1024 || !Array.isArray(value.refs) || value.refs.length > 128 || !value.refs.every((r: unknown) => typeof r === 'string' && r.length <= 4096)) return;
      if (!Array.isArray(value.math) || value.math.length > 128 || !value.math.every((m: unknown): m is MathResult => isRecord(m) && ((m.kind === 'mathml' && typeof m.value === 'string' && m.value.length <= 65536) || (m.kind === 'error' && typeof m.message === 'string' && m.message.length <= 256)))) return;
      if (value.math.reduce((size: number, m: MathResult) => size + (m.kind === 'mathml' ? m.value.length : 0), 0) > 524288) return;
      if (!isMermaidResults(value.mermaid) || !isD2Results(value.d2)) return;
      if (!isGeoJSONResults(value.geojson)) return;
      if (!isGeoJSONResults(value.topojson) || !isGeoJSONResults([...value.geojson, ...value.topojson])) return;
      if (!isSTLResults(value.stl)) { stop(); port?.postMessage({ kind: 'error', stamp }); return; }
      const fragment = DOMPurify.sanitize(value.html, {
        ALLOWED_TAGS: ['p','h1','h2','h3','h4','h5','h6','pre','code','em','strong','del','ul','ol','li','dl','dt','dd','blockquote','hr','br','table','thead','tbody','tr','th','td','span','img','a','div','figure','figcaption','sup','section'],
        ALLOWED_ATTR: ['alt','data-resource','data-link','data-math','data-mermaid','data-d2','data-geojson','data-topojson','data-stl','class','role','aria-checked','aria-disabled'], ALLOW_DATA_ATTR: false,
        ADD_ATTR: (name, tag) => (name === 'start' && tag === 'ol') || (name === 'data-footnote' && (tag === 'li' || tag === 'a')),
        RETURN_DOM_FRAGMENT: true
      });
      // A null fragment means the sanitizer could not parse the document. Show nothing and report the failure.
      if (!fragment) { stop(); port?.postMessage({ kind: 'error', stamp }); return; }
      const presentation = { fragment, refs: value.refs, math: value.math, mermaid: value.mermaid, d2: value.d2, geojson: value.geojson, topojson: value.topojson, stl: value.stl, images, base, profile, stamp };
      const slots = codeSlots(fragment);
      finishHighlights = highlights => {
        if (worker !== jobWorker || !current || !sameStamp(stamp, current)) return;
        applyHighlights(slots, highlights);
        if (getSelection()?.toString()) {
          pending = presentation;
          port?.postMessage({ kind: 'updateAvailable', stamp, available: true });
        } else present(presentation);
        port?.postMessage({ kind: 'rendered', stamp, refs: presentation.refs });
        stop();
      };
      const remaining = Math.min(HIGHLIGHT_DEADLINE, highlightUntil - performance.now());
      if (!slots.length || remaining <= 0 || mustFinish()) { finishHighlights(); return; }
      // Keep the complete plain fragment while regex grammars run. A deadline kills
      // the actual worker, not just the wait, and publishes that fallback atomically.
      highlightTimer = setTimeout(() => finishHighlights?.(), remaining);
      jobWorker.postMessage({ kind: 'highlight', stamp, sources: slots.map(slot => slot.source) });
    };
    worker.onerror = () => {
      if (worker !== jobWorker || !current || !sameStamp(stamp, current)) return;
      if (finishHighlights) finishHighlights();
      else { stop(); port?.postMessage({ kind: 'error', stamp, message: 'Worker failed' }); }
    };
    finishJob = () => {
      if (finishHighlights) finishHighlights();
      else jobWorker.postMessage({ kind: 'finish', stamp });
    };
    if (mustFinish()) finishJob();
    worker.postMessage({ text: data.text, profile, stamp, stall: data.stall === true });
  };
});
