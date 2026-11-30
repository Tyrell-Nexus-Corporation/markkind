import assert from 'node:assert/strict';
import test from 'node:test';
import { sameWrappedLabel, assertWireLabels } from './mermaid-labels.mjs';

test('wrapped SVG labels preserve exact characters and real in-line spaces', () => {
  const pairs = [
    [['mirroredZeroMo', 'reOneMore'], ['mirroredZeroMoreOneMore']],
    [['<img/src/onerr', 'or=xssAttack`1`', '>'], ['<img/src/onerror', '=xssAttack`1`>']],
    [['Readable', 'message'], ['Readable message']],
    [['Longidenti', 'fier with', 'words'], ['Longidentifier', 'with words']],
    [['船の', '名前'], ['船の名前']],
    [[''], []]
  ];
  for (const [a, b] of pairs) { assert.ok(sameWrappedLabel(a, b)); assert.ok(sameWrappedLabel(b, a)); }
  const bad = [
    [['ab c'], ['a bc']], [['Readable  message'], ['Readable', 'message']],
    [['Readable', 'message'], ['Readable different message']], [['Read', 'able'], ['readable']],
    [['abc', 'def'], ['defabc']], [['label'], ['labels']], [['a\tb'], ['a', 'b']]
  ];
  for (const [a, b] of bad) { assert.equal(sameWrappedLabel(a, b), false); assert.equal(sameWrappedLabel(b, a), false); }
});

test('wire comparison cannot join distinct text owners or lose a disposition', () => {
  const svg = parts => ({kind:'svg',light:parts,dark:parts});
  assertWireLabels([svg([['Read','able'],['Second label']])],[svg([['Readable'],['Second label']])]);
  assert.throws(()=>assertWireLabels([svg([['Read'],['able']])],[svg([['Readable']])]),/owner count/);
  assert.throws(()=>assertWireLabels([svg([['Second label'],['Readable']])],[svg([['Readable'],['Second label']])]),/label.*changed/);
  assert.throws(()=>assertWireLabels([],[svg([['Readable']])]),/disposition count/);
  assert.throws(()=>assertWireLabels([{kind:'error',message:'A'}],[{kind:'error',message:'B'}]));
});
