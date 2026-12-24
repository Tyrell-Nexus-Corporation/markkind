// Reduce D2's nested SVG to static geometry before the shared image allowlist.
import { MAX_SVG } from './diagram-policy';
import { sanitizeDiagram, type DiagramImage } from './svg';

const SVG = 'http://www.w3.org/2000/svg';
const styles = new Set(['stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'text-anchor', 'font-size']);

// The pinned Dagre renderer emits absolute M/L/C routes and unscaled polygon
// markers. Flatten each arrow at the tangent instead of allowing SVG references.
function arrow(path: Element, marker: Element, start: boolean): void {
  const polygon = marker.firstElementChild;
  const route = path.getAttribute('d') ?? '';
  if (marker.children.length !== 1 || polygon?.localName !== 'polygon' || polygon.children.length ||
      (polygon.getAttribute('points')?.length ?? 0) > 256 || (polygon.getAttribute('fill')?.length ?? 0) > 64 ||
      marker.getAttribute('markerUnits') !== 'userSpaceOnUse' || marker.getAttribute('orient') !== 'auto' ||
      !/^M [-0-9. ]+[LC][-0-9. LC]+$/.test(route) || route.length > 16384) throw new Error('Unsupported D2 arrow');
  const points = route.split(/ +/).filter(token => !['M','L','C'].includes(token)).map(Number);
  if (points.length < 4 || points.length % 2 || points.some(n => !Number.isFinite(n) || Math.abs(n) > 16384)) throw new Error('Invalid D2 route');
  const [x, y, nextX, nextY] = start ? points : points.slice(-2).concat(points.slice(-4, -2));
  if (x === undefined || y === undefined || nextX === undefined || nextY === undefined || (x === nextX && y === nextY)) throw new Error('Missing D2 tangent');
  const angle = Math.atan2(nextY - y, nextX - x) * 180 / Math.PI + (start ? 0 : 180);
  const refX = Number(marker.getAttribute('refX')), refY = Number(marker.getAttribute('refY'));
  if (![refX, refY].every(n => Number.isFinite(n) && n > 0 && n <= 128)) throw new Error('Invalid D2 arrow offset');
  const head = path.ownerDocument.createElementNS(SVG, 'polygon');
  head.setAttribute('points', polygon.getAttribute('points') ?? '');
  head.setAttribute('fill', polygon.getAttribute('fill') ?? '');
  head.setAttribute('transform', `translate(${x} ${y}) rotate(${angle}) translate(${-refX} ${-refY})`);
  path.after(head);
}

export function sanitizeD2(value: string): DiagramImage {
  if (value.length > MAX_SVG || /<!|<\?/.test(value)) throw new Error('Invalid D2 document');
  const outer = new DOMParser().parseFromString(value, 'image/svg+xml').documentElement;
  const root = outer.querySelector(':scope > svg');
  if (outer.localName !== 'svg' || outer.namespaceURI !== SVG || !root || root.namespaceURI !== SVG ||
      outer.children.length !== 1 || outer.querySelectorAll('*').length > 2048) throw new Error('Invalid D2 viewport');
  // D2 already emits literal palette colors and opaque edge-label backgrounds.
  // Never carry over its embedded fonts, stylesheet, or masking definitions.
  for (const node of root.querySelectorAll(':scope > style, :scope > mask')) node.remove();
  const markers = new Map<string, Element>();
  for (const marker of root.querySelectorAll('marker')) {
    if (!/^mk-[\w-]{1,96}$/.test(marker.id) || markers.has(marker.id)) throw new Error('Invalid D2 marker');
    markers.set(marker.id, marker); marker.remove();
  }
  for (const node of root.querySelectorAll('*')) {
    if (node.localName === 'path') {
      node.removeAttribute('mask');
      for (const name of ['marker-start','marker-end']) {
        if (!node.hasAttribute(name)) continue;
        const id = /^url\(#(mk-[\w-]+)\)$/.exec(node.getAttribute(name) ?? '')?.[1];
        const marker = id && markers.get(id);
        if (!marker) throw new Error('Unknown D2 marker');
        arrow(node, marker, name === 'marker-start');
        node.removeAttribute(name);
      }
    }
    if (node.classList.contains('text-bold')) node.setAttribute('font-weight', 'bold');
    if (node.classList.contains('text-italic')) node.setAttribute('font-style', 'italic');
    for (const declaration of (node.getAttribute('style') ?? '').split(';')) {
      if (!declaration) continue;
      const [key, val, extra] = declaration.split(':');
      if (!key || !styles.has(key) || !val || extra !== undefined) throw new Error('Unsupported D2 style');
      node.setAttribute(key, val);
    }
    node.removeAttribute('style');
  }
  const image = sanitizeDiagram(new XMLSerializer().serializeToString(root));
  image.description = 'D2 diagram. Open Diagram source for its text.';
  return image;
}
