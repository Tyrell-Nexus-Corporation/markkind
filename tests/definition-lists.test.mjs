// Technical-only definition lists. Native block/inline tokens own all competing syntax.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
const built = await build({stdin:{contents:"export {parseDocument} from './src/markdown'; export {isProfile} from './src/policy';",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm'});
const {parseDocument,isProfile} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const render = (source,profile='technical') => parseDocument(source,profile).html;
const dl = (...rows) => '<dl>\n'+rows.map(([tag,text]) => `<${tag}>${text}</${tag}>\n`).join('')+'</dl>\n';
const p = text => `<p>${text}</p>\n`;
const profiles = JSON.parse(await readFile(new URL('./fixtures/profiles.json',import.meta.url),'utf8'));

test('the original term renders only in the explicitly selected Technical profile', () => {
  const f = profiles.find(f => f.name === 'definitions and ordinary colon prose are not enabled implicitly');
  assert.equal(isProfile('technical'),true);
  assert.equal(render(f.input),dl(['dt','Term'],['dd','definition'])+p('Note: ordinary prose'));
  for (const profile of ['github','commonmark']) assert.equal(render(f.input,profile),f[profile]);
});
test('adjacent terms and multiple definitions form one semantic list, preserving inline tokens', () => {
  const source = 'Berth\n: A **safe** place.\n: The `west` side.\n*Beacon*\n: A bright light.\n';
  assert.equal(render(source),dl(['dt','Berth'],['dd','A <strong>safe</strong> place.'],['dd','The <code>west</code> side.'],['dt','<em>Beacon</em>'],['dd','A bright light.']));
  assert.equal(render('Before.\n'+source+'After.\n'),p('Before.')+render(source)+p('After.'));
  assert.equal(render('One\n: first\n\nTwo\n: second'),dl(['dt','One'],['dd','first'])+dl(['dt','Two'],['dd','second']));
  assert.equal(render('日本語\n: 定義\nالعربية\n: تعريف'),dl(['dt','日本語'],['dd','定義'],['dt','العربية'],['dd','تعريف']));
});
test('ordinary colon prose, missing parts and escaped or code markers are unchanged', () => {
  for (const source of ['Note: ordinary prose\n','Term\n','Term\n:','Term\n: \n','Term\n: \t\n',': definition\n',
    'Term\n:definition','Term\n:\tdefinition','Term\n\\: definition','Term\n`: definition`',
    'Term\n : definition',':::\n: definition',':::weather\n: definition','\n: one\n: two']) {
    assert.equal(render(source),render(source,'github'),source);
  }
  assert.equal(render('Term\n: yes\n:\n'),dl(['dt','Term'],['dd','yes'])+p(':'));
});
test('all list continuations remain lists, including loose, lazy, quoted and admonition descendants', () => {
  const f = profiles.find(f => f.name === 'list continuation is not a definition list');
  assert.equal(render(f.input),f.github);
  for (const source of ['1. Term\n   : definition','- Term\n: definition','- first\n\n  Term\n  : definition',
    '- > Term\n  > : definition','- :::note\n  Term\n  : definition\n  :::']) {
    assert.doesNotMatch(render(source),/<d[ldt]>/,source);
  }
});
test('native blocks and multiline inline tokens take precedence over definition syntax', () => {
  for (const source of ['```text\nTerm\n: definition\n```','~~~~\nTerm\n: definition\n~~~~','    Term\n    : definition',
    'Read ``sample\nTerm\n: definition\nend`` here.','`Term\n: definition`','**Term\n: definition**','[Term\n: definition](guide)',
    '<pre>\nTerm\n: definition\n</pre>','Term\n: definition\n---','| Term |\n| --- |\n| : definition |']) {
    assert.equal(render(source),render(source,'github'),source);
  }
  assert.deepEqual(parseDocument('$$\nTerm\n: definition\n$$','technical'),parseDocument('$$\nTerm\n: definition\n$$','github'));
  assert.equal(render('`Term`\n: `: example`'),dl(['dt','<code>Term</code>'],['dd','<code>: example</code>']));
});
test('closed admonitions and quotes bound their own definition lists', () => {
  const source = 'Outside\n: Before.\n:::note\nInside\n: Read the dial.\n:::\nAfter\n: Keep the gate shut.';
  assert.equal(render(source),dl(['dt','Outside'],['dd','Before.'])+'<section class="admonition" aria-label="Note"><p><strong>Note</strong></p>\n'+
    dl(['dt','Inside'],['dd','Read the dial.'])+'</section>\n'+dl(['dt','After'],['dd','Keep the gate shut.']));
  assert.equal(render('> Term\n> : definition'),'<blockquote>\n'+dl(['dt','Term'],['dd','definition'])+'</blockquote>\n');
  assert.equal(render('Term\n:::note\n: no term\n:::'),p('Term')+'<section class="admonition" aria-label="Note"><p><strong>Note</strong></p>\n'+p(': no term')+'</section>\n');
  assert.doesNotMatch(render(':::unknown\n: body\n:::'),/<dl>/);
});
test('quote markers stay owned by the alert renderer before definitions are split', () => {
  for (const marker of ['NOTE','TIP','IMPORTANT','WARNING','CAUTION','WEATHER']) {
    const source = `> [!${marker}]\n> : no term`;
    assert.equal(render(source),render(source,'github'),marker);
  }
  assert.equal(render('> [!NOTE]\n> : no term\n> Watch\n> : Read the bell.'),
    '<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p>\n'+p(': no term')+dl(['dt','Watch'],['dd','Read the bell.'])+'</div>\n');
  assert.equal(render('> [!NOTE]\n> Term\n> : definition'),
    '<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p>\n'+dl(['dt','Term'],['dd','definition'])+'</div>\n');
  // A structural hard break after the marker no longer disables its body definitions.
  const hardBreak = '> [!NOTE]  \n> Term\n> : definition';
  assert.equal(render(hardBreak),'<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p>\n'+dl(['dt','Term'],['dd','definition'])+'</div>\n');
  assert.equal(render('> outer\n>\n> > [!NOTE]\n> > : no term'),render('> outer\n>\n> > [!NOTE]\n> > : no term','github'));
  assert.equal(render('[!NOTE]\n: A literal term outside a quote.'),dl(['dt','[!NOTE]'],['dd','A literal term outside a quote.']));
});
test('term and definition content use the existing escaped HTML and exact-resource renderers', () => {
  const source = 'A <b>term</b>\n: ![Flag](flag.png) <img src="leak.png" onerror="alert(1)">\n: <script>fetch("leak")</script> [Guide](guide?x=&amp;v=1)';
  const out = parseDocument(source,'technical');
  assert.deepEqual(out.refs,['flag.png']);
  assert.match(out.html,/<dt>A &lt;b&gt;term&lt;\/b&gt;<\/dt>/);
  assert.match(out.html,/<img data-resource="0" alt="Flag">/);
  assert.match(out.html,/&lt;img src=&quot;leak.png&quot; onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(out.html,/&lt;script&gt;fetch\("leak"\)&lt;\/script&gt;/);
  assert.match(out.html,/<a data-link="guide\?x=&amp;v=1">Guide<\/a>/);
  function inert(node) {
    assert.ok(!['script','b'].includes(node.tagName));
    assert.ok(!(node.attrs ?? []).some(a => ['src','href','onerror'].includes(a.name)));
    for (const child of node.childNodes ?? []) inert(child);
  }
  inert(parseFragment(out.html));
  const termImage = parseDocument('![Term](term.png)\n: text','technical');
  assert.deepEqual(termImage.refs,['term.png']); assert.match(termImage.html,/<dt><span class="blocked-image">/);
});
test('footnotes, reference definitions, entities, escapes and math keep their existing meanings', () => {
  const source = 'Term &amp; \\*\n: Read [guide][g], $x$ and the note[^a].\n\n[g]: /guide\n[^a]: The tide turns.\n';
  const out = parseDocument(source,'technical');
  assert.match(out.html,/<dt>Term &amp; \*<\/dt>/);
  assert.match(out.html,/<a data-link="\/guide">guide<\/a>/);
  assert.match(out.html,/<dd>Read .*data-math="0".*data-footnote="1:1"/);
  assert.equal(out.html.match(/Back to reference 1/g)?.length,1);
  assert.deepEqual(out.math,[{source:'x',display:false}]); assert.deepEqual(out.refs,[]);
});
test('definition count does not bypass existing resource or document bounds', () => {
  const source = 'Term\n'+': ![Flag](flag.png)\n'.repeat(129);
  const out = parseDocument(source,'technical');
  assert.equal(out.refs.length,128); assert.match(out.html,/Image reference limit exceeded/);
  assert.equal(out.html.match(/<dd>/g)?.length,129);
  const many = render('Term\n: definition\n'.repeat(12000));
  assert.equal(many.match(/<dt>/g)?.length,12000); assert.equal(many.match(/<dd>/g)?.length,12000);
  assert.throws(() => render('a'.repeat(1024*1024+1)),/exceeds 1 MiB/);
});
test('the installed fixture has the complete ordered semantic tree and literal normal controls', async () => {
  const source = await readFile(new URL('./fixtures/r5c-definition-lists.md',import.meta.url),'utf8');
  const out = parseDocument(source,'technical');
  const tags = [];
  function walk(node) { if (['dl','dt','dd'].includes(node.tagName)) tags.push(node.tagName); for (const child of node.childNodes ?? []) walk(child); }
  walk(parseFragment(out.html));
  assert.deepEqual(tags,['dl','dt','dd','dd','dt','dd','dl','dt','dd','dl','dt','dd','dl','dt','dd','dl','dt','dd','dd']);
  assert.deepEqual(out.refs,['flags/definition.png']);
  for (const profile of ['github','commonmark']) {
    const plain = parseDocument(source,profile);
    assert.doesNotMatch(plain.html,/<dl|<dt|<dd|class="admonition"/);
    assert.match(plain.html,/<p>Berth\n: A <strong>safe<\/strong> place for a boat\./);
    assert.match(plain.html,/<li>Term\n: definition<\/li>/);
    assert.deepEqual(plain.refs,out.refs);
  }
});
