// The fixture labels predate the classifier. Do not treat this corpus as a population estimate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { corpus } from './fixtures/recognition.mjs';
const bundle = await build({ entryPoints: ['src/recognition.ts'], bundle: true, write: false, format: 'esm' });
const { classify } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('retaining a UTF-8 BOM preserves local Markdown recognition and blocked content checks', () => {
  const decide = text => classify({source:'file',mime:'text/plain',name:'guide.md',text});
  for (const source of ['# Title\n','- Item\n','> Quote\n','```text\ncode\n```\n']) assert.equal(decide('\uFEFF'+source),'markdown');
  for (const source of ['%PDF-1.7','<html>Not Markdown</html>','# Title\n\u0000']) assert.equal(decide('\uFEFF'+source),'blocked');
  assert.equal(decide('\uFEFF'+'x'.repeat(1024*1024)),'blocked');
});
for (const input of corpus) test(`recognition: ${input.name} → ${input.label}`, () => assert.equal(classify({ ...input, source: 'response' }), input.label));
test('size and content gates precede MIME, filename and sampled cues', () => {
  const decide = text => classify({ source: 'response', mime: 'text/x-markdown', name: 'README.md', text });
  for (const text of ['<!-- preface -->\n<form>Sign in</form>', 'é'.repeat(524289), '# Safe\n' + 'a'.repeat(20000) + '\u0000']) assert.equal(decide(text), 'blocked');
  assert.equal(decide('é'.repeat(524288)), 'markdown');
  assert.equal(classify({ source: 'file', mime: 'text/markdown', name: 'guide.md', text: 'Plain prose.' }), 'ambiguous');
  assert.equal(classify({ source: 'file', mime: 'text/plain', name: 'notes.txt', text: 'a'.repeat(17000) + '\n# Late\n\n- List' }), 'ambiguous');
});
