// Real bundled grammars, fixed inventory, text preservation and bounded fallback.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
const bundle = await build({stdin:{contents:"export * from './src/highlight'; export * from './src/highlight-policy'; export {parseDocument} from './src/markdown';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',metafile:true});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const {renderHighlights,highlightLanguages,highlightLanguage,isHighlightSources,isHighlightResults,parseDocument} = api;
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(text).join('');
const samples = {
  javascript:'const harbor = "North"; // safe\n', typescript:'const harbor: string = "North";\n', json:'{"harbor":42,"open":true}\n',
  python:'def harbor():\n    return "North" # safe\n', bash:'echo "$HOME" # safe\n', css:'body { color: red; }\n',
  xml:'<script src="/never.js">alert(1)</script>\n', yaml:'title: Harbor\nopen: true\n', sql:'SELECT name FROM harbor WHERE id = 42;\n',
  rust:'fn main() { let harbor = "North"; }\n', go:'package main\nfunc main() { return }\n', java:'class Harbor { int depth = 42; }\n',
  c:'int main() { return 42; }\n', cpp:'class Harbor { public: int depth = 42; };\n', diff:'- old harbor\n+ new harbor\n'
};
test('bundle contains exactly the documented grammars and no all-language entry', () => {
  assert.deepEqual(Object.keys(samples).sort(),Object.keys(highlightLanguages).sort());
  const inputs = Object.keys(bundle.metafile.inputs);
  assert.deepEqual([...new Set(inputs.flatMap(p=>p.match(/highlight\.js\/(?:es|lib)\/languages\/(\w+)\.js$/)?.slice(1) ?? []))].sort(),Object.keys(samples).sort());
  assert.ok(!inputs.some(p=>/highlight\.js\/(?:es|lib)\/(?:index|common)\.js$/.test(p)));
});
for (const [language,source] of Object.entries(samples)) test(language+' has spans but no changed text or active markup', () => {
  for (const label of [language,language.toUpperCase(),...highlightLanguages[language]]) assert.equal(highlightLanguage(label),language);
  const [html]=renderHighlights([{text:source,language}]); assert.ok(html?.includes('<span'));
  const fragment=parseFragment(html); assert.equal(text(fragment),source);
  function inspect(node) {
    if (node.tagName) { assert.equal(node.tagName,'span'); assert.ok(node.attrs.every(a=>a.name==='class')); }
    for(const child of node.childNodes ?? []) inspect(child);
  }
  inspect(fragment);
});
test('unknown, absent, URL and hostile labels cannot select a grammar', () => {
  for(const name of ['', 'unknown', 'text', 'plaintext', 'math', 'mermaid', '__proto__', 'constructor', 'javascript\" onclick=alert(1)', 'https://host/js', 'js\n', 'js '.repeat(100)]) assert.equal(highlightLanguage(name),undefined);
});
test('hostile source, entities, whitespace and Unicode remain text', () => {
  for(const source of ['const x = "<img src=/leak onerror=alert(1)> &amp; &#10;";\n', 'const שלום = "مرحبا 日本語 café 👋"; // RTL\n', 'const x = `\n\ttrailing  \n`;\n', 'fetch("/never"); globalThis.compromised = true;\n']) {
    const [html]=renderHighlights([{text:source,language:'javascript'}]); assert.equal(text(parseFragment(html)),source);
    assert.equal(globalThis.compromised,undefined);
  }
});
test('invalid syntax is a plain fallback, not an exception or autocorrect', () => {
  assert.deepEqual(renderHighlights([{text:'not json <script>',language:'json'}]),[null]);
});
test('input and output messages enforce individual and aggregate bounds', () => {
  const valid={text:'x',language:'javascript'};
  for(const input of [null,{},[{...valid,language:'__proto__'}],[{...valid,text:8}],Array(33).fill(valid),[{...valid,text:'x'.repeat(8193)}],Array(9).fill({...valid,text:'x'.repeat(8192)})]) assert.equal(isHighlightSources(input),false);
  assert.equal(isHighlightSources(Array(8).fill({...valid,text:'x'.repeat(8192)})),true);
  for(const result of [null,{},[1],['x','x'],['x'.repeat(65537)]]) assert.equal(isHighlightResults(result,1),false);
  assert.equal(isHighlightResults(Array(9).fill('x'.repeat(65536)),9),false);
  assert.equal(isHighlightResults([null,'<span>x</span>'],2),true);
  assert.throws(()=>renderHighlights([{...valid,text:'x'.repeat(8193)}]),/input limit/);
});
test('output amplification falls back and following fences still work', () => {
  const source='1,'.repeat(4000);
  assert.deepEqual(renderHighlights([{text:source,language:'javascript'}]),[null]);
  assert.ok(renderHighlights([{text:samples.javascript,language:'javascript'}])[0].includes('hljs-keyword'));
});
test('nested fences and literal engine examples retain parser ownership in every profile', () => {
  const source='> ```js\n> const x = "safe";\n> ```\n\n- Example\n\n  ````text\n  ```mermaid\n  graph TD; A-->B\n  ```\n  ````\n\n```math\nx^2\n```\n\n```mermaid\ngraph TD; A-->B\n```\n';
  for(const profile of ['commonmark','github','technical']) {
    const parsed=parseDocument(source,profile);
    assert.match(parsed.html,/<blockquote>\n<pre><code class="language-js">/);
    assert.match(parsed.html,/<code class="language-text">```mermaid/);
    assert.equal(parsed.math.length,profile==='commonmark'?0:1); assert.equal(parsed.mermaid.length,profile==='commonmark'?0:1);
  }
});
