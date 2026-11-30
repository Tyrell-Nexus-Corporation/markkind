// Broader definition-list compatibility, exercised against the real parser and native inline tokens.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
const built = await build({stdin:{contents:"export {parseDocument} from './src/markdown';",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm'});
const {parseDocument} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const render = source => parseDocument(source,'technical').html;
function nodes(root, tag) {
  const result = [];
  function visit(node) { if (node.tagName === tag) result.push(node); for (const child of node.childNodes ?? []) visit(child); }
  visit(typeof root === 'string' ? parseFragment(root) : root); return result;
}
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(text).join('');
const compact = node => text(node).replace(/\s+/g,' ').trim();
const terms = html => nodes(html,'dt').map(compact);
const descriptions = html => nodes(html,'dd').map(compact);

test('a blank line may separate a term and its definition or successive definitions', () => {
  const html = render('Harbor\n\n: A sheltered stretch of water.\n\n: A place of refuge.\n');
  assert.deepEqual(terms(html),['Harbor']);
  assert.deepEqual(descriptions(html),['A sheltered stretch of water.','A place of refuge.']);
  assert.equal(nodes(nodes(html,'dd')[0],'p').length,1);
  assert.equal(render('Term\n\n: definition'),'<dl>\n<dt>Term</dt>\n<dd><p>definition</p>\n</dd>\n</dl>\n');
  // A colon inside a term is ordinary text; an explicit following definition still binds it.
  assert.deepEqual(terms(render('Note: ordinary prose.\n\n: No term here.')),['Note: ordinary prose.']);
});
test('indented wrapped lines remain in the same definition, with multiline inline formatting intact', () => {
  const html = render('Sounding\n: Check the **depth\n    before docking**.\n    Keep the line clear.\n');
  assert.deepEqual(terms(html),['Sounding']);
  assert.deepEqual(descriptions(html),['Check the depth before docking. Keep the line clear.']);
  assert.deepEqual(nodes(html,'strong').map(compact),['depth before docking']);
});
test('a definition may contain paragraphs, lists, quotes and code without recognizing code markers', () => {
  const html = render('Mooring\n: Hold the first rope.\n\n    Check the second rope.\n\n    - Inspect the cleat.\n    - Keep hands clear.\n\n    > A safe berth.\n\n    ```text\n    False term\n    : Only sample code.\n    ```\n\nOutside.\n');
  assert.deepEqual(terms(html),['Mooring']);
  const [dd] = nodes(html,'dd'); assert.ok(dd);
  assert.deepEqual(nodes(dd,'li').map(compact),['Inspect the cleat.','Keep hands clear.']);
  assert.deepEqual(nodes(dd,'blockquote').map(compact),['A safe berth.']);
  assert.deepEqual(nodes(dd,'pre').map(compact),['False term : Only sample code.']);
  assert.ok(nodes(dd,'p').some(p => compact(p) === 'Check the second rope.'));
  assert.ok(html.endsWith('<p>Outside.</p>\n'));
});
test('multiline code spans and links are atomic content inside terms or definitions', () => {
  const html = render('Signal\n: The `brass\n    bell` marks [the west\n    entrance](guide/entrance).\n: A ``sample\n: not another definition`` stays code.\n');
  assert.deepEqual(terms(html),['Signal']); assert.equal(nodes(html,'dd').length,2);
  assert.deepEqual(nodes(html,'code').map(compact),['brass bell','sample : not another definition']);
  assert.deepEqual(nodes(html,'a').map(compact),['the west entrance']);
  assert.match(html,/data-link="guide\/entrance"/);
  assert.deepEqual(terms(render('A `brass\nbell`\n: A sounding instrument.')),['A brass bell']);
});
test('explicit hard breaks preserve body line breaks and do not suppress definitions', () => {
  const html = render('Watch  \n: Stand by.  \n    Hold the rope.\n');
  assert.deepEqual(terms(html),['Watch']); assert.deepEqual(descriptions(html),['Stand by.Hold the rope.']);
  assert.equal(nodes(nodes(html,'dd')[0],'br').length,1);
  assert.equal(nodes(nodes(html,'dt')[0],'br').length,0);
});
test('hard-break alert markers and blank-separated admonition definitions retain their containers', () => {
  const alert = render('> [!NOTE]  \n> Berth\n>\n> : A safe place.\n>\n>     Read the tide.');
  assert.deepEqual(terms(alert),['Berth']); assert.deepEqual(descriptions(alert),['A safe place. Read the tide.']);
  assert.match(alert,/^<div class="markdown-alert markdown-alert-note">/);
  const admonition = render(':::tip\nFender\n\n: Keep clear.\n\n    Check the knot.\n:::');
  assert.deepEqual(terms(admonition),['Fender']); assert.deepEqual(descriptions(admonition),['Keep clear. Check the knot.']);
  assert.match(admonition,/^<section class="admonition" aria-label="Tip">/);
});
test('multiline authored HTML remains literal and continuation images retain exact-resource placeholders', () => {
  const out = parseDocument('Signal\n: Read <b\n    title="inert">red</b> as text.\n\n    ![Flag](flags/definition-extended.png)\n\n    <img src="leak.png" onerror="alert(1)">\n','technical');
  assert.deepEqual(terms(out.html),['Signal']);
  assert.equal(nodes(out.html,'b').length,0); assert.equal(nodes(out.html,'img').length,1);
  const [dd] = nodes(out.html,'dd'); assert.ok(dd); assert.equal(nodes(dd,'img').length,1);
  assert.ok(text(dd).includes('title="inert">red</b>')); assert.ok(text(dd).includes('<img src="leak.png" onerror="alert(1)">'));
  assert.deepEqual(out.refs,['flags/definition-extended.png']);
  assert.ok(nodes(dd,'img')[0].attrs.every(a => !['src','onerror'].includes(a.name)));
});
test('references and footnotes in continuation blocks share document state and render only once', () => {
  const out = parseDocument('Term\n: first\n\n    Read [guide][g] and note[^a].\n\n[g]: guide/tides\n[^a]: The tide turns.','technical');
  assert.match(out.html,/<a data-link="guide\/tides">guide<\/a>/);
  assert.equal(out.html.match(/data-footnote="1:1"/g)?.length,1);
  assert.equal(out.html.match(/Back to reference 1/g)?.length,1);
  assert.equal(nodes(out.html,'dd').length,1);
});
test('the installed compatibility fixture has every term without nested-list or code false positives', async () => {
  const source = await readFile(new URL('./fixtures/r5c-definition-compatibility.md',import.meta.url),'utf8');
  const out = parseDocument(source,'technical');
  assert.deepEqual(terms(out.html),['Harbor','Sounding','Mooring','Signal','Watch','Sheltered berth','Fender','Interval [0, 1)','Pennant']);
  assert.deepEqual(out.refs,['flags/definition-extended.png']);
  assert.equal(nodes(out.html,'dd').length,terms(out.html).length+1);
  assert.match(out.html,/data-link="guide\/tides"/); assert.match(out.html,/data-footnote="1:1"/);
  for (const profile of ['github','commonmark']) assert.equal(nodes(parseDocument(source,profile).html,'dl').length,0);
});

test('definitions inside continuation blocks resolve forward references across the whole document', () => {
  const out = parseDocument('Before [guide][g] and note[^a].\n\nTerm\n: First.\n\n    [g]: guide/inside\n    [^a]: An inner definition.\n\nAfter [guide][g] and note[^a].','technical');
  assert.equal(out.html.match(/data-link="guide\/inside"/g)?.length,2);
  assert.equal(out.html.match(/class="footnotes"/g)?.length,1);
  assert.match(out.html,/data-footnote="1:1"/); assert.match(out.html,/data-footnote="1:2"/);
  assert.match(out.html,/An inner definition/);
  const spanning = render('A [label\n: hidden][g]\n: Real definition.\n\n    [g]: guide/inside');
  assert.deepEqual(terms(spanning),['A label : hidden']);
  assert.deepEqual(descriptions(spanning),['Real definition.']);
  assert.match(spanning,/<a data-link="guide\/inside">label\n: hidden<\/a>/);
});

test('nested definition bodies use the same syntax, with code and list ownership preserved', () => {
  const html = render('Outer\n: Start.\n\n    Inner\n\n    : Inside.\n\n        Second paragraph.\n\n        ```text\n        Example\n        : not a term\n        ```\n\n    - Term\n      : still a list\n');
  assert.deepEqual(terms(html),['Outer','Inner']);
  assert.deepEqual(nodes(html,'li').map(compact),['Term : still a list']);
  assert.deepEqual(nodes(html,'pre').map(compact),['Example : not a term']);
  assert.ok(nodes(nodes(html,'dd')[1],'p').some(p => compact(p) === 'Second paragraph.'));
});

test('continuation engines and resources are collected once through the existing renderers', () => {
  const source='Term\n: Body.\n\n    $x$ and ![flag](flag.png)\n\n    ```math\n    y\n    ```\n\n    ```mermaid\n    graph TD\n      A --> B\n    ```';
  const out=parseDocument(source,'technical');
  assert.deepEqual(out.refs,['flag.png']);
  assert.deepEqual(out.math,[{source:'x',display:false},{source:'y',display:true}]);
  assert.deepEqual(out.mermaid,['graph TD\n  A --> B']);
  for (const profile of ['github','commonmark']) {
    const plain=parseDocument(source,profile);
    assert.deepEqual([plain.refs,plain.math,plain.mermaid],[[],[],[]]);
  }
});

test('deep continuation nesting is bounded without losing its innermost source', () => {
  let source='Center stays readable.';
  for (let i=0;i<30;i++) source=`Term ${i}\n: Body.\n\n`+source.split('\n').map(line=>'    '+line).join('\n');
  const html=render(source);
  assert.equal(terms(html).length,24);
  assert.ok(compact(parseFragment(html)).includes('Center stays readable.'));
});

test('interval brackets and unrelated square brackets do not mask definition boundaries', () => {
  const html=render('Interval [0, 1)\n: Complement of (0, 1]');
  assert.deepEqual(terms(html),['Interval [0, 1)']);
  assert.deepEqual(descriptions(html),['Complement of (0, 1]']);
  const prose=render('Open [ bracket\n: Close ] bracket.');
  assert.deepEqual(terms(prose),['Open [ bracket']); assert.deepEqual(descriptions(prose),['Close ] bracket.']);
});

test('punctuation and entities remain ordinary text in tight and loose definitions', () => {
  for (const gap of ['\n','\n\n']) {
    const body='A ship\'s "safe" place & refuge < 5 > 1.';
    const html=render('Harbor'+gap+': '+body);
    assert.deepEqual(terms(html),['Harbor']); assert.deepEqual(descriptions(html),[body]);
    assert.equal(nodes(html,'script').length,0);
  }
});

test('blank lines following a continuation give the next definition paragraph semantics', () => {
  const html=render('Harbor\n: First definition.\n\n    Continuation paragraph.\n\n: Second definition.');
  assert.deepEqual(nodes(html,'dd').map(dd=>nodes(dd,'p').map(compact)),[
    ['First definition.','Continuation paragraph.'],['Second definition.']]);
});
