// Exact profile contracts and selected, attributed upstream parser examples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { Marked } from 'marked';
import { parseFragment } from 'parse5';
import { cm, gfm, pinned, sha } from './fixtures/spec-examples.mjs';
const bundle = await build({ stdin: { contents: "export {parseDocument} from './src/markdown'; export {renderMath} from './src/math';", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'browser' });
const { parseDocument, renderMath } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const fixtures = JSON.parse(await readFile(new URL('./fixtures/profiles.json', import.meta.url), 'utf8'));
for (const fixture of fixtures) for (const profile of ['commonmark', 'github']) {
  test(`${profile}: ${fixture.name}`, () => {
    const parsed = parseDocument(fixture.input, profile);
    assert.equal(parsed.html, fixture[profile]);
    assert.deepEqual(parsed.math, []);
  });
}
test('engine code disclosures preserve the same exact whitespace as ordinary fenced code',()=>{
  const codeText=html=>{
    const nodes=[parseFragment(html)],codes=[];
    for(const node of nodes){if(node.tagName==='code')codes.push(node);nodes.push(...node.childNodes??[]);}
    assert.equal(codes.length,1);
    return codes[0].childNodes.map(node=>{assert.equal(node.nodeName,'#text');return node.value;}).join('');
  };
  for(const language of ['mermaid','d2','geojson','topojson','stl'])for(const body of ['', '\n', 'Alpha\n', 'Alpha\n\n', 'Alpha\n\n\n', '  <tag>&amp; "\t \n\n']){
    const input='```'+language+'\n'+body+'```\n';
    for(const profile of ['commonmark','github','technical']){
      assert.equal(codeText(parseDocument(input,profile).html),body,JSON.stringify({language,profile,body}));
    }
  }
});
// Normalize only block-tag formatting newlines, not prose, attributes or code whitespace.
const blockWhitespace = html => html.replace(/\n(?=<\/?(?:table|thead|tbody|tr|ul|ol|li)\b)/g, '').replace(/(<(?:table|thead|tbody|tr|ul|ol|li)\b[^>]*>)\n/g, '$1');
for (const [name, gfm] of [['commonmark-0.31.2', false], ['gfm-0.29', true]]) {
  const cases = JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
  for (const fixture of cases) test(`${name} upstream example ${fixture.example}`, () => {
    assert.equal(blockWhitespace(new Marked({ gfm, async: false }).parse(fixture.markdown)), blockWhitespace(fixture.html));
  });
}
test('aligned GFM cells preserve inline content and code pipes; CommonMark keeps the delimiter row', () => {
  const source = '| Left | Center | Right |\n| :--- | :----: | ----: |\n| *oak* | elm | `a\\|b` |\n';
  const { html } = parseDocument(source, 'github');
  assert.match(html, /<td class="table-left"><em>oak<\/em><\/td>/);
  assert.match(html, /<td class="table-center">elm<\/td>/);
  assert.match(html, /<td class="table-right"><code>a\|b<\/code><\/td>/);
  const literal = parseDocument(source, 'commonmark').html;
  assert.doesNotMatch(literal, /<table/); assert.match(literal, /\| :--- \| :----: \| ----: \|/);
});
for (const profile of ['commonmark','github']) {
  test(`${profile}: link and image destinations decode once, including reference definitions`, () => {
    const samples=[['/f&ouml;&ouml;','/föö'],['foo%20b&auml;','foo%20bä'],['&ngE;','≧̸'],
      ['a&#246;&#x1F34E;','aö🍎'],['a&#38;ouml;','a&ouml;'],['a&amp;ouml;','a&ouml;'],
      [String.raw`a\&ouml;`,'a&ouml;'],[String.raw`a\\&ouml;`,'a%5Cö'],['&ouml-&notValid;','&ouml-&notValid;'],
      ['x&#12345678;&#x1234567;','x&#12345678;&#x1234567;'],['&#0;&#xD800;&#1114112;','���'],
      ['a(b&ouml;)c','a(bö)c'],['<a b&ouml;>','a%20bö'],[String.raw`foo\bar`,'foo%5Cbar'],
      ['notes%2Fhi?tags[]=x','notes%2Fhi?tags%5B%5D=x'],['http://[::1]:8080/a[b]','http://[::1]:8080/a%5Bb%5D']];
    for (const [written,decoded] of samples) {
      for (const source of [`![Map](${written} "title")`, `![Map][ref]\n\n[ref]: ${written} "title"`])
        assert.deepEqual(parseDocument(source,profile).refs,[decoded],source);
      const attr=decoded.replaceAll('&','&amp;');
      for (const source of [`[word](${written} "title")`,`[word]\n\n[word]: ${written} "title"`])
        assert.equal(parseDocument(source,profile).html,`<p><a data-link="${attr}">word</a></p>\n`,source);
    }
    assert.equal(parseDocument('[word](/note?x=&quot;&amp;v=&lt;)',profile).html,'<p><a data-link="/note?x=%22&amp;v=%3C">word</a></p>\n');
    assert.equal(parseDocument('<https://example.org/raw&ouml;>',profile).html,'<p><a data-link="https://example.org/raw&amp;ouml;">https://example.org/raw&amp;ouml;</a></p>\n');
    assert.equal(parseDocument('`&ouml;`',profile).html,'<p><code>&amp;ouml;</code></p>\n');
  });
  test(`${profile}: a blocked image has one resource and a plain-text description`, () => {
    const source = '![A *word*, [B](note), ![C](inner.png), `&copy;` &copy; \\&copy;](map.png)';
    const label = 'A word, B, C, &amp;copy; © &amp;copy;';
    const {html,refs,math,mermaid} = parseDocument(source,profile);
    assert.deepEqual(refs,['map.png']); assert.deepEqual(math,[]); assert.deepEqual(mermaid,[]);
    assert.ok(html.includes(`alt="${label}"`)); assert.ok(html.includes(`Image blocked: ${label}.`));
    assert.doesNotMatch(html,/<a |\ssrc=/);
    for (const newline of [' \n ', '  \n  ', '\\\n '])
      assert.ok(parseDocument(`![a${newline}b&#10;c](map)`,profile).html.includes('alt="a b\nc"'));
  });
  test(`${profile}: HTML insertion preserves a literal ampersand entity and code inside an image label`, () => {
    const source = '[Report](notes?label=A&amp;amp;B&amp;chapter=2)\n\n![`<b>North</b>` and \\&copy;](map.png)';
    const parsed = parseDocument(source,profile);
    const [linkParagraph,imageParagraph] = parseFragment(parsed.html).childNodes.filter(n=>n.tagName==='p');
    const [link] = linkParagraph.childNodes, [image,note] = imageParagraph.childNodes[0].childNodes;
    const attrs = node => Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));
    assert.deepEqual(attrs(link),{'data-link':'notes?label=A&amp;B&chapter=2'});
    assert.deepEqual(attrs(image),{'data-resource':'0',alt:'<b>North</b> and &copy;'});
    assert.deepEqual(note.childNodes.map(n=>[n.nodeName,n.value]),[['#text','Image blocked: <b>North</b> and &copy;. Review its exact URL in Resources.']]);
    assert.deepEqual(parsed.refs,['map.png']);
  });
}
test('strong nesting follows each pinned profile without crossing other inline elements', () => {
  for (const [rows,profile,ids] of [[cm,'commonmark',[389,417,425,426,427,464,465,466,468]],
    [gfm,'github',[398,426,434,435,436,473,474,475,477,441]]])
    for(const i of ids) assert.equal(parseDocument(rows[i-1].markdown,profile).html,rows[i-1].html,`${profile} ${i}`);
});
test('the five pinned GitHub alerts keep their bodies; the same CommonMark bytes keep their markers', async () => {
  const source = await readFile(new URL('./fixtures/r5b-alerts.md', import.meta.url), 'utf8');
  assert.equal(sha(source), 'c300429920ff0a6ddc5b537d7a57d8f08eda57bd646f88c58b0b9696fd05f6f1');
  const upstream = await pinned('r5b-github-alerts.html', '623161c73e7a273bccb47ee06f5280ec44c46c03d56e872ad34c4770237915cd');
  const labels = ['Note', 'Tip', 'Important', 'Warning', 'Caution'];
  function titles(html) {
    return parseFragment(html).childNodes.filter(n => n.tagName === 'div').map(div => {
      const title = div.childNodes.find(n => n.tagName === 'p');
      assert.ok(title?.attrs.some(a => a.name === 'class' && a.value === 'markdown-alert-title'));
      return title.childNodes.filter(n => n.nodeName === '#text').map(n => n.value).join('');
    });
  }
  const github = parseDocument(source, 'github'), common = parseDocument(source, 'commonmark');
  assert.deepEqual(titles(upstream), labels);
  assert.deepEqual(titles(github.html), labels);
  assert.deepEqual(titles(common.html), []);
  // An HTML newline collapses to a space on screen. Compare the actual breaks.
  function literalMarkerBreaks(html) {
    return [...html.matchAll(/<blockquote>\s*<p>(\[![A-Z]+\])<br\s*\/?>/g)].map(m => m[1]);
  }
  assert.deepEqual(literalMarkerBreaks(upstream), ['[!WARNING]', '[!WEATHER]']);
  assert.deepEqual(literalMarkerBreaks(github.html), literalMarkerBreaks(upstream));
  assert.deepEqual(literalMarkerBreaks(common.html), []);
  assert.deepEqual([...common.html.matchAll(/<blockquote>\n<p>\[!(\w+)\]/g)].map(m => m[1]),
    ['NOTE', 'WARNING', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION', 'WEATHER']);
  for (const { html, refs } of [github, common]) {
    assert.match(html, /The ferry runs daily\.<\/p>\n<blockquote>\n<p>\[!WARNING\](?:<br>\s*|\n)The inner berth is closed\.<\/p>/);
    assert.match(html, /Pack a <strong>dry coat<\/strong>\./);
    assert.match(html, /Bring both items:<\/p>\n<ul>\n<li>A ticket<\/li>\n<li>A map<\/li>/);
    assert.match(html, /The &lt;b&gt;bell&lt;\/b&gt; rings at noon\./);
    assert.match(html, /Check the <a data-link="tide-table">tide table<\/a>/);
    assert.deepEqual(refs, ['gauge.png']); assert.doesNotMatch(html, / (?:src|href)=|<svg\b/);
    assert.match(html, /<blockquote>\n<p>\[!WEATHER\](?:<br>\s*|\n)Wind from the west/);
    assert.match(html, /<pre><code class="language-text">&gt; \[!TIP\]\n&gt; This is sample code\.\n<\/code><\/pre>/);
  }
});
test('only the standalone literal marker line gets a break in GitHub-style', () => {
  const lines = '> [!WEATHER]\n> **High tide**\n> at noon';
  assert.equal(parseDocument(lines, 'github').html, '<blockquote>\n<p>[!WEATHER]<br><strong>High tide</strong>\nat noon</p>\n</blockquote>\n');
  for (const markdown of ['> [!WEATHER] today\n> at noon', '> \\[!TIP]\n> at noon', '> normal\n> quote', '> `[!TIP]`\n> at noon']) {
    assert.doesNotMatch(parseDocument(markdown, 'github').html, /<br>|markdown-alert/);
  }
  assert.equal(parseDocument('> [!WEATHER]  \n> at noon', 'github').html.match(/<br>/g)?.length, 1);
});
test('an alert needs a standalone marker in a top-level quote and a body', () => {
  for (const quote of ['> [!TIP]', '> [!TIP] **same line**', '> before\n> [!TIP]\n> after',
    '> `[!TIP]`\n> after', '> *[!TIP]*\n> after', '> \\[!TIP]\n> after', '> [!TIP]\n> ---',
    '> [!TIP]\n> after\n\n[!tip]: destination', '- list\n  > [!TIP]\n  > after', '> outer\n>\n> > [!TIP]\n> > after']) {
    assert.doesNotMatch(parseDocument(quote, 'github').html, /class="markdown-alert/, quote);
  }
  for (const start of ['> [!tIp]\n> ', '> [!TIP]  \n> ', '> [!TIP]\n>\n> ']) {
    const { html } = parseDocument(start + '**read this**', 'github');
    assert.match(html, /markdown-alert-title">Tip<\/p>\n<p><strong>read this<\/strong><\/p>/);
  }
  const { html } = parseDocument('> [!NOTE]\n> - one\n> - two', 'github');
  assert.match(html, /markdown-alert-title">Note<\/p>\n<ul>\n<li>one<\/li>\n<li>two<\/li>/);
});
test('alert bodies use the existing footnote, math and diagram renderers exactly once', () => {
  const source = '> [!NOTE]\n> $x$ and a note[^a].\n>\n> ```mermaid\n> graph TD; A-->B\n> ```\n\n[^a]: A short note.\n';
  const github = parseDocument(source, 'github'), plain = parseDocument(source, 'commonmark');
  assert.match(github.html, /markdown-alert-title">Note<\/p>/);
  assert.equal(github.html.match(/aria-label="Back to reference 1"/g)?.length, 1);
  assert.deepEqual(github.math, [{ source:'x', display:false }]); assert.deepEqual(github.mermaid, ['graph TD; A-->B']);
  assert.deepEqual(plain.math, []); assert.deepEqual(plain.mermaid, []);
  assert.doesNotMatch(plain.html, /markdown-alert|data-footnote|data-mermaid|data-math/);
});
test('the pinned list footnote has a note and return link only in GitHub-style', async () => {
  const source = await readFile(new URL('./fixtures/r5b-footnote.md', import.meta.url), 'utf8');
  assert.equal(sha(source), 'f7e7794ecf6b7c89721b7f3fafaf4c9a8116bcb4c05f2855182f740d33258c4d');
  const upstream = await pinned('r5b-github-footnote.html', '7ef977019db99fc6f58289739f9d49a240eb5593df5fef05194cec42bec30ed6');
  const [, noteID, refID] = upstream.match(/<li>Check the harbor<sup><a href="#([^"]+)" id="([^"]+)"[^>]*>1<\/a>/);
  assert.ok(upstream.includes(`<li id="${noteID}">\n<p>The tide turns at noon.`));
  assert.ok(upstream.includes(`href="#${refID}" data-footnote-backref="" aria-label="Back to reference 1"`));
  const rich = parseDocument(source, 'github'), plain = parseDocument(source, 'commonmark');
  assert.match(rich.html, /<li>Check the harbor<sup><a [^>]+>1<\/a><\/sup>\.<\/li>/);
  assert.match(rich.html, /<ol><li [^>]+><p>The tide turns at noon\./);
  assert.match(rich.html, /aria-label="Back to reference 1">↩<\/a>/);
  assert.match(plain.html, /<li>Check the harbor\[\^tide\]\.<\/li>/);
  assert.match(plain.html, /<p>\[\^tide\]: The tide turns at noon\./);
  assert.doesNotMatch(plain.html, /<sup>|<section|Back to reference/);
  for (const {html, refs} of [rich, plain]) {
    assert.match(html, /&lt;b&gt;bell&lt;\/b&gt;/); assert.match(html, /<a data-link="tide-table">tide table<\/a>/);
    assert.deepEqual(refs, ['gauge.png']); assert.doesNotMatch(html, / (?:href|src)=/);
  }
  // A one-word definition, unlike our fixture, is an ordinary CommonMark link definition.
  assert.equal(parseDocument('- Call[^a]\n\n[^a]: harbor', 'commonmark').html, '<ul>\n<li>Call<a data-link="harbor">^a</a></li>\n</ul>\n');
});
test('footnotes number visible calls in reading order and point each backlink to its own occurrence', () => {
  const {html, refs} = parseDocument('- First[^b], then[^a].\n- Again[^B].\n\n[^a]: East.\n[^b]: West.\n[^unused]: ![Unused](skip.png)', 'github');
  assert.deepEqual([...html.matchAll(/<sup><a data-footnote="([^"]+)" data-link="([^"]+)"[^>]*>(\d+)<\/a>/g)].map(m => m.slice(1)),
    [['1:1','#fn:1','1'],['2:1','#fn:2','2'],['1:2','#fn:1','1']]);
  assert.deepEqual([...html.matchAll(/data-link="(#fn:[^"]+)" aria-label="Back to reference ([^"]+)"/g)].map(m => m.slice(1)),
    [['#fn:1:1','1'],['#fn:1:2','1-2'],['#fn:2:1','2']]);
  assert.ok(html.indexOf('West.') < html.indexOf('East.')); assert.deepEqual(refs, []);
  assert.doesNotMatch(parseDocument('Again[^b].', 'github').html, /<sup>|<section/);
});
test('footnotes do not consume code, escapes, link or image labels, or incomplete definitions', () => {
  const source = '`[^a]` \\[^a] [^missing] [^a](port) [read [^a]](log) ![Map [^a]](map.png)\n\n```md\n[^a]\n[^b]: example\n```\n\n[^a]: Not used.';
  const {html, refs} = parseDocument(source, 'github');
  assert.doesNotMatch(html, /<sup>|<section/); assert.deepEqual(refs, ['map.png']);
  assert.match(html, /<a data-link="port">\^a<\/a>/); assert.match(html, /alt="Map \[\^a\]"/);
  assert.match(html, /\[\^b\]: example/);
  for (const def of ['[^a]:', '[^a]: several words\n    and another line']) {
    const {html} = parseDocument(`- Note[^a].\n\n${def}`, 'github');
    assert.doesNotMatch(html, /<sup>|<section/); assert.ok(html.includes('[^a]'));
  }
  const safe = parseDocument('Call[^a].\n\n[^a]: <sup>text</sup> and <section>words</section>.', 'github');
  assert.match(safe.html, /&lt;sup&gt;text&lt;\/sup&gt; and &lt;section&gt;words&lt;\/section&gt;/);
});
test('extra footnote calls stay readable at the document limit', () => {
  const {html} = parseDocument('[^a] '.repeat(129) + '\n\n[^a]: The tide.', 'github');
  assert.equal(html.match(/aria-label="Footnote 1"/g)?.length, 128);
  assert.equal(html.match(/aria-label="Back to reference /g)?.length, 128); assert.match(html, /\[\^a\]/);
});
test('inline, backtick-delimited, display and fenced math are profile-gated', () => {
  const source = 'Inline $x^2$ and $`a_b`$.\n\n$$\n\\frac{1}{2}\n$$\n\n```math\n\\sqrt{x}\n```\n';
  assert.deepEqual(parseDocument(source, 'commonmark').math, []);
  assert.deepEqual(parseDocument(source, 'github').math, [
    { source: 'x^2', display: false }, { source: 'a_b', display: false },
    { source: '\\frac{1}{2}', display: true }, { source: '\\sqrt{x}', display: true }
  ]);
  assert.equal(parseDocument('$x$', 'github').html, '<p><span class="math" data-math="0"><code>x</code></span></p>\n');
});
test('math obeys list and quote nesting without preprocessing code', () => {
  assert.deepEqual(parseDocument('> $$\n> x\n> $$\n\n- $y$\n\n    $z$\n', 'github').math.map(x => x.source), ['x','y','z']);
  assert.deepEqual(parseDocument('    $x$\n\n```math-not-real\n$x$\n```\n\n`$y$`\n', 'github').math, []);
});
test('malformed or unmatched delimiters remain visible', () => {
  const parsed = parseDocument('Bad $x and $$\n\n$$\nunclosed\n', 'github');
  assert.deepEqual(parsed.math, []);
  assert.match(parsed.html, /unclosed/);
});
test('Markdown parsing collects Mermaid as inert escaped source for the isolated worker', () => {
  const source = '```mermaid\n%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\nA[<img src="https://example.org/leak">] --> B\n```\n';
  assert.match(parseDocument(source, 'github').html, /data-mermaid="0"/);
  assert.equal(parseDocument(source, 'github').mermaid.length, 1);
  assert.deepEqual(parseDocument(source, 'commonmark').mermaid, []);
  assert.match(parseDocument(source, 'github').html, /&lt;img/);
  assert.deepEqual(parseDocument(source, 'github').refs, []);
  assert.match(parseDocument(source, 'commonmark').html, /^<pre><code class="language-mermaid">/);
});
test('math and resource count/source limits preserve visible fallback', () => {
  const parsed = parseDocument(Array.from({ length: 129 }, () => '$x$').join(' '), 'github');
  assert.equal(parsed.math.length, 128);
  assert.match(parsed.html, /Math limit exceeded/);
  assert.equal(parseDocument('$'+'x'.repeat(8193)+'$', 'github').math.length, 0);
  const images = parseDocument('![a](x.png) '.repeat(129), 'github');
  assert.equal(images.refs.length, 128);
  assert.match(images.html, /Image reference limit exceeded/);
});
test('MathJax produces semantic MathML using only bundled packages', () => {
  const results = renderMath([{ source: '\\frac{1}{2}+\\sqrt{x}', display: true }]);
  assert.equal(results[0].kind, 'mathml');
  assert.match(results[0].value, /<mfrac/); assert.match(results[0].value, /<msqrt/);
  assert.match(results[0].value, /display="block"/);
});
test('macros work inside a document and cannot cross document/revision boundaries', () => {
  const results = renderMath([{ source: '\\def\\myvalue{42}\\myvalue', display: false }, { source: '\\myvalue', display: false }]);
  assert.equal(results[0].kind, 'mathml'); assert.equal(results[1].kind, 'mathml');
  assert.match(results[1].value, />42</);
  assert.equal(renderMath([{ source: '\\myvalue', display: false }])[0].kind, 'error');
});
test('malformed math, expansion abuse, URLs, includes and document-selected packages fail closed', () => {
  for (const source of ['\\frac{', '\\def\\x{\\x}\\x', '\\require{html}', '\\href{https://example.org/leak}{x}', '\\includegraphics{https://example.org/a.png}', '\\htmlStyle{background:url(https://example.org/leak)}{x}', '\\input{file:///private}']) {
    assert.equal(renderMath([{ source, display: true }])[0].kind, 'error', source);
  }
  assert.equal(renderMath([{ source: 'x+1', display: false }])[0].kind, 'mathml');
});
