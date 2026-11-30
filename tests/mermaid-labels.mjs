// Permit a soft-wrap boundary, not arbitrary whitespace/content changes.
import assert from 'node:assert/strict';
export function sameWrappedLabel(left, right) {
  const flatten = parts => {
    let text = ''; const boundaries = new Set();
    for (const [i, part] of parts.entries()) { if (i) boundaries.add(text.length); text += part; }
    return { text, boundaries };
  };
  const a = flatten(left), b = flatten(right); let i = 0, j = 0;
  while (i < a.text.length || j < b.text.length) {
    if (i < a.text.length && j < b.text.length && a.text[i] === b.text[j]) { i++; j++; }
    else if (a.text[i] === ' ' && b.boundaries.delete(j)) i++;
    else if (b.text[j] === ' ' && a.boundaries.delete(i)) j++;
    else return false;
  }
  return true;
}

// Browser-only: keep each SVG text owner separate and preserve inline styles.
export function wireLabelParts(rows) {
  const labels = svg => [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('text')].map(text => {
    const parts = []; let previous;
    const visit = node => {
      if (node.nodeType === 3 && node.textContent) {
        let owner = node.parentElement;
        while (owner !== text && !['x', 'y', 'dy'].some(key => owner.hasAttribute(key))) owner = owner.parentElement;
        if (owner !== previous) { parts.push(''); previous = owner; }
        parts[parts.length - 1] += node.textContent.replaceAll('\u00a0', ' ');
      } else for (const child of node.childNodes) visit(child);
    };
    visit(text); return parts;
  });
  return rows.map(row => row.kind === 'error' ? row : { kind: row.kind, light: labels(row.light), dark: labels(row.dark) });
}

export function assertWireLabels(actual, expected) {
  assert.equal(actual.length, expected.length, 'Worker disposition count changed');
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i], e = expected[i];
    assert.equal(a.kind, e.kind, 'Worker disposition changed');
    if (e.kind === 'error') { assert.deepEqual(a, e); continue; }
    for (const palette of ['light', 'dark']) {
      assert.equal(a[palette].length, e[palette].length, 'SVG text owner count changed');
      for (let j = 0; j < e[palette].length; j++) assert.ok(sameWrappedLabel(a[palette][j], e[palette][j]), `Worker ${palette} label ${j} changed: ${JSON.stringify(a[palette][j])} / ${JSON.stringify(e[palette][j])}`);
    }
  }
}
