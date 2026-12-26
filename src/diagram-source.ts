// Rendering-only translations of equivalent syntax using the released parser's source ranges.
import { parseBlock } from '@mermaid-js/diagram-block/language';
import { parseKanban } from '@mermaid-js/diagram-kanban/language';
import { parseXyChart } from '@mermaid-js/diagram-xychart/language';
import { ganttSource } from './gantt-includes';
import { MAX_MERMAID_SOURCE } from './diagram-policy';

// A span on an edge's left operand is lost in the model, but not in the AST.
// Declare that operand first, then refer to it by ID in the same scope.
function blockSource(source: string): string {
  if (!/:\d+/.test(source)) return source;
  const { ast, diagnostics } = parseBlock(source);
  if (diagnostics.length) return source;
  let result = source;
  for (let i = ast.children.length - 2; i >= 0; i--) {
    const node = ast.children[i], edge = ast.children[i + 1];
    if (!node || !edge || edge.type !== 'Edge' || (node.type !== 'Block' && node.type !== 'Composite') ||
        !node.span || node.span <= 1 || node.name !== edge.start || !/^[A-Za-z_]\w*$/.test(edge.start)) continue;
    const { start, end } = node.range;
    if (node.type === 'Composite') {
      const peer = ast.children[i + 2];
      if (!peer || peer.type !== 'Block' || peer.name !== edge.end || peer.range.end > end) continue;
      const link = source.slice(edge.range.start, peer.range.end);
      if (/[\r\n]/.test(link)) continue;
      result = result.slice(0, edge.range.start).trimEnd() + result.slice(peer.range.end, end) +
        `\n${edge.start} ${link}` + result.slice(end);
    } else if (start < end && /^[ \t]*$/.test(source.slice(end, edge.range.start))) {
      result = result.slice(0, end) + `\n${edge.start}` + result.slice(end);
    }
    if (result.length > MAX_MERMAID_SOURCE) throw new Error('Block expansion limit');
  }
  return result;
}

function kanbanSource(source: string): string {
  if (!source.includes('(-')) return source;
  const { ast, diagnostics } = parseKanban(source);
  if (diagnostics.length) return source;
  let result = source;
  for (const item of [...ast.children].reverse()) {
    if (item.type !== 'Item' || !item.text.endsWith('-')) continue;
    const { start, end } = item.range;
    const raw = source.slice(start, end);
    const match = /^([\w-]+)\(-([^()"\r\n]+)-\)(?=\s*(?:@\{|$))/.exec(raw);
    if (!match || match[1] !== item.nodeId || match[2] + '-' !== item.text) continue;
    result = result.slice(0, start) + `${item.nodeId}("${match[2]}")` + result.slice(start + match[0].length);
  }
  return result;
}

function xySource(source: string): string {
  const { ast, model, diagnostics } = parseXyChart(source);
  if (diagnostics.length || model.yAxis.explicit || !model.plots.some(p => p.kind === 'bar')) return source;
  const low = Math.min(0, model.yAxis.min), high = Math.max(0, model.yAxis.max);
  if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('Invalid XY range');
  const range = `${low} --> ${low === high ? 1 : high}`;
  const axis = [...ast.children].reverse().find(n => n.type === 'Axis' && n.axis === 'y');
  if (!axis) return `${source}\ny-axis ${range}`;
  return source.slice(0, axis.range.end) + ' ' + range + source.slice(axis.range.end);
}

export function diagramSource(type: string, source: string): string {
  switch (type) {
    case 'gantt': return ganttSource(source);
    case 'kanban': return kanbanSource(source);
    case 'block': return blockSource(source);
    case 'xychart': return xySource(source);
    default: return source;
  }
}
