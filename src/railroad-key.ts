import type { RailroadKeyRow } from './diagram-policy';

export function railroadKeyTable(rows: readonly RailroadKeyRow[]): HTMLTableElement {
  const table = document.createElement('table'); table.className = 'mermaid-key mermaid-repetition-key';
  const caption = table.createCaption(); caption.textContent = 'Railroad repetition counts — use these limits, not the loop shape.';
  const head = table.createTHead().insertRow();
  for (const title of ['Rule', 'Expression', 'Minimum', 'Maximum']) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = title; head.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const [index, value] of [row.rule, row.expression, row.min, row.max ?? 'No limit'].entries()) {
      const cell = index === 0 ? document.createElement('th') : document.createElement('td');
      if (index === 0) cell.scope = 'row';
      const text = document.createElement('bdi'); text.dir = 'auto'; text.textContent = value;
      if (index === 1) text.style.whiteSpace = 'pre-wrap';
      cell.append(text); tr.append(cell);
    }
  }
  return table;
}
