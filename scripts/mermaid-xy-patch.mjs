// Owner-approved local fix for diagram-xychart 13.0.0-alpha.2. See docs/mermaid-xy-patch.md.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export const xyLayoutSHA256 = '9096060654ddd347ba199084658bddc4fbd41f90a032a254bc16f308231eee8c';
export function patchXYLayout(source) {
  if (createHash('sha256').update(source).digest('hex') !== xyLayoutSHA256) throw new Error('Unreviewed XY layout source: requalify the local patch');
  return source
    .replace('        const value = finiteValue(d.y);', '        const value = finiteValue(d.y);\n        const zero = clamp(yAxis.scale(0), ...yAxis.paddedRange());')
    .replace('bars.push({ datum, value, x: box.x, y, width: end - box.x, height });', 'bars.push({ datum, value, x: Math.min(zero, end), y, width: Math.abs(end - zero), height });')
    .replace('bars.push({ datum, value, x, y: end, width, height: bottom - end });', 'bars.push({ datum, value, x, y: Math.min(zero, end), width, height: Math.abs(end - zero) });');
}
// Apply in memory during bundling: never mutate npm's installed files or their integrity records.
export const xyPatch = {
  name: 'pinned-xy-zero-baseline',
  setup(plugin) {
    plugin.onLoad({filter: /\/node_modules\/@mermaid-js\/diagram-xychart\/dist\/layout\/layout\.js$/}, async ({path}) => ({contents: patchXYLayout(await readFile(path,'utf8')), loader: 'js'}));
  }
};
