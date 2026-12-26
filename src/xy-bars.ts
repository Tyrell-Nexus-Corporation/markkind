// Align one-sided bars with the nearest labelled value tick, not the plot margin.
// This runs only on bounded worker output, before the normal SVG safety checks.
import { parseXyChart } from '@mermaid-js/diagram-xychart/language';

export function xyBaseline(source: string): (svg: string) => string {
  const { model } = parseXyChart(source);
  const { min, max } = model.yAxis;
  // The stock layout already uses the actual zero tick for negative-to-zero domains.
  if (!model.plots.some(p => p.kind === 'bar') || (min < 0 && max >= 0)) return svg => svg;
  if (!(min < max)) throw new Error('Unsupported bar domain');
  return svg => {
    const axis = /<g class="(left|top)-axis" data-ast="y-axis(?:@\d+)?">/.exec(svg);
    if (!axis) throw new Error('Missing bar axis');
    const horizontal = axis[1] === 'top';
    const labels = svg.slice(axis.index).match(/<g class="label">([^]*?)<\/g>/)?.[1];
    const ticks = Array.from(labels?.matchAll(/transform="translate\(([-\d.]+),([-\d.]+)\) rotate\(0\)">([-\d.]+)<\/text>/g) ?? []);
    const endpoint = min >= 0 ? min : max;
    const matches = ticks.filter(t => Number(t[3]) === endpoint);
    const base = Number(matches[0]?.[horizontal ? 1 : 2]);
    if (matches.length !== 1 || !Number.isFinite(base)) throw new Error('Ambiguous bar baseline');
    let count = 0, bars = 0;
    const result = svg.replace(/<g class="bar-plot-\d+" [^>]*>[^]*?<\/g>/g, group => {
      count++;
      return group.replace(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/g,
        (_, x: string, y: string, w: string, h: string) => {
          // Stable v13 starts these bars on the left or bottom plot edge, even for all-negative ranges.
          bars++;
          const tip = horizontal ? Number(x) + Number(w) : Number(y);
          const start = Math.min(base, tip), length = Math.abs(base - tip);
          if (!Number.isFinite(length)) throw new Error('Invalid bar extent');
          return `<rect x="${horizontal ? start : x}" y="${horizontal ? y : start}" width="${horizontal ? length.toFixed(2) : w}" height="${horizontal ? h : length.toFixed(2)}"`;
        });
    });
    const plots = model.plots.filter(p => p.kind === 'bar');
    if (count !== plots.length || bars !== plots.reduce((n, p) => n + p.data.length, 0)) throw new Error('Missing bar plot');
    return result;
  };
}
