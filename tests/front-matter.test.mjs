// Bounded YAML through the same browser-targeted parser bundle used by the worker.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
const built = await build({stdin:{contents:"export {parseDocument} from './src/markdown'; export {FRONT_MATTER_LIMITS} from './src/front-matter';",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm'});
const {parseDocument,FRONT_MATTER_LIMITS:limits} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const wrap = yaml => `---\n${yaml}\n---\n# Body\n`;
const render = source => parseDocument(source,'technical');
function nodes(html,tag) {
  const out=[];
  function visit(node) { if (node.tagName === tag) out.push(node); for (const c of node.childNodes ?? []) visit(c); }
  visit(typeof html === 'string' ? parseFragment(html) : html); return out;
}
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(text).join('');
const classOf = node => node.attrs.find(a => a.name === 'class')?.value;
function valid(yaml) {
  const result=render(wrap(yaml)), section=nodes(result.html,'section')[0];
  assert.equal(classOf(section),'front-matter',result.html.slice(0,500));
  assert.equal(text(nodes(section,'pre')[0]),yaml+'\n');
  assert.equal(text(nodes(result.html,'h1')[0]),'Body');
  return result;
}
function rejected(yaml,reason) {
  const result=render(wrap(yaml)), section=nodes(result.html,'section')[0];
  assert.equal(classOf(section),'front-matter-error',result.html.slice(0,500));
  assert.match(text(section),reason);
  assert.equal(text(nodes(section,'pre')[0]),`---\n${yaml}\n---\n`);
  assert.equal(text(nodes(result.html,'h1')[0]),'Body');
  assert.deepEqual(result.refs,[]); assert.deepEqual(result.math,[]); assert.deepEqual(result.mermaid,[]);
}

test('the existing front-matter fixture remains unchanged in CommonMark and GitHub-style', async () => {
  const seed=JSON.parse(await readFile(new URL('./fixtures/profiles.json',import.meta.url))).find(f=>f.name==='thematic break and front matter stay Markdown, never settings');
  for (const profile of ['commonmark','github']) assert.equal(parseDocument(seed.input,profile).html,seed[profile]);
  assert.equal(text(nodes(render(seed.input).html,'pre')[0]),'profile: technical\n');
});
test('metadata supports empty, nested block/flow collections and multiline scalars as literal text', () => {
  for (const yaml of ['', '# A comment', '{}', 'title: Harbor\nwatch:\n  crew: [Ada, Lin]\n  state: {active: true, count: 3}\nempty: null',
    'description: |\n  A long day.\n  A calm night.\nfolded: >\n  Read the\n  brass dial.', 'title: "港と船"\nrtl: "المرفأ"']) valid(yaml);
});
test('a retained UTF-8 BOM does not change the first Markdown block in any profile', () => {
  for (const profile of ['github','commonmark','technical']) {
    assert.equal(parseDocument('\uFEFF# Title\n',profile).html,'<h1>Title</h1>\n');
    for (const source of ['- Item\n','> Quote\n','[ref]: guide\n\n[Go][ref]\n','```text\ncode\n```\n','---\n','    code\n']) {
      assert.deepEqual(parseDocument('\uFEFF'+source,profile),parseDocument(source,profile));
    }
  }
});
test('BOM and CRLF/CR front matter is recognized without leaking delimiters into the body', () => {
  for (const newline of ['\n','\r\n','\r']) for (const bom of ['', '\uFEFF']) {
    const source=bom+wrap('title: Harbor').replaceAll('\n',newline);
    assert.equal(classOf(nodes(render(source).html,'section')[0]),'front-matter');
    assert.equal(text(nodes(render(source).html,'pre')[0]),'title: Harbor\n');
    assert.equal(text(nodes(render(source).html,'h1')[0]),'Body');
  }
  assert.equal(classOf(nodes(render('--- \t\ntitle: Harbor\n--- \t').html,'section')[0]),'front-matter');
});
test('only the first block of a document can be metadata; code and nested containers stay Markdown', () => {
  const yaml='---\ntitle: ordinary\n---\n';
  for (const source of ['\n'+yaml,'# Before\n\n'+yaml,' '+yaml,'```yaml\n'+yaml+'```','    ---\n    title: ordinary\n    ---',
    '> ---\n> title: ordinary\n> ---','- ---\n  title: ordinary\n  ---',':::note\n'+yaml+':::','Term\n: Definition\n\n    ---\n    title: ordinary\n    ---']) {
    assert.doesNotMatch(render(source).html,/class="front-matter/);
  }
  for (const source of ['---','---\n','---\n \n','--- extra\ntitle: ordinary\n---']) assert.doesNotMatch(render(source).html,/class="front-matter/);
  assert.equal((render(wrap('title: First')+'\n'+yaml).html.match(/class="front-matter"/g) ?? []).length,1);
});
test('missing delimiters keep all ambiguous source visible without parsing its resources', () => {
  for (const source of ['---\ntitle: Unclosed\n![leak](x.png)\n# Still visible','\uFEFF---\ntitle: Unclosed\n--- trailing text']) {
    const out=render(source);
    assert.match(out.html,/Missing closing --- line/);
    assert.equal(text(nodes(out.html,'pre')[0]),source.replace(/^\uFEFF/, ''));
    assert.deepEqual(out.refs,[]);
  }
  assert.doesNotMatch(render('title: No opener\n---').html,/front-matter/);
});
for (const [label,yaml,reason] of [
  ['syntax','title: [broken',/Malformed/],['duplicate keys','title: First\ntitle: Second',/Malformed/],
  ['non-string keys','? [a,b]\n: value',/Malformed/],['root sequence','- one\n- two',/mapping/],['root scalar','ordinary text',/mapping/],
  ['custom tag','value: !include file:///secret',/tags and directives/],['known tag','value: !!timestamp 2026-01-01',/tags and directives/],
  ['directive','%YAML 1.1\ntitle: Harbor',/tags and directives/],['document end','title: Harbor\n...',/tags and directives/],
  ['alias','base: &a [one]\ncopy: *a',/anchors and aliases/],['cycle','base: &a [*a]',/anchors and aliases/],
  ['undefined alias','copy: *missing',/anchors and aliases/],['expansion bomb','a: &a [one, one]\nb: &b [*a, *a]\nc: [*b, *b]',/anchors and aliases/]
]) test(label+' falls back visibly and leaves the normal body intact',()=>rejected(yaml,reason));
test('metadata strings never become markup, settings, links, engine jobs, includes or resource offers', () => {
  const yaml='profile: commonmark\ntheme: dark\npermissions: all\nengine: remote\n__proto__: {polluted: true}\nconstructor: ignored\nhtml: \'<script>fetch("leak")</script><img src="leak.png">\'\nmarkdown: \'![x](x.png) [go](javascript:alert(1)) $x$\'\nenv: ${HOME}\ninclude: file:///secret\ncss: \'@import url(fonts.css)\'';
  const out=valid(yaml), section=nodes(out.html,'section')[0];
  for (const tag of ['script','img','a','style','math']) assert.equal(nodes(section,tag).length,0);
  assert.deepEqual(out.refs,[]); assert.deepEqual(out.math,[]); assert.deepEqual(out.mermaid,[]);
  assert.equal({}.polluted,undefined);
  assert.ok(text(section).includes('${HOME}')); assert.ok(text(section).includes('file:///secret'));
});
test('input and scalar bounds are inclusive and measured before YAML composition', () => {
  valid('x: '+'a'.repeat(limits.scalar));
  rejected('x: '+'a'.repeat(limits.scalar+1),/scalar/);
  const padded='#'+'x'.repeat(limits.bytes-5)+'\nx:'; // wrap adds the final newline to the YAML content.
  assert.equal(Buffer.byteLength(padded+'\n'),limits.bytes);
  valid(padded);
  rejected(padded+' ',/16 KiB/);
  rejected('#'+'港'.repeat(6000)+'\nx: ok',/16 KiB/);
});
test('flow and block nesting stop before recursive composition, while brackets in scalars stay text', () => {
  valid('x: '+ '['.repeat(limits.depth-1)+'leaf'+']'.repeat(limits.depth-1));
  rejected('x: '+'['.repeat(limits.depth)+'leaf'+']'.repeat(limits.depth),/nesting/);
  rejected('x: '+'['.repeat(7000)+'0'+']'.repeat(7000),/nesting/);
  valid(Array.from({length:limits.depth},(_,i)=>'  '.repeat(i)+'x:'+(i===limits.depth-1?' leaf':'')).join('\n'));
  rejected(Array.from({length:limits.depth+1},(_,i)=>'  '.repeat(i)+'x:'+(i===limits.depth?' leaf':'')).join('\n'),/nesting/);
  valid('title: "'+ '['.repeat(50)+']'.repeat(50)+'"');
});
test('per-collection and aggregate entry limits cover block and flow forms', () => {
  valid('x: ['+Array(limits.collection).fill('a').join(',')+']');
  rejected('x: ['+Array(limits.collection+1).fill('a').join(',')+']',/collection/);
  valid(Array.from({length:limits.collection},(_,i)=>`k${i}: v`).join('\n'));
  rejected(Array.from({length:limits.collection+1},(_,i)=>`k${i}: v`).join('\n'),/collection/);
  valid('a: ['+Array(127).fill('x').join(',')+']\nb: ['+Array(127).fill('x').join(',')+']');
  rejected('a: ['+Array(128).fill('x').join(',')+']\nb: ['+Array(127).fill('x').join(',')+']',/collection/);
  rejected(Array.from({length:1100},()=> '# x').join('\n')+'\nx: a',/token/);
});
test('only LF boundaries delimit metadata; Unicode separators inside scalars remain inert', () => {
  for (const separator of ['\u2028','\u2029']) {
    const yaml=`title: "Before${separator}---${separator}After ![leak](hidden.png)"`;
    const out=valid(yaml);
    assert.deepEqual(out.refs,[]);
    assert.equal(nodes(out.html,'p').length,1);
    const source=`---\ntitle: Harbor\n---${separator}Not a closing line`;
    const unclosed=render(source);
    assert.match(unclosed.html,/Missing closing --- line/);
    assert.equal(text(nodes(unclosed.html,'pre')[0]),source);
  }
});
test('the lone thematic-break exception only treats Markdown blank characters as empty', () => {
  for (const space of ['\u00A0','\uFEFF','\u2028','\u2029']) {
    const source='---\n'+space+'\n', out=render(source);
    assert.match(out.html,/Missing closing --- line/);
    assert.equal(text(nodes(out.html,'pre')[0]),source);
  }
  assert.doesNotMatch(render('---\n \t\n').html,/front-matter/);
});
test('the optional initial BOM is consumed once, not once per parser layer', () => {
  for (const count of [2,3]) {
    const out=render('\uFEFF'.repeat(count)+wrap('title: Harbor'));
    assert.doesNotMatch(out.html,/class="front-matter/);
    assert.equal(text(nodes(out.html,'h2')[0]),'---\ntitle: Harbor');
    assert.equal(text(nodes(out.html,'h1')[0]),'Body');
  }
});
test('implicit maps count toward depth and aggregate entries before composition', () => {
  const nested=(n,leaf='z')=>'[k: '.repeat(n)+leaf+']'.repeat(n);
  valid('x: '+nested(5,'[z]')); // Root map + five sequence/map pairs + the leaf sequence = 12.
  rejected('x: '+nested(6),/nesting/);
  for (const pair of ['k: v','? k: v',': v']) {
    valid('x: ['+Array(127).fill(pair).join(',')+', z]'); // 1 root + 128 sequence entries + 127 implicit map entries.
    rejected('x: ['+Array(128).fill(pair).join(',')+']',/collection/);
  }
});
test('trailing commas and comments are not entries; empty collection items still count', () => {
  for (const tail of [',',', # trailing comment\n']) {
    valid('x: ['+Array(128).fill('a').join(',')+tail+']');
    rejected('x: ['+Array(129).fill('a').join(',')+tail+']',/collection/);
    valid('x: {'+Array.from({length:128},(_,i)=>`k${i}: v`).join(',')+tail+'}');
    rejected('x: {'+Array.from({length:129},(_,i)=>`k${i}: v`).join(',')+tail+'}',/collection/);
    valid('a: ['+Array(127).fill('x').join(',')+tail+']\nb: ['+Array(127).fill('x').join(',')+tail+']');
  }
  valid('x:\n'+Array(128).fill('  -').join('\n')+'\n  # trailing comment');
  rejected('x:\n'+Array(129).fill('  -').join('\n')+'\n  # trailing comment',/collection/);
  valid('x: {'+Array.from({length:128},(_,i)=>`k${i}`).join(',')+',}');
  rejected('x: {'+Array.from({length:129},(_,i)=>`k${i}`).join(',')+',}',/collection/);
});
test('scalar keys use core identity without rounding large integers or merging quoted strings', () => {
  for (const keys of [['0xA','10'],['0o12','10'],['true','True'],['null','~'],['.nan','.NaN'],['.inf','.Inf'],['-0.0','0.0'],['a','"\\u0061"']]) {
    rejected(keys.map((key,i)=>`${key}: value${i}`).join('\n'),/Malformed/);
    rejected('nested: {'+keys.map((key,i)=>`${key}: value${i}`).join(',')+'}',/Malformed/);
  }
  valid('9007199254740992: one\n9007199254740993: two');
  valid('"10": quoted\n10: integer\n10.0: float\n"true": string\ntrue: boolean\n".nan": text\n.nan: number');
  rejected('? {a: b}\n: value',/Malformed/);
});
test('YAML, admonitions, definitions, references, footnotes, math and diagrams share one document pipeline', async () => {
  const source=await readFile(new URL('./fixtures/r5c-front-matter.md',import.meta.url),'utf8');
  const out=render(source);
  assert.equal(classOf(nodes(out.html,'section')[0]),'front-matter');
  assert.equal(nodes(out.html,'dl').length,1); assert.equal(text(nodes(out.html,'dt')[0]),'Berth');
  assert.match(out.html,/<section class="admonition" aria-label="Note">/);
  assert.match(out.html,/markdown-alert-tip/); assert.match(out.html,/data-link="guide\/tides"/); assert.match(out.html,/data-footnote="1:1"/);
  assert.deepEqual(out.refs,['flags/front-matter.png']); assert.deepEqual(out.math,[{source:'x^2',display:false}]);
  assert.deepEqual(out.mermaid,['flowchart LR\nA[Dock] --> B[Boat]']); assert.equal(nodes(out.html,'table').length,1);
  assert.equal(nodes(out.html,'hr').length,1);
  assert.ok(nodes(out.html,'code').some(n=>text(n)==='---\ntitle: Fence sample\n---\n'));
  for (const profile of ['github','commonmark']) assert.doesNotMatch(parseDocument(source,profile).html,/class="front-matter|class="admonition"|<dl>/);
});
