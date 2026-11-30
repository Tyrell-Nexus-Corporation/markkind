import type { TreemapKeyRow } from './diagram-policy';

// Receives the bounded result accepted by isMermaidResults. Labels remain text.
export function treemapKeyTable(rows: readonly TreemapKeyRow[]): HTMLTableElement {
  const table = document.createElement('table'); table.className = 'mermaid-key';
  table.createCaption().textContent = 'Treemap values';
  const header = table.createTHead().insertRow();
  for (const label of ['Entry', 'Value']) {
    const cell = document.createElement('th'); cell.scope = 'col'; cell.textContent = label; header.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow(); tr.dataset.kind = row.kind;
    const name = document.createElement('th'); name.scope = 'row';
    name.style.paddingInlineStart = `${row.depth * 1.25 + .8}rem`;
    const label = document.createElement('bdi'); label.dir = 'auto'; label.textContent = row.label;
    name.append(label); tr.append(name); tr.insertCell().textContent = String(row.value);
  }
  return table;
}
