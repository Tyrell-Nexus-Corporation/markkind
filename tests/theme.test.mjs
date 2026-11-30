// Color grammar at the presentation boundary and contrast on both reading surfaces.
import assert from 'node:assert/strict';
import test from 'node:test';
import { colors, contrast, defaults, isMode, isPalette } from '../src/theme.ts';
test('only Light/Dark and three full RGB colors are presentation inputs', () => {
  assert.equal(isMode('system'),false);
  for (const invalid of ['red','#abc','#fff000\n','#12345678','var(--ink)',null,{}]) assert.equal(isPalette({...defaults.light, ink: invalid}),false);
  assert.equal(isPalette(defaults.dark),true);
});
test('defaults retain their hues; even poor custom choices stay readable on page and panels', () => {
  assert.equal(contrast('#000000','#ffffff'),21);
  for (const palette of Object.values(defaults)) {
    const used = colors(palette); assert.equal(used.ink,palette.ink); assert.equal(used.accent,palette.accent);
  }
  for (const paper of ['#fff000','#260d35','#747474','#777777','#ffffff','#000000']) {
    const used = colors({paper,ink:paper,accent:paper});
    for (const bg of [paper,used.wash]) {
      for (const fg of [used.ink,used.muted,used.accent,...Object.entries(used).filter(([key])=>key.startsWith('syntax-')).map(([,color])=>color)]) assert.ok(contrast(bg,fg)>=4.5);
      assert.ok(contrast(bg,used.edge)>=3);
    }
  }
});
