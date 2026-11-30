// Technical parser fixtures. Calling the parser here does not enable the profile in the reader.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
const built = await build({stdin:{contents:"export {parseDocument} from './src/markdown'; export {isProfile} from './src/policy';", resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm'});
const {parseDocument, isProfile} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const render = (source, profile='technical') => parseDocument(source,profile).html;
const block = (name,body) => `<section class="admonition" aria-label="${name}"><p><strong>${name}</strong></p>\n${body}</section>\n`;
const p = text => `<p>${text}</p>\n`;

test('only the three supported profile values can enter the reader, renderer and worker', () => {
  for (const profile of ['technical','github','commonmark']) assert.equal(isProfile(profile),true);
  for (const profile of ['Technical','yaml','',null,{},1]) assert.equal(isProfile(profile),false);
});
for (const name of ['Note','Tip','Important','Warning','Caution']) test(`${name}: closed block only in Technical`, () => {
  const lines = `:::${name.toLowerCase()}\nText\n:::`;
  for (const suffix of ['', '\n']) {
    assert.equal(render(lines+suffix),block(name,p('Text')));
    for (const profile of ['github','commonmark']) assert.equal(render(lines+suffix,profile),p(lines));
  }
});
test('unmatched, unknown, indented code, inline and quoted examples retain their ordinary Markdown', () => {
  for (const sample of ['Time: noon.\n:::note extra\nText\n:::', ':::weather\n**Clouds**\n:::', ':::NOTE\nCase matters.\n:::',
    'Before\n:::note\n*Still ordinary*\n\n- a list', 'Before\n:::\nAfter', '    :::note\n    Text\n    :::',
    '`:::note`\nText\n`:::`', 'Read ``sample\n:::tip\nnot a block\n:::\nend`` here.', '\\:::note\nText\n:::',
    '````text\n```\n:::tip\nOnly code.\n:::\n````', '> `:::note`\n> Example\n> :::', '<pre>\n:::tip\nLiteral\n:::\n</pre>',
    ':::warning\n~~~text\n:::\nAn unclosed fence cannot supply a closer.']) {
    assert.equal(render(sample),render(sample,'github'),sample);
  }
});
test('nested blocks close innermost first; markers reserve only their own closer', () => {
  const source = 'Before\n:::warning\nWatch.\n:::tip\nUse **rope**.\n:::\nStay.\n:::\nAfter';
  assert.equal(render(source),p('Before')+block('Warning',p('Watch.')+block('Tip',p('Use <strong>rope</strong>.'))+p('Stay.'))+p('After'));
  assert.equal(render(':::note\n:::weather\n**Clouds**\n:::\nDone.\n:::'),block('Note',p(':::weather\n<strong>Clouds</strong>\n:::\nDone.')));
  assert.equal(render(':::note\nOuter\n:::tip\nInner\n:::'),p(':::note\nOuter')+block('Tip',p('Inner')));
});
test('list, quote, references, raw HTML and image use the ordinary Markdown body renderer', () => {
  const source = ':::note\n- Brass key\n- [Guide][g]\n:::\n\n:::tip\n> A <b>bell</b>\n:::\n\n> :::caution\n> ![Flag](flags/red.png)\n> :::\n\n[g]: /guide';
  const out = parseDocument(source,'technical');
  assert.deepEqual(out.refs,['flags/red.png']); assert.deepEqual(out.math,[]); assert.deepEqual(out.mermaid,[]);
  assert.ok(out.html.startsWith(block('Note','<ul>\n<li>Brass key</li>\n<li><a data-link="/guide">Guide</a></li>\n</ul>\n') + block('Tip','<blockquote>\n'+p('A &lt;b&gt;bell&lt;/b&gt;')+'</blockquote>\n')));
  assert.match(out.html,/<blockquote>\n<section class="admonition" aria-label="Caution">/);
  assert.match(out.html,/<img data-resource="0" alt="Flag">/); assert.doesNotMatch(out.html,/<b>|\ssrc=/);
});
test('opaque code cannot open or close a surrounding block', () => {
  for (const code of ['````text\n:::caution\n```\n:::\n````','~~~text\n:::\n:::tip\n~~~','A ``double\n:::\n:::tip\nspan``.']) {
    const body = render(code+'\n\nEnd.','github');
    assert.equal(render(':::warning\n'+code+'\n\nEnd.\n:::'),block('Warning',body));
  }
});
test('deeply nested delimiters stay readable beyond the nesting limit', () => {
  const source = ':::note\n'.repeat(26)+'Center\n'+':::\n'.repeat(26);
  const html = render(source);
  assert.equal((html.match(/<section /g) ?? []).length,24);
  assert.ok(html.includes(p(':::note\n:::note\nCenter\n:::\n:::')));
});
test('a colon in display math cannot close its parent; a GitHub alert still uses the quote extension', () => {
  const source = '> [!NOTE]\n> Outside.\n\n:::warning\n$$\n:::\n$$\n\nAfter.\n:::\n';
  const parsed = parseDocument(source,'technical');
  assert.deepEqual(parsed.math,[{source:':::',display:true}]);
  assert.equal(parsed.html,render('> [!NOTE]\n> Outside.','github')+block('Warning','<div class="math math-display" data-math="0"><code>:::</code></div>\n'+p('After.')));
  assert.equal(render('- :::tip\n  Inside.\n  :::'),'<ul>\n<li>'+block('Tip',p('Inside.'))+'</li>\n</ul>\n');
});
test('installed fixture keeps six labels (including the nested Tip), one blocked resource and ordinary controls', async () => {
  const source = await readFile(new URL('./fixtures/r5c-admonitions.md',import.meta.url),'utf8');
  for (const profile of ['technical','github','commonmark']) {
    const {html,refs} = parseDocument(source,profile);
    assert.deepEqual([...html.matchAll(/<section class="admonition" aria-label="(\w+)">/g)].map(m => m[1]),profile === 'technical' ? ['Note','Tip','Important','Warning','Tip','Caution'] : []);
    assert.deepEqual(refs,['flags/red.png']); assert.ok(html.includes('&lt;b&gt;red&lt;/b&gt;'));
    assert.ok(html.endsWith(p(':::note\nNo closing line.')));
  }
});
