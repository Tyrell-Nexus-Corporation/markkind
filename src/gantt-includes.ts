import { parseGantt } from '@mermaid-js/diagram-gantt/language';

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// Mermaid 13 matches includes against dates only. Subtract weekdays from the
// exclusion rules instead, so scheduling and shading share the same calendar.
export function ganttSource(source: string): string {
  // The caller enforces the worker source limit. Never expand the input.
  if (!/includes/i.test(source)) return source;
  const { ast, model, diagnostics } = parseGantt(source);
  if (!ast || !model || diagnostics.length || !model.excludes.length) return source;
  // Custom formats may also match day words as formatted date tokens.
  const format = model.dateFormat.trim();
  if (format && format !== 'YYYY-MM-DD') return source;
  const included = new Set(model.includes.filter(day => weekdays.includes(day)));
  if (!included.size) return source;

  const weekend = model.weekend === 'friday' ? ['friday', 'saturday'] : ['saturday', 'sunday'];
  const remaining = new Set<string>();
  for (const token of model.excludes) {
    if (token === 'weekends' && weekend.some(day => included.has(day))) {
      for (const day of weekend) if (!included.has(day)) remaining.add(day);
    } else if (token === 'weekends' || weekdays.includes(token)) {
      if (!included.has(token)) remaining.add(token);
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(token)) return source;
      const date = new Date(token);
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== token) return source;
      if (!included.has(weekdays[date.getUTCDay()]!)) remaining.add(token);
    }
  }
  if (model.excludes.every(day => remaining.has(day))) return source;

  let result = '', offset = 0;
  for (const node of ast.children) {
    if (node.type !== 'Setting' || node.setting !== 'excludes') continue;
    const { start, end } = node.range;
    if (!/^excludes[ \t]/i.test(source.slice(start, end))) return source;
    result += source.slice(offset, start);
    if (remaining.size) result += `excludes ${[...remaining].join(',')}`;
    remaining.clear();
    offset = end;
  }
  result += source.slice(offset);
  return result.length <= source.length ? result : source;
}
