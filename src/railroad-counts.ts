// Worker-only extraction from the pinned parser's original-source ranges.
import { parseRailroad, type RailroadExpressionNode } from '@mermaid-js/diagram-railroad/language';
import { isRailroadKey, MAX_MERMAID_SOURCE, type RailroadKeyRow } from './diagram-policy';

export function railroadRepetitionKey(source: string): RailroadKeyRow[] | undefined {
  if (source.length > MAX_MERMAID_SOURCE) throw new Error('Railroad source limit exceeded');
  const parsed = parseRailroad(source, { maxDepth: 16, keepTokens: true });
  if (parsed.model.notation !== 'railroadAbnf' || parsed.diagnostics.some(d => d.severity === 'error')) throw new Error('Invalid ABNF');
  const { tokens } = parsed;
  if (!tokens || tokens.source !== source || tokens.length > source.length + 1) throw new Error('Invalid ABNF tokens');
  const tokenEnds = new Map<number, number>();
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens.start[i], end = tokens.end[i];
    if (start === undefined || end === undefined) throw new Error('Invalid ABNF tokens');
    tokenEnds.set(start, end);
  }
  const rows: RailroadKeyRow[] = [];
  let nodes = 0, needsKey = false;
  const decimal = (digits: string): string => digits.replace(/^0+(?=\d)/, '') || '0';
  const visit = (node: RailroadExpressionNode, rule: string, depth: number): void => {
    if (++nodes > 256 || depth > 16) throw new Error('Railroad key limit exceeded');
    if (node.type === 'repetition' || node.type === 'optional') {
      const { start, end } = node.range;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > source.length) throw new Error('Invalid repetition range');
      const expression = source.slice(start, end);
      const tokenEnd = tokenEnds.get(start);
      if (tokenEnd === undefined || tokenEnd <= start || tokenEnd > end) throw new Error('Invalid repetition token range');
      const count = source.slice(start, tokenEnd);
      if (node.type !== 'optional' || count !== '[') {
        // Preprocessing can join digits across a removed semicolon; validate the whole original token.
        const prefix = /^(\d*)\*(\d*)|^(\d+)/.exec(count);
        if (!prefix || prefix[0] !== count) throw new Error('Altered repetition count token');
        // Do not use the model's numbers: values above 2^53 may already be rounded.
        const min = decimal(prefix[3] ?? prefix[1] ?? '');
        const max = prefix[3] !== undefined ? min : prefix[2] ? decimal(prefix[2]) : null;
        rows.push({ rule, expression, min, max });
        if (!((max === null && (min === '0' || min === '1')) || (min === '0' && max === '1'))) needsKey = true;
      }
    }
    for (const child of node.children ?? []) visit(child, rule, depth + 1);
  };
  for (const statement of parsed.ast.children) {
    if (statement.type === 'Rule') for (const child of statement.children) visit(child, statement.name, 1);
  }
  if (rows.length && !isRailroadKey(rows)) throw new Error('Invalid or excessive repetition counts');
  return needsKey ? rows : undefined;
}
