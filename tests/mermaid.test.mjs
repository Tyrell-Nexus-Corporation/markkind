// Original small fixtures check the pinned worker API, not complete Mermaid conformance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { preprocess } from '@mermaid-js/core/preprocess';
import { parseTreemap } from '@mermaid-js/diagram-treemap/language';
import { parseKanban } from '@mermaid-js/diagram-kanban/language';
import { parseBlock } from '@mermaid-js/diagram-block/language';
import { parseXyChart } from '@mermaid-js/diagram-xychart/language';
import { parseFlowchart } from '@mermaid-js/diagram-flowchart/language';
const bundle = await build({ stdin: { contents: "export {parseDocument} from './src/markdown'; export {renderMermaid} from './src/mermaid'; export {isMermaidResults} from './src/diagram-policy'; export {diagramSource} from './src/diagram-source'; export {xyBaseline} from './src/xy-bars';", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'browser' });
const { parseDocument, renderMermaid, isMermaidResults, diagramSource, xyBaseline } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('Mermaid sizing belongs to the renderer, never a worker display hint', async()=>{
  const svg={kind:'svg',light:'<svg/>',dark:'<svg/>'};
  assert.equal(isMermaidResults([svg]),true);
  for(const naturalSize of [true,false,0,1,'true','width:9000px',null,undefined,{},[],{url:'https://example.invalid'}])assert.equal(isMermaidResults([{...svg,naturalSize}]),false);
  for(const extra of [{key:[{kind:'leaf',depth:0,label:'One',value:1}]},{repetitionKey:[{rule:'r',expression:'2"x"',min:'2',max:'2'}]},{style:'width:9000px'}])assert.equal(isMermaidResults([{...svg,naturalSize:true,...extra}]),false);
  for(const source of ['sequenceDiagram\nA->>B: Plain width="9000"','sequenceDiagram\nbox transparent Clear\nparticipant A\nparticipant B\nend\nA->>B: Plain message','flowchart LR\nA-->B']){
    const [result]=await renderMermaid([source]);assert.equal(result.kind,'svg');assert.equal(Object.hasOwn(result,'naturalSize'),false);
  }
  for(const source of ['sequenceDiagram\nrect rgb(200,200,200)\nA->>B: Readable message\nend','sequenceDiagram\nbox Aqua Group\nparticipant A\nparticipant B\nend\nA->>B: Readable message']){
    const [result]=await renderMermaid([source]);assert.equal(result.kind,'svg');assert.equal(Object.hasOwn(result,'naturalSize'),false);assert.equal(isMermaidResults([result]),true);
  }
});
const fixtures = JSON.parse(await readFile(new URL('./fixtures/mermaid.json', import.meta.url), 'utf8'));
test('XY baseline is pinned and rejects missing or ambiguous axes and plots', async () => {
  const source=await readFile('node_modules/@mermaid-js/diagram-xychart/dist/layout/layout.js','utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),'6e8e62c16a23b147281a43b9dde6c519f411626efa67f7ce2d3fba7e1457c81c');
  const input='xychart\ny-axis 0 --> 20\nbar [10,20]',align=xyBaseline(input);
  const [result]=await renderMermaid([input]);assert.equal(result.kind,'svg');
  assert.throws(()=>align(result.light.replace('left-axis','missing-axis')),/Missing bar axis/);
  assert.throws(()=>align(result.light.replace('>20</text>','>0</text>')),/Ambiguous bar baseline/);
  assert.throws(()=>align(result.light.replace('bar-plot-','missing-')),/Missing bar plot/);
  assert.equal(await readFile('node_modules/@mermaid-js/diagram-xychart/dist/layout/layout.js','utf8'),source);
});
for (const fixture of fixtures) test(`Mermaid renders ${fixture.name} in both fixed palettes without a DOM`, async () => {
  const results = await renderMermaid([fixture.source]);
  assert.equal(results[0].kind, 'svg');
  assert.match(results[0].light, /^<svg /); assert.match(results[0].dark, /^<svg /);
  assert.notEqual(results[0].light, results[0].dark);
  assert.equal(isMermaidResults(results), true);
});
test('render adaptations apply once and leave the Markdown source intact',()=>{
  for(const [kind,source] of [['kanban','kanban\n  a[Cards]\n    b(-Other-)'],['block','block\ncolumns 3\na:2 --> b'],['xychart','xychart\nbar [10,20]']]){
    const adapted=diagramSource(kind,source);assert.notEqual(adapted,source);
    assert.equal(diagramSource(kind,adapted),adapted);
    assert.deepEqual(parseDocument('```mermaid\n'+source+'\n```','github').mermaid,[source]);
  }
});
test('Kanban closers preserve authored labels and internal or quoted hyphens', async()=>{
  const source='kanban\n  column[Cards]\n    a(-Other-)\n    b("Kept-")\n    c[In-between]\n    d(-A--B-)';
  const original=parseKanban(source);
  assert.equal(original.model.items[1].label,'Other-');
  const parsed=parseKanban(diagramSource('kanban',source));assert.deepEqual(parsed.diagnostics,[]);
  assert.deepEqual(parsed.model.items.map(i=>i.label),['Cards','Other','Kept-','In-between','A--B']);
  assert.equal((await renderMermaid([source]))[0].kind,'svg');
  assert.equal((await renderMermaid(['kanban\n  a(-Unclosed']))[0].kind,'error');
});
test('Flowchart keeps mixed and start-only heads without inventing extra link length',async()=>{
  const original=parseFlowchart('flowchart LR\na o--> b');
  assert.equal(original.model.edges[0].type,'arrow_point');
  for(const [link,type,stroke,length] of [
    ['o-->','arrow_circle:arrow_point','normal',1],['x-->','arrow_cross:arrow_point','normal',1],['<--x','arrow_point:arrow_cross','normal',1],
    ['o---','arrow_circle:arrow_open','normal',1],['<-->','double_arrow_point','normal',1],['o--o','double_arrow_circle','normal',1],['x--x','double_arrow_cross','normal',1],
    ['o==>','arrow_circle:arrow_point','thick',1],['x-.->','arrow_cross:arrow_point','dotted',1],['o--->','arrow_circle:arrow_point','normal',2],
    ['o-- message -->','arrow_circle:arrow_point','normal',1],['<-- message --x','arrow_point:arrow_cross','normal',1]
  ]){
    const source='flowchart LR\na[Alpha] '+link+' b[Beta]',parsed=parseFlowchart(source);assert.deepEqual(parsed.diagnostics,[],link);
    const edge=parsed.model.edges[0];assert.deepEqual([edge.type,edge.stroke,edge.length],[type,stroke,length],link);
    assert.equal((await renderMermaid([source]))[0].kind,'svg',link);
  }
});
test('block spans survive edges in composite headers and ordinary chains without changing bounds', async()=>{
  for(const composite of [false,true]){
    const source='block-beta\ncolumns 3\n'+(composite?'block:g["Group"]:2 --> peer["Peer"]\nchild["Child"]\nend':'g["Group"]:2 --> peer["Peer"]')+'\ng:1';
    const original=parseBlock(source);
    assert.equal(original.model.blocks[0].span,1);
    const parsed=parseBlock(diagramSource('block',source));assert.deepEqual(parsed.diagnostics,[]);
    assert.equal(parsed.model.blocks[0].span,2);assert.equal(parsed.model.blocks[1].span,1);
    assert.deepEqual(parsed.model.edges.map(e=>[e.start,e.end]),[['g','peer']]);
    assert.equal((await renderMermaid([source]))[0].kind,'svg');
  }
  assert.equal((await renderMermaid(['block-beta\ncolumns 3\na:999999 --> b']))[0].kind,'error');
});
test('XY automatic bar ranges include zero without changing explicit ranges or line-only charts', async()=>{
  for(const orientation of ['',' horizontal'])for(const [values,range] of [[[10,30,20],[0,30]],[[-10,-30,-20],[-30,0]],[[-10,30,20],[-10,30]],[[5,5,5],[0,5]],[[0,0,0],[0,1]]]){
    const source=`xychart${orientation}\nx-axis [First, Middle, Last]\nbar [${values}]`;
    assert.equal(parseXyChart(source).model.yAxis.explicit,false);
    const model=parseXyChart(diagramSource('xychart',source)).model;assert.deepEqual([model.yAxis.min,model.yAxis.max],range);assert.equal(model.yAxis.explicit,true);
    assert.equal((await renderMermaid([source]))[0].kind,'svg',source);
  }
  for(const plots of ['line [40,50,60]\nbar [10,30,20]','bar [10,30,20]\nline [40,50,60]']){
    const m=parseXyChart(diagramSource('xychart','xychart\n'+plots)).model;assert.deepEqual([m.yAxis.min,m.yAxis.max],[0,60]);
  }
  for(const source of ['xychart\nline [10,30,20]','xychart\ny-axis 10 --> 30\nbar [10,30,20]']){
    assert.equal(diagramSource('xychart',source),source);
    assert.deepEqual(parseXyChart(diagramSource('xychart',source)).model.yAxis,parseXyChart(source).model.yAxis);
  }
});
test('Mermaid fences are profile-gated, nested, escaped and bounded', () => {
  const source = '> ```mermaid\n> flowchart LR\n> A[<b>safe</b>] --> B\n> ```\n';
  const parsed = parseDocument(source, 'github');
  assert.deepEqual(parsed.mermaid, ['flowchart LR\nA[<b>safe</b>] --> B']);
  assert.match(parsed.html, /&lt;b&gt;safe&lt;\/b&gt;/);
  assert.deepEqual(parseDocument(source, 'commonmark').mermaid, []);
  assert.deepEqual(parseDocument('    ```mermaid\n    flowchart LR\n    A-->B\n    ```\n', 'github').mermaid, []);
  const many = parseDocument('```mermaid\nflowchart LR\nA-->B\n```\n\n'.repeat(17), 'github');
  assert.equal(many.mermaid.length, 16); assert.match(many.html, /Mermaid limit exceeded/);
  const long = parseDocument('```mermaid\n' + 'x'.repeat(8193) + '\n```\n', 'github');
  assert.deepEqual(long.mermaid, []); assert.match(long.html, /Source retained/);
});
test('Mermaid configuration, resources and invalid syntax fail closed', async () => {
  const sources = [
    '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\nA-->B',
    '---\nconfig:\n  theme: dark\n---\nflowchart LR\nA-->B',
    'flowchart LR\nA-->B\nclick A "https://example.test/leak"',
    'flowchart LR\nA@{img: "https://example.test/image.png"}',
    'flowchart LR\nA-->B\nstyle A fill:url(https://example.test/style)',
    '!include https://example.test/include',
    'mindmap\n  root((Broken',
    'flowchart LR\nA-->',
    'flowchart LR\n' + Array.from({ length: 257 }, (_, i) => `A${i}-->A${i+1}`).join('\n')
  ];
  let requests = 0;
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => { requests++; throw new Error('No network is allowed'); };
  try {
    const results = await renderMermaid(sources);
    for (const [index, result] of results.entries()) assert.equal(result.kind, 'error', sources[index]);
    assert.equal(requests, 0);
    assert.equal((await renderMermaid(['flowchart LR\nA-->B']))[0].kind, 'svg');
  } finally { globalThis.fetch = fetch; }
});
test('every upstream front-matter fence whitespace form is rejected before settings apply', async()=>{
  for(const newline of ['\n','\r\n','\r'])for(const trailing of ['',' ','\t','\u00a0','\u2028','\ufeff'])for(const indent of ['','  ']){
    const source=indent+'---'+trailing+newline+indent+'config:'+newline+indent+'  theme: forest'+newline+indent+'---'+newline+'flowchart LR'+newline+'A[Alpha]-->B[Beta]';
    assert.ok(preprocess(source).frontMatter,JSON.stringify({newline,trailing,indent}));
    const [result]=await renderMermaid([source]);assert.equal(result.kind,'error');assert.match(result.message,/configuration directives and front matter are disabled/);
    if(newline==='\n'&&!indent)assert.equal(parseDocument('```mermaid\n'+source+'\n```\n','github').mermaid[0],source);
  }
  const [control]=await renderMermaid(['flowchart LR\nA["--- ordinary label"] --> B[Safe]']);
  assert.equal(control.kind,'svg');assert.notEqual(control.light,control.dark);
});
test('documented nonvisual warnings remain visible beside rendering, while dropped data still fails', async()=>{
  const [state]=await renderMermaid(['stateDiagram-v2\nA --> B\nstate Hidden\nscale 100 width\nnote "Floating text" as Floating']);
  assert.equal(state.kind,'svg');assert.ok(isMermaidResults([state]));
  for(const note of ['scale statement has no effect','Declared-only states are not drawn','Floating notes are not drawn'])assert.ok(state.notice.includes(note));
  const [treemap]=await renderMermaid(['treemap\n"Root"\n  "Legacy": 1_000\n  "Plain": 2']);
  assert.equal(treemap.kind,'svg');assert.match(treemap.notice,/1_000 becomes 1/);assert.ok(isMermaidResults([treemap]));
  for(const source of ['treemap\n"Root"\n  "Lost": .\n  "Valid": 2','treemap\n"Root"\n  "Lost": _\n  "Valid": 2','pie\n"Lost": -1\n"Valid": 2','xychart\nx-axis [A,B,C]\nbar [1,2]'])assert.equal((await renderMermaid([source]))[0].kind,'error',source);
});
test('treemap values cannot disappear through zero conversion or overflow without a warning',async()=>{
  const source=value=>'treemap\n"Root"\n  "Lost": '+value+'\n  "Valid": 2';
  const huge='9'.repeat(400),underflow='0.'+'0'.repeat(400)+'1',finite='9'.repeat(308);
  for(const value of [huge,underflow])assert.deepEqual(parseTreemap(source(value)).diagnostics,[],'The numeric guard must not depend on upstream warnings');
  assert.ok(Number.isFinite(Number(finite)));assert.ok(!Number.isFinite(Number(finite)*2));
  const bad=[...['0_5','0.0.5','0_0','0..0',huge,underflow].map(source),
    'treemap\n"Root"\n  "First": '+finite+'\n  "Second": '+finite,
    'treemap\n"Root"\n  "Legacy": 1_000\n  "Lost": 0_5\n  "Valid": 2'];
  for(const text of bad){const [result]=await renderMermaid([text]);assert.equal(result.kind,'error',text);assert.match(result.message,/Source retained/);}
  for(const value of ['0','0.0','.0','0,','0,000']){
    const [result]=await renderMermaid([source(value)]);assert.equal(result.kind,'svg',value);assert.equal(result.notice,undefined);
  }
  const [mixed]=await renderMermaid(['treemap\n"Root"\n  "Zero": 0\n  "Legacy": 1_000\n  "Valid": 2']);
  assert.equal(mixed.kind,'svg');assert.match(mixed.notice,/legacy conversion/);
});
test('optional Mermaid notices are bounded, textual and charged to retained output',()=>{
  const svg={kind:'svg',light:'<svg/>',dark:'<svg/>'};
  for(const notice of ['',null,undefined,{},[],7,'x'.repeat(257)])assert.equal(isMermaidResults([{...svg,notice}]),false);
  assert.equal(isMermaidResults([{...svg,notice:'<img src="https://example.invalid">'}]),true,'The presentation must insert even hostile notice text as text, not markup');
  assert.equal(isMermaidResults([{...svg,notice:'x'.repeat(256)}]),true);
  assert.equal(isMermaidResults([{...svg,notice:'Notice',extra:'hidden'}]),false);
  const full=Array.from({length:4},()=>({kind:'svg',light:'x'.repeat(65536),dark:'x'.repeat(65536)}));
  assert.equal(isMermaidResults(full),true);full[0].notice='x';assert.equal(isMermaidResults(full),false);
});
test('Mermaid variants and transport limits reject malformed and excessive output', () => {
  assert.equal(isMermaidResults([]), true);
  assert.equal(isMermaidResults([{ kind: 'error', message: 'Source retained.' }]), true);
  for (const value of [null, {}, [{ kind: 'svg', light: '<svg/>', dark: 2 }], [{ kind: 'unknown' }], [{ kind: 'error', message: 'x'.repeat(257) }], Array(17).fill({kind: 'error', message: 'x'}), [{ kind: 'svg', light: 'x'.repeat(65537), dark: '' }], Array(5).fill({kind: 'svg', light: 'x'.repeat(65536), dark: 'x'.repeat(65536)})]) assert.equal(isMermaidResults(value), false);
});

test('treemap keys preserve repeated names, nesting, zero and converted values',async()=>{
  const source='treemap\n"Root"\n  "Same": 2\n  "Nested"\n    "Same": 0\n    "Legacy": 1_000\n  "Decimal": 2.5';
  const [r]=await renderMermaid([source]);assert.equal(r.kind,'svg');
  assert.deepEqual(r.key,[
    {kind:'section',depth:0,label:'Root',value:5.5},
    {kind:'leaf',depth:1,label:'Same',value:2},
    {kind:'section',depth:1,label:'Nested',value:1},
    {kind:'leaf',depth:2,label:'Same',value:0},
    {kind:'leaf',depth:2,label:'Legacy',value:1},
    {kind:'leaf',depth:1,label:'Decimal',value:2.5}
  ]);
  assert.match(r.notice,/legacy conversion/);assert.ok(isMermaidResults([r]));
  assert.equal((await renderMermaid(['flowchart LR\nA-->B']))[0].key,undefined);
});
test('treemap key reply boundary rejects malformed, deep, sparse, extra and oversized data',()=>{
  const leaf={kind:'leaf',depth:0,label:'<img src="https://example.invalid">',value:2},svg={kind:'svg',light:'<svg/>',dark:'<svg/>'};
  assert.equal(isMermaidResults([{...svg,key:[leaf]}]),true,'Labels remain text at insertion');
  const bad=[undefined,null,{},[],Array(1),Object.assign([leaf],{extra:'retention'}),[null],[{...leaf,kind:'unknown'}],[{...leaf,depth:-1}],[{...leaf,depth:.5}],[{...leaf,depth:1}],[{...leaf,value:Infinity}],[{...leaf,value:NaN}],[{...leaf,value:-1}],[{...leaf,label:9}],[{...leaf,url:'https://example.invalid'}],Array(257).fill(leaf),[leaf,{...leaf,depth:1}],Array.from({length:18},(_,depth)=>({...leaf,kind:'section',depth})),[{...leaf,label:'x'.repeat(16384)}],[{...leaf,label:'\u0000'.repeat(3000)}]];
  for(const key of bad)assert.equal(isMermaidResults([{...svg,key}]),false,JSON.stringify(key));
  const bounded={...leaf,label:''};bounded.label='x'.repeat(16384-JSON.stringify([bounded]).length);
  assert.equal(JSON.stringify([bounded]).length,16384);assert.equal(isMermaidResults([{...svg,key:[bounded]}]),true);
  bounded.label+='x';assert.equal(isMermaidResults([{...svg,key:[bounded]}]),false);
  const full=Array.from({length:4},()=>({kind:'svg',light:'x'.repeat(65536),dark:'x'.repeat(65536)}));assert.equal(isMermaidResults(full),true);
  full[0].key=[leaf];assert.equal(isMermaidResults(full),false);
});
