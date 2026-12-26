// Fixed, bundled plugins render only inside the terminable worker. No DOM adapters or loaders are called.
import { createMermaid } from 'mermaid/slim';
import { flowchart } from '@mermaid-js/diagram-flowchart';
import { sequence } from '@mermaid-js/diagram-sequence';
import { classDiagram } from '@mermaid-js/diagram-class';
import { state } from '@mermaid-js/diagram-state';
import { er } from '@mermaid-js/diagram-er';
import { pie } from '@mermaid-js/diagram-pie';
import { gantt } from '@mermaid-js/diagram-gantt';
import { diagramSource } from './diagram-source';
import { xyBaseline } from './xy-bars';
import { xychart } from '@mermaid-js/diagram-xychart';
import { quadrant } from '@mermaid-js/diagram-quadrant';
import { radar } from '@mermaid-js/diagram-radar';
import { sankey } from '@mermaid-js/diagram-sankey';
import { treemap } from '@mermaid-js/diagram-treemap';
import { parseTreemap } from '@mermaid-js/diagram-treemap/language';
type TreemapNode = ReturnType<typeof parseTreemap>['model']['roots'][number];
import { venn } from '@mermaid-js/diagram-venn';
import { mindmap } from '@mermaid-js/diagram-mindmap';
import { timeline } from '@mermaid-js/diagram-timeline';
import { gitGraph } from '@mermaid-js/diagram-gitgraph';
import { journey } from '@mermaid-js/diagram-journey';
import { kanban } from '@mermaid-js/diagram-kanban';
import { treeView } from '@mermaid-js/diagram-treeview';
import { architecture } from '@mermaid-js/diagram-architecture';
import { agentflow } from '@mermaid-js/diagram-agentflow';
import { c4 } from '@mermaid-js/diagram-c4';
import { requirement } from '@mermaid-js/diagram-requirement';
import { block } from '@mermaid-js/diagram-block';
import { usecase } from '@mermaid-js/diagram-usecase';
import { packet } from '@mermaid-js/diagram-packet';
import { eventmodeling } from '@mermaid-js/diagram-eventmodeling';
import { ishikawa } from '@mermaid-js/diagram-ishikawa';
import { railroad } from '@mermaid-js/diagram-railroad';
import { wardley } from '@mermaid-js/diagram-wardley';
import { cynefin } from '@mermaid-js/diagram-cynefin';
import { info } from '@mermaid-js/diagram-info';
import elkLayouts from '@mermaid-js/layout-elk';
import { railroadRepetitionKey } from './railroad-counts';
import { MAX_MERMAID_SOURCE, MAX_MERMAID_NOTICE, MAX_SVG, MAX_SVG_JOB, MAX_SVG_EDGE, MAX_SVG_PIXELS, isTreemapKey, type TreemapKeyRow, type MermaidResult } from './diagram-policy';

// These constructs are explicitly nonvisual in the pinned grammar. Report, never hide, them.
const stateNotices = new Map([
  ['SCALE_IGNORED', 'The legacy scale statement has no effect.'],
  ['STATE_NOT_DRAWN', 'Declared-only states are not drawn.'],
  ['FLOATING_NOTE', 'Floating notes are not drawn.']
]);

// XY point labels inherit their series color. Keep every fixed slot readable.
const xyPlotColors = {
  default: '#57575e,#4f5864,#6b5243,#58585a,#4a5d3b,#6b5339,#545863,#705055,#455b72,#595752',
  dark: '#93c8ec,#5ed892,#f5b2ab,#f1c40f,#bdc3c7,#ffffff,#bcc3ca,#d4b8e0,#68d3be,#f1b581'
};

// The proportional chart may omit small-tile text. Keep every model row readable
// without changing values, layout, fonts or resource policy in the engine.
function treemapKey(roots: readonly TreemapNode[]): TreemapKeyRow[] {
  const rows: TreemapKeyRow[] = [];
  const visit = (node: TreemapNode, depth: number): number => {
    if (rows.length >= 256 || depth > 16) throw new Error('Treemap key limit exceeded');
    const row: TreemapKeyRow = { kind: node.type === 'Section' ? 'section' : 'leaf', depth, label: node.name, value: 0 };
    rows.push(row);
    if (node.type === 'Leaf') {
      if (typeof node.value !== 'number') throw new Error('Missing treemap value');
      row.value = node.value;
    } else for (const child of node.children) row.value += visit(child, depth + 1);
    if (!Number.isFinite(row.value) || row.value < 0) throw new Error('Invalid treemap total');
    return row.value;
  };
  for (const root of roots) visit(root, 0);
  if (!isTreemapKey(rows)) throw new Error('Invalid treemap key');
  return rows;
}

export async function renderMermaid(sources: string[]): Promise<MermaidResult[]> {
  const results: MermaidResult[] = [];
  let size = 0;
  for (const source of sources) {
    if (/^\s*---[^\S\r\n]*(?:\r\n?|\n|$)/.test(source) || /%%\s*\{/.test(source)) {
      results.push({ kind: 'error', message: 'Mermaid configuration directives and front matter are disabled. Source retained.' });
      continue;
    }
    try {
      if (source.length > MAX_MERMAID_SOURCE) throw new Error('Mermaid source limit exceeded');
      const engine = createMermaid();
      await engine.registerPlugins([flowchart, sequence, classDiagram, state, er, pie, gantt, xychart, quadrant, radar, sankey, treemap, venn, mindmap, timeline, gitGraph, journey, kanban, treeView, architecture, agentflow, c4, requirement, block, usecase, packet, eventmodeling, ishikawa, railroad, wardley, cynefin, info]);
      engine.registerLayoutLoaders(elkLayouts);
      const type = engine.detectType(source);
      // Normalize only the rendering input. The disclosure retains the authored text.
      const renderSource = diagramSource(type, source);
      if (renderSource.length > MAX_MERMAID_SOURCE) throw new Error('Mermaid source limit exceeded');
      const alignBars = type === 'xychart' ? xyBaseline(renderSource) : undefined;
      let key: TreemapKeyRow[] | undefined;
      if (type === 'treemap') {
        const parsed = parseTreemap(source);
        if (parsed.diagnostics.some(diagnostic => diagnostic.severity === 'error')) throw new Error('Invalid treemap');
        const legacyOffsets = new Set(parsed.diagnostics.filter(diagnostic => diagnostic.code === 'TREEMAP_INVALID_VALUE')
          .flatMap(diagnostic => [diagnostic.range.start, ...(diagnostic.related ?? []).map(info => info.range.start)]));
        let count = 0, total = 0;
        // The public AST keeps original number tokens and their ranges; its rows are flat.
        for (const node of parsed.ast.children) {
          if (node.type !== 'Leaf' && node.type !== 'Section') continue;
          if (++count > 256 || node.depth > 16) throw new Error('Treemap limits exceeded');
          if (node.type === 'Leaf') {
            if (node.value < 0 || !Number.isFinite(total += node.value)) throw new Error('Invalid treemap value');
            // Preserve explicit zero, but reject malformed or underflowed values that silently become zero.
            if (node.value === 0 && (legacyOffsets.has(node.valueRange.start) || /[1-9]/.test(node.valueText))) throw new Error('Lossy treemap value');
          }
        }
        key = treemapKey(parsed.model.roots);
      }
      const repetitionKey = type === 'railroadAbnf' ? railroadRepetitionKey(source) : undefined;
      const notices = new Set<string>();
      const draw = async (theme: 'default' | 'dark'): Promise<string> => {
        engine.initialize({
          // Stable v13 renamed the original palettes. Its new default leaves a gap at arrow tips.
          securityLevel: 'strict', theme: type === 'gantt' ? theme : theme === 'default' ? 'classic' : 'classic-dark',
          linkSchemes: [], output: { cssVariables: false },
          // The upstream dark treemap and Radar fills nearly match the diagram paper.
          themeVariables: { fontFamily: 'system-ui, sans-serif', dropShadow: 'none',
            ...(type === 'xychart' ? { xyChartPlotColorPalette: xyPlotColors[theme] } : {}),
            ...(theme === 'dark' && (type === 'treemap' || type === 'radar')
            ? Object.fromEntries(['#568bb5','#72a080','#b08a60','#9e83b5','#b5727f','#62a3a3','#8e99be','#a7a365','#8fba9c','#bf946f','#ba92bb','#78aaca'].map((color, index) => [`cScale${index}`, color])) : {}) },
          limits: { maxSourceLength: MAX_MERMAID_SOURCE, maxEdges: 256, maxNodes: 256, maxDepth: 16, maxOutputLength: MAX_SVG, maxLayoutWork: 100000 }
        });
        const result = await engine.render('diagram', renderSource);
        // Reject resource-bearing output before transport, even when the plugin emits no warning.
        if (/<image\b|\s(?:xlink:)?href\s*=/i.test(result.svg)) throw new Error('External diagram resource');
        for (const warning of result.warnings) {
          // With HTML extensions disabled, this warning means literal, escaped label text.
          if (warning.code === 'HTML_NOT_RENDERED' && (type === 'flowchart-v2' || type === 'flowchart-elk')) continue;
          const stateNotice = type === 'stateDiagram' ? stateNotices.get(warning.code) : undefined;
          if (stateNotice !== undefined) {
            notices.add(stateNotice);
          } else if (type === 'treemap' && warning.code === 'TREEMAP_INVALID_VALUE') {
            notices.add('Nonstandard numbers use Mermaid\'s legacy conversion; for example, 1_000 becomes 1.');
          } else throw new Error('Unsupported diagram warning');
        }
        if (result.width <= 0 || result.height <= 0 || !Number.isFinite(result.width + result.height) || result.width > MAX_SVG_EDGE || result.height > MAX_SVG_EDGE || result.width * result.height > MAX_SVG_PIXELS) throw new Error('Unsupported or oversized diagram');
        const svg = alignBars ? alignBars(result.svg) : result.svg;
        if (svg.length > MAX_SVG) throw new Error('Diagram output limit exceeded');
        return svg;
      };
      const light = await draw('default');
      const dark = await draw('dark');
      const notice = [...notices].join(' ');
      if (notice.length > MAX_MERMAID_NOTICE) throw new Error('Mermaid notice limit exceeded');
      const retained = light.length + dark.length + notice.length + (key ? JSON.stringify(key).length : 0) + (repetitionKey ? JSON.stringify(repetitionKey).length : 0);
      if (retained + size > MAX_SVG_JOB) {
        results.push({ kind: 'error', message: 'Mermaid document output limit exceeded. Source retained.' });
        continue;
      }
      size += retained;
      const decoration = key ? { key } : repetitionKey ? { repetitionKey } : {};
      results.push({ kind: 'svg', light, dark, ...(notice ? { notice } : {}), ...decoration });
    } catch {
      results.push({ kind: 'error', message: 'Mermaid syntax, values, resources or size are unsupported by this experimental renderer. Source retained.' });
    }
  }
  return results;
}
