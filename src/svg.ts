// Engine SVG becomes a bounded, inert image. No SVG nodes enter the document surface.
import DOMPurify from 'dompurify';
import { MAX_SVG, MAX_SVG_EDGE, MAX_SVG_PIXELS } from './diagram-policy';
const SVG = 'http://www.w3.org/2000/svg';
const tags = ['svg','g','path','line','rect','ellipse','circle','polygon','polyline','text','tspan','title','desc','defs','linearGradient','stop'];
const geometry = ['x','y','x1','y1','x2','y2','cx','cy','dx','dy','width','height','rx','ry','r'];
const attributes = ['xmlns','viewBox',...geometry,'d','points','transform','color','fill','stroke','stroke-width','stroke-dasharray','stroke-linecap','stroke-linejoin','stroke-miterlimit','fill-rule','clip-rule','opacity','fill-opacity','stroke-opacity','font-family','font-size','font-weight','font-style','text-anchor','dominant-baseline','xml:space','id','gradientUnits','offset','stop-color','stop-opacity','style'];
const number = /[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?/g;
export type DiagramImage = { src: string; width: number; height: number; description: string };
function numbers(value: string, limit: number): number[] {
  if (value.replace(number, '').replace(/[ \t\r\n,]/g, '')) throw new Error('Invalid SVG number');
  const parts = (value.match(number) ?? []).map(Number);
  if (!parts.length || parts.some(part => !Number.isFinite(part) || Math.abs(part) > limit)) throw new Error('SVG geometry limit exceeded');
  return parts;
}
function scalar(value: string, min: number, max: number): void {
  const parts = numbers(value, max);
  if (parts.length !== 1 || (parts[0] ?? -Infinity) < min) throw new Error('Invalid SVG dimension');
}
function presentationLength(value: string, min: number, max: number): string {
  // Bundled style conversion emits absolute px lengths. Other CSS units and expressions stay forbidden.
  const match = /^([-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?)(?:px)?$/i.exec(value);
  if (!match) throw new Error('Invalid SVG length');
  const plain = match[1] ?? '';
  scalar(plain, min, max);
  return plain;
}
export function sanitizeDiagram(value: string): DiagramImage {
  if (value.length > MAX_SVG || /<!|<\?/.test(value)) throw new Error('Invalid SVG document');
  const parsed = new DOMParser().parseFromString(value, 'image/svg+xml');
  const root = parsed.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== SVG || parsed.querySelector('parsererror')) throw new Error('Invalid SVG root');
  const nodes = [root, ...root.querySelectorAll('*')];
  if (nodes.length > 2048) throw new Error('SVG element limit exceeded');
  // Self-contained bounded Sankey paints. No href, inheritance or external URLs.
  const gradients = new Map<string, string>();
  for (const gradient of root.querySelectorAll('linearGradient')) {
    const id = gradient.getAttribute('id') ?? '';
    if (!/^[a-zA-Z][\w-]{0,127}$/.test(id) || gradients.has(id) || gradients.size >= 256 || gradient.parentElement?.localName !== 'defs' || gradient.children.length < 2 || gradient.children.length > 8 || [...gradient.children].some(child => child.localName !== 'stop')) throw new Error('Invalid SVG gradient');
    gradients.set(id, `paint-${gradients.size}`);
  }
  const box = numbers(root.getAttribute('viewBox') ?? '', MAX_SVG_EDGE);
  const width = Math.ceil(box[2] ?? 0), height = Math.ceil(box[3] ?? 0);
  if (box.length !== 4 || width <= 0 || height <= 0 || width * height > MAX_SVG_PIXELS) throw new Error('SVG image limit exceeded');
  const description = [root.querySelector('title')?.textContent, root.querySelector('desc')?.textContent].filter(Boolean).join('. ').slice(0, 512) || 'Mermaid diagram. Open Diagram source for its text.';
  const contractions = new Map<Element, number>();
  for (const node of nodes) {
    let contraction = node.parentElement ? contractions.get(node.parentElement) ?? 1 : 1;
    if (node.namespaceURI !== SVG || !tags.includes(node.localName) || (node !== root && node.localName === 'svg')) throw new Error('Unsupported SVG element');
    if (node.localName === 'defs' && (node.parentElement !== root || [...node.children].some(child => child.localName !== 'linearGradient'))) throw new Error('Invalid SVG definitions');
    if (node.localName === 'stop' && (node.parentElement?.localName !== 'linearGradient' || node.children.length)) throw new Error('Invalid SVG stop');
    const originalStroke = /^url\(#([a-zA-Z][\w-]{0,127})\)$/.exec(node.getAttribute('stroke') ?? '');
    const gradientStroke = node.localName === 'path' && gradients.has(originalStroke?.[1] ?? '');
    let depth = 0;
    for (let parent = node.parentElement; parent; parent = parent.parentElement) if (++depth > 32) throw new Error('SVG nesting limit exceeded');
    for (const attribute of [...node.attributes]) {
      const name = attribute.name, text = attribute.value;
      if (name === 'filter' && text === 'none') { node.removeAttribute(name); continue; }
      if (name === 'id') {
        if (node.localName === 'linearGradient') node.setAttribute(name, gradients.get(text) ?? '');
        else node.removeAttribute(name);
        continue;
      }
      if (['class','role','aria-label','aria-labelledby','aria-describedby','aria-roledescription','aria-hidden','data-id','data-ast','data-color-id','data-mermaid-version','data-venn-sets'].includes(name)) { node.removeAttribute(name); continue; }
      if (name === 'style') {
        if (node.localName === 'g' && text === 'mix-blend-mode:multiply') continue;
        if (node !== root || !/^max-width:\s*\d+(?:\.\d+)?px;?$/.test(text)) throw new Error('Unsupported SVG CSS');
        node.removeAttribute(name); continue;
      }
      if (!attributes.includes(name)) throw new Error('Unsupported SVG attribute');
      if (name === 'xmlns') { if (text !== SVG) throw new Error('Invalid SVG namespace'); }
      else if (name === 'viewBox') { if (node !== root) throw new Error('Nested SVG viewport'); }
      else if (name === 'width' && node === root && text === '100%') node.removeAttribute(name);
      else if (geometry.includes(name)) scalar(text, ['width','height','rx','ry','r'].includes(name) ? 0 : -16384, 16384);
      else if (name === 'd' || name === 'points') {
        if (text.length > 16384) throw new Error('SVG path limit exceeded');
        const parts = numbers(name === 'd' ? text.replace(/[MmLlHhVvCcSsQqTtAaZz]/g, ' ') : text, 16384);
        if (parts.length > 2048) throw new Error('SVG path limit exceeded');
      } else if (name === 'transform') {
        const transforms = [...text.matchAll(/(translate|rotate|scale)\(([^()]*)\)/g)];
        if (!transforms.length || transforms.length > 4 || text.replace(/(translate|rotate|scale)\([^()]*\)/g, '').replace(/[ \t\r\n]/g, '')) throw new Error('Unsupported SVG transform');
        for (const transform of transforms) {
          const parts = numbers(transform[2] ?? '', 16384);
          if (transform[1] === 'scale') {
            // Bound the whole chain: native float underflow can discard the transform in Firefox.
            const separators = (transform[2] ?? '').replace(number, '#').replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '');
            if (parts.length > 2 || parts.some(part => part <= 0 || part > 1) || !/^#(?:(?: | ?, ?)#)?$/.test(separators)) throw new Error('Invalid SVG scale');
            contraction *= Math.min(...parts);
            if (contraction < 1e-6) throw new Error('SVG scale limit exceeded');
          } else if (transform[1] === 'translate' ? parts.length > 2 : parts.length !== 1 && parts.length !== 3) throw new Error('Invalid SVG transform');
        }
      } else if (name === 'fill' || name === 'stroke' || name === 'stop-color' || name === 'color') {
        const reference = /^url\(#([a-zA-Z][\w-]{0,127})\)$/.exec(text);
        if (reference && (name === 'fill' || name === 'stroke') && gradients.has(reference[1] ?? '')) {
          node.setAttribute(name, `url(#${gradients.get(reference[1] ?? '')})`); continue;
        }
        const functional = /^(rgb|rgba)\(([^()]*)\)$/.exec(text);
        if (functional) {
          const channels = (functional[2] ?? '').split(',');
          if (channels.length !== (functional[1] === 'rgb' ? 3 : 4)) throw new Error('Invalid SVG color');
          channels.forEach((channel, index) => scalar(channel, 0, index === 3 ? 1 : 255));
        } else if (!/^(?:#[\da-f]{3,8}|[a-z]{1,24})$/i.test(text)) throw new Error('Unsupported SVG paint');
        if (!(text === 'none' && name !== 'color') && !CSS.supports('color', text)) throw new Error('Unsupported SVG paint');
      } else if (name === 'gradientUnits') {
        if (node.localName !== 'linearGradient' || text !== 'userSpaceOnUse') throw new Error('Invalid SVG gradient units');
      } else if (name === 'offset') {
        if (node.localName !== 'stop') throw new Error('Invalid SVG gradient offset');
        scalar(text, 0, 1);
      } else if (name === 'font-family') node.setAttribute(name, 'system-ui, sans-serif');
      // Architecture's bundled text icons use 67.75px in the ordinary service-card layout.
      else if (name === 'font-size') node.setAttribute(name, presentationLength(text, 1, 128));
      else if (name === 'stroke-width') node.setAttribute(name, presentationLength(text, 0, gradientStroke ? MAX_SVG_EDGE : 16));
      else if (name === 'stroke-miterlimit') scalar(text, 1, 16);
      else if (name.endsWith('opacity')) scalar(text, 0, 1);
      else if (name === 'stroke-dasharray') { if (text !== 'none' && (numbers(text, 128).length > 16 || numbers(text, 128).some(n => n < 0))) throw new Error('Invalid SVG dash pattern'); }
      else if (name === 'font-weight' && !/^(?:normal|bold|[1-9]00)$/.test(text)) throw new Error('Invalid SVG font weight');
      else if (name === 'font-style' && !['normal','italic','oblique'].includes(text)) throw new Error('Invalid SVG font style');
      else if (name === 'text-anchor' && !['start','middle','end'].includes(text)) throw new Error('Invalid SVG text anchor');
      else if (name === 'dominant-baseline' && !['auto','middle','central','hanging','text-before-edge','text-after-edge','alphabetic'].includes(text)) throw new Error('Invalid SVG baseline');
      else if (name === 'stroke-linecap' && !['butt','round','square'].includes(text)) throw new Error('Invalid SVG line cap');
      else if (name === 'stroke-linejoin' && !['miter','round','bevel'].includes(text)) throw new Error('Invalid SVG line join');
      else if ((name === 'fill-rule' || name === 'clip-rule') && !['nonzero','evenodd'].includes(text)) throw new Error('Invalid SVG fill rule');
      else if (name === 'xml:space' && text !== 'preserve') throw new Error('Invalid SVG whitespace');
    }
    contractions.set(node, contraction);
  }
  root.setAttribute('width', String(width)); root.setAttribute('height', String(height));
  root.setAttribute('font-family', 'system-ui, sans-serif');
  // DOMPurify normalizes config arrays in place; preserve XML's case-sensitive viewBox rule.
  const fragment = DOMPurify.sanitize(root, { ALLOWED_TAGS: [...tags], ALLOWED_ATTR: [...attributes], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true });
  const safe = fragment?.querySelector('svg');
  if (!safe || safe.namespaceURI !== SVG) throw new Error('SVG sanitization failed');
  return { src: 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(safe)), width, height, description };
}
