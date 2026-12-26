// Exact pinned registry coverage and worker-only corpus. Installed tests own SVG/pixel acceptance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { decodeHTML } from 'entities';
import { FIRST_PARTY } from '../node_modules/mermaid/dist/generated/registry.gen.js';
import { createMermaid } from '../node_modules/mermaid/dist/index.js';
import { pinned, runtimeEngine, inventory, syntax, safeSyntax, policySyntax, syntaxContract, featureCoverage, stressCases, fence, selectRequiredCases } from './mermaid-qualification-cases.mjs';
import { upstreamCases, upstreamVariants } from './mermaid-upstream-cases.mjs';
import { createMermaid as createSlim } from 'mermaid/slim';
import { gantt } from '@mermaid-js/diagram-gantt';
import { parseGantt } from '@mermaid-js/diagram-gantt/language';
import { parseSequence } from '@mermaid-js/diagram-sequence/language';
import { parseClass } from '@mermaid-js/diagram-class/language';
import { parseState } from '@mermaid-js/diagram-state/language';
import { parseEr } from '@mermaid-js/diagram-er/language';
import { parsePie } from '@mermaid-js/diagram-pie/language';
const bundle = await build({ stdin: { contents: "export {renderMermaid} from './src/mermaid'; export * from './src/diagram-policy'; export {parseDocument} from './src/markdown';", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'browser' });
const { renderMermaid, isMermaidResults, parseDocument } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('qualification inventory matches all pinned family IDs, detection entries and explicit aliases', async () => {
  assert.equal(createHash('sha256').update(await readFile('node_modules/mermaid/dist/generated/registry.gen.js')).digest('hex'), runtimeEngine.registrySHA256);
  const additions=['c4beta','json','yaml','zenuml'];
  assert.deepEqual(FIRST_PARTY.filter(e=>additions.includes(e.type)).map(e=>[e.id,e.type]),[['c4','c4beta'],['json','json'],['json','yaml'],['zenuml','zenuml']]);
  const required=FIRST_PARTY.filter(e=>!additions.includes(e.type));
  assert.equal(new Set(required.map(e=>e.id)).size,32);
  assert.equal(required.length,37);
  assert.ok(inventory.length>=55,'The original aliases cannot be removed');
  assert.equal(new Set(inventory.map(c=>c.id)).size,inventory.length);
  assert.deepEqual([...new Set(inventory.map(c=>c.family))].sort(),[...new Set(required.map(e=>e.id))].sort());
  assert.deepEqual([...new Set(inventory.map(c=>c.detection))].sort(),required.map(e=>e.type).sort());
  assert.ok(inventory.every(c=>c.expected==='rendered'),'All first-party aliases require rendering, regardless of bundled plugins');
  const pkg=JSON.parse(await readFile('node_modules/mermaid/package.json','utf8'));
  assert.equal(pkg.version,runtimeEngine.version);
  assert.equal(Object.keys(pkg.dependencies).filter(k=>k.startsWith('@mermaid-js/diagram-')).length,34);
  const direct=JSON.parse(await readFile('package.json','utf8')).dependencies;
  assert.equal(Object.keys(direct).filter(k=>k.startsWith('@mermaid-js/diagram-')).length,32);
  for(const c of inventory){
    const detected=FIRST_PARTY.find(e=>e.pattern.test(c.source));
    assert.equal(detected?.type,c.detection,c.id);assert.equal(detected.id,c.family,c.id);
    assert.ok(c.source.length<8192);assert.equal(c.expected,'rendered');
  }
});
test('qualification filters require real exact IDs rather than passing empty selections',()=>{
  assert.throws(()=>selectRequiredCases(syntax,['xy-auto']),/Unknown Mermaid case IDs/);
  assert.throws(()=>selectRequiredCases(upstreamVariants,['front-matter-trailing-space']),/Unknown Mermaid case IDs/);
  assert.throws(()=>selectRequiredCases([],['xy-auto-positive']),/Unknown Mermaid case IDs/);
  assert.throws(()=>selectRequiredCases(syntax,['xy-auto-positive','xy-auto-positive']),/Duplicate/);
  assert.deepEqual(selectRequiredCases(syntax,['xy-auto-positive']).map(c=>c.id),['xy-auto-positive']);
  assert.equal(selectRequiredCases(syntax,[]).length,syntax.length);
});
test('exact-tag syntax evidence and its attribution remain unmodified',async()=>{
  const base='tests/fixtures/upstream/mermaid-13.0.0-alpha.3/';
  const provenance=JSON.parse(await readFile(base+'provenance.json','utf8'));
  assert.equal(provenance.commit,pinned.commit);assert.equal(provenance.license,'MIT');
  for(const f of provenance.files)assert.equal(createHash('sha256').update(await readFile(base+f.path)).digest('hex'),f.sha256,f.path);
  for(const c of inventory)assert.ok(provenance.files.some(f=>f.path===c.reference),c.id);
  const flow=await readFile(base+'v13/docs/syntax/flowchart.md','utf8');
  assert.ok(flow.includes('swimlane-beta')&&flow.includes('flowchart-elk'));
  for(const [doc,keywords] of [['treemap',['treemap','treemap-beta']],['gitgraph',['gitGraph','gitGraph:','gitGraph TB:']],['radar',['radar-beta','radar-beta:','radar-beta :']],['cynefin',['cynefin-beta','cynefin-beta:']]]){
    const text=await readFile(base+'v13/docs/syntax/'+doc+'.md','utf8');
    for(const keyword of keywords){assert.ok(text.includes('`'+keyword+'`'),doc+' documents '+keyword);assert.ok(inventory.some(c=>c.keyword===keyword),keyword);}
  }
});
// Full upstream loaders are used ONLY here to prove unsupported fixtures are valid inputs.
// The application build guard forbids this registry and every unapproved plugin in archives.
const upstream=createMermaid();upstream.initialize({discovery:false,securityLevel:'strict'});
for(const c of inventory)test(`inventory ${c.id}: valid upstream syntax and ${c.expected} in fixed worker`,async()=>{
  const parsed=await upstream.parse(c.source);assert.equal(parsed.diagramType,c.detection);
  const [result]=await renderMermaid([c.source]);assert.equal(result.kind,c.expected==='rendered'?'svg':'error');
  assert.ok(isMermaidResults([result]));
  if(result.kind==='error')assert.match(result.message,/Source retained/);
  assert.deepEqual(parseDocument(fence(c.source),'github').mermaid,[c.source]);
  assert.deepEqual(parseDocument(fence(c.source),'technical').mermaid,[c.source]);
  assert.deepEqual(parseDocument(fence(c.source),'commonmark').mermaid,[]);
});
test('all tagged grammar rules have positive fixtures except explicit resource and callback forms',()=>{
  const policyOnly=new Set(['flowchart:Click','agentflow:Click','class:Click','gantt:Click','state:Click','sequence:Links','sequence:Link','sequence:Properties','sequence:Details']);
  for(const row of featureCoverage())assert.ok(row.fixtures.length||(policyOnly.has(row.id)&&row.negativeControls.length),'Uncovered required grammar rule '+row.id);
  for(const c of [...safeSyntax,...policySyntax])for(const rule of c.features)assert.ok(syntaxContract.some(r=>r.reference===c.reference&&r.rule===rule),c.id+' invents grammar rule '+rule);
  assert.equal(new Set(safeSyntax.map(c=>c.id)).size,safeSyntax.length);
  assert.ok(safeSyntax.every(c=>c.expected==='rendered'));
});
test('rendered chart fixtures carry explicit semantic contracts',()=>{
  const required={pie:['slices','showData'],xychart:['categories','range','title'],quadrantChart:['axes'],journey:['tasks'],radar:['axes','curves','graticule','ticks','min','max','showLegend'],eventmodeling:['eventFrames'],info:['version'],gantt:['tasks']};
  for(const c of [...inventory,...syntax,...upstreamCases,...upstreamVariants,...policySyntax].filter(c=>c.expected==='rendered'&&!c.markerStyle)){
    for(const key of required[c.family]??[])assert.ok(Object.hasOwn(c,key),c.id+' lacks semantic expectation '+key);
  }
});
for(const c of syntax)test(`syntax ${c.id}`,async()=>{
  const [r]=await renderMermaid([c.source]);assert.ok(isMermaidResults([r]));
  if(c.expected==='rendered')assert.equal(r.kind,'svg');
  if(r.kind==='svg'){
    if(c.keyRows)assert.deepEqual(r.key,c.keyRows,'Every treemap row, name, hierarchy and value is retained');
    const visible=decodeHTML(r.light.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ')+' '+(r.key??[]).map(row=>row.label+' '+row.value).join(' ');
    for(const label of c.labels??[])assert.ok(visible.includes(label),label);
  }
  if(r.kind==='svg')for(const expected of c.noticeContains??[])assert.ok(r.notice?.includes(expected),expected);
});
for(const c of [...upstreamCases,...upstreamVariants,...policySyntax])test('upstream worker reproduction '+c.id,async()=>{
  const [r]=await renderMermaid([c.originalSource??c.source]);assert.ok(isMermaidResults([r]));
  // The Unicode variant deliberately removes the metadata rejected by the original.
  const [shown]=await renderMermaid([c.source]);assert.equal(shown.kind,c.expected==='rendered'?'svg':'error');
  if(shown.kind==='error')assert.match(shown.message,new RegExp(c.diagnostic??'unsupported','i'),'The fallback must be for the expected reason');
  if(!c.adaptation?.startsWith('Remove'))assert.equal(r.kind,shown.kind);
  if(shown.kind==='svg'){
    const text=decodeHTML(shown.light.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ');
    for(const label of c.labels??[])assert.ok(text.includes(label),label);
    for(const label of c.absent??[])assert.ok(!text.includes(label),label);
  }
});
const source=id=>upstreamCases.find(c=>c.id===id).originalSource;
test('upstream parser regressions preserve their independently specified model facts',()=>{
  const seq=parseSequence(source('sequence-wrap')).model.statements[0];assert.equal(seq.text,'x');assert.equal(seq.wrap,true);assert.equal(seq.from,'A');assert.equal(seq.to,'B');
  const cls=parseClass(source('class-generic-namespace')).model.classes[0];assert.equal(cls.id,'GenericClass');assert.equal(cls.type,'T');assert.deepEqual(cls.methods.map(m=>[m.name,m.parameters,m.returnType]),[['addItem','item: T',''],['getItem','','T']]);
  const state=parseState(source('state-7418-multicolon')).model.transitions;assert.equal(state.length,1);assert.deepEqual([state[0].from,state[0].to,state[0].label],['A','B','info: key: value']);
  const er=parseEr(source('er-7472-numeric-rhs')).model;assert.deepEqual(er.entities.map(e=>e.name),['a','1']);assert.equal(er.relationships.length,1);assert.equal(er.relationships[0].from.cardinality,'zeroOrMore');assert.equal(er.relationships[0].to.cardinality,'onlyOne');assert.equal(er.relationships[0].identifying,true);
  const pie=parsePie(source('pie-negative-recovery'));assert.deepEqual(pie.model.sections.map(s=>[s.label,s.value]),[['cats',2]]);assert.deepEqual(pie.diagnostics.map(d=>d.code),['PIE_NEGATIVE_VALUE','PIE_NEGATIVE_VALUE']);
  assert.deepEqual(parseGantt(source('gantt-6270-excludes')).model.excludes,['weekends','10-02-2025','11-02-2025','12-02-2025','01-05-2025']);
});
test('actual Gantt work cap rejects 10001 steps, ignores authored override and identifies the separate warning',async()=>{
  const low=createSlim();await low.registerPlugins([gantt]);low.initialize({deterministic:true,limits:{maxLayoutWork:10000}});
  for(const text of [source('gantt-layout-work-100y'),upstreamVariants.find(c=>c.id==='gantt-layout-work-front-matter').source])await assert.rejects(low.render('x',text),e=>e.code==='LIMIT'&&e.limit==='maxLayoutWork'&&/10001/.test(e.message));
  const normal=createSlim();await normal.registerPlugins([gantt]);normal.initialize({deterministic:true,limits:{maxLayoutWork:100000}});
  const r=await normal.render('x',source('gantt-layout-work-100y'));assert.deepEqual(r.warnings.map(w=>w.code),['GANTT_EXCLUDES_NOT_DRAWN']);assert.ok(r.svg.length<65536);
  assert.equal((await renderMermaid([source('gantt-layout-work-100y')]))[0].kind,'error');
});
test('reply shape rejects sparse arrays, shadowed methods and hidden retention fields',()=>{
  const svg={kind:'svg',light:'<svg/>',dark:'<svg/>'},error={kind:'error',message:'Source retained.'};
  const bad=[Array(1),Object.assign([svg],{entries:7}),Object.assign([svg],{padding:'x'.repeat(1e6)}),[{...svg,padding:'x'.repeat(1e6)}],[{...error,padding:'x'.repeat(1e6)}]];
  for(const v of bad)assert.equal(isMermaidResults(structuredClone(v)),false,JSON.stringify(Object.keys(v[0]??v)));
});
test('reply SVG and aggregate budgets include exact boundaries',()=>{
  for(const n of [65535,65536,65537])assert.equal(isMermaidResults([{kind:'svg',light:'x'.repeat(n),dark:''}]),n<=65536);
  for(const n of [524287,524288,524289]){
    let left=n;const rows=[];while(left){const a=Math.min(65536,left);left-=a;const b=Math.min(65536,left);left-=b;rows.push({kind:'svg',light:'x'.repeat(a),dark:'x'.repeat(b)});}
    assert.equal(isMermaidResults(rows),n<=524288);
  }
  for(const n of [15,16,17])assert.equal(isMermaidResults(Array.from({length:n},()=>({kind:'error',message:'Source retained.'}))),n<=16);
});
test('finite stress/mutation corpus has reproducible bounds and source/document boundary controls',()=>{
  assert.equal(stressCases().length,38);assert.deepEqual(stressCases(),stressCases());
  for(const n of [8191,8192,8193])assert.equal(parseDocument(fence('x'.repeat(n)),'github').mermaid.length,n<=8192?1:0);
  for(const n of [15,16,17])assert.equal(parseDocument(fence('flowchart LR\nA-->B').repeat(n),'github').mermaid.length,Math.min(16,n));
});
