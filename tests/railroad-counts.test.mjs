import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { parseRailroad } from '@mermaid-js/diagram-railroad';
import { mermaidPatches } from '../scripts/mermaid-compat-patch.mjs';
import { railroadKeyVerdict } from './mermaid-semantics.mjs';

const built = await build({stdin:{contents:"export {railroadRepetitionKey} from './src/railroad-counts'; export {isMermaidResults,isRailroadKey,MAX_RAILROAD_KEY} from './src/diagram-policy'; export {renderMermaid} from './src/mermaid';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',plugins:mermaidPatches});
const { railroadRepetitionKey, isMermaidResults, isRailroadKey, MAX_RAILROAD_KEY, renderMermaid } = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text+'\n//# sourceURL=markkind-railroad-counts.test-bundle.mjs').toString('base64'));
const source = expression => 'railroad-abnf-beta\nr = '+expression+' ;';
const row = (expression,min,max,rule='r') => ({rule,expression,min,max});
const svg = {kind:'svg',light:'<svg/>',dark:'<svg/>'};

test('ABNF exact and bounded repeats preserve independent counts and source binding',()=>{
  const expression='2"exact" 2*3"range" 3*"lower" *4"upper" 1*"one" *"zero"';
  assert.deepEqual(railroadRepetitionKey(source(expression)),[
    row('2"exact"','2','2'),row('2*3"range"','2','3'),row('3*"lower"','3',null),row('*4"upper"','0','4'),row('1*"one"','1',null),row('*"zero"','0',null)
  ]);
  assert.deepEqual(railroadRepetitionKey(source('1"once" 0"never" 0*1"maybe"')),[row('1"once"','1','1'),row('0"never"','0','0'),row('0*1"maybe"','0','1')]);
  for(const expression of ['"plain"','*"zero"','1*"one"','0*1"maybe"','["option"]'])assert.equal(railroadRepetitionKey(source(expression)),undefined);
});

test('nested and repeated expressions keep order, names, exact substrings and decimal precision',()=>{
  const expression='2*3(1*"ab" / 0*1"cd")';
  assert.deepEqual(railroadRepetitionKey(source(expression)),[row(expression,'2','3'),row('1*"ab"','1',null),row('0*1"cd"','0','1')]);
  const raw='railroad-abnf-beta\r\n; 海港 😀\r\nfirst = 0002*0003"海港" ;\r\nsecond = 2"same" 2"same" ;';
  assert.deepEqual(railroadRepetitionKey(raw),[row('0002*0003"海港"','2','3','first'),row('2"same"','2','2','second'),row('2"same"','2','2','second')]);
  const n='9007199254740993';assert.deepEqual(railroadRepetitionKey(source(n+'"item"')),[row(n+'"item"',n,n)]);
  const huge='9'.repeat(128);assert.deepEqual(railroadRepetitionKey(source(huge+'*"item"')),[row(huge+'*"item"',huge,null)]);
});

test('invalid, reversed, overlong and overdeep counts fail rather than silently losing meaning',async()=>{
  for(const expression of ['3*2"bad"','2*0"bad"','9'.repeat(129)+'"bad"','2('.repeat(17)+'"deep"'+')'.repeat(17),'2"a" '.repeat(130)]){
    assert.throws(()=>railroadRepetitionKey(source(expression)),undefined,expression);
    const [result]=await renderMermaid([source(expression)]);assert.equal(result.kind,'error');assert.match(result.message,/Source retained/);
  }
  assert.throws(()=>railroadRepetitionKey('x'.repeat(8193)));
  assert.throws(()=>railroadRepetitionKey('RAILROAD-ABNF-BETA\nr = 2"item" ;'),/Invalid ABNF/,'The pinned parser explicitly requires a lowercase header');
});

test('identical pinned loop drawings acquire different, exact visible-count contracts',async()=>{
  const [many,exact,bounded]=await renderMermaid(['1*"item"','2"item"','2*3"item"'].map(source));
  for(const result of [many,exact,bounded]){assert.equal(result.kind,'svg');assert.equal(isMermaidResults([result]),true);}
  assert.equal(exact.light,many.light);assert.equal(bounded.light,many.light);
  assert.equal(exact.dark,many.dark);assert.equal(bounded.dark,many.dark);
  assert.equal(many.repetitionKey,undefined);
  assert.deepEqual(exact.repetitionKey,[row('2"item"','2','2')]);assert.deepEqual(bounded.repetitionKey,[row('2*3"item"','2','3')]);
  for(const text of ['flowchart LR\nA-->B','railroad-beta\nr = oneOrMore(terminal("item"));','treemap\n"Root"\n  "Leaf": 1'])assert.equal((await renderMermaid([text]))[0].repetitionKey,undefined);
});

for(const count of ['2;3*4','1*;2','2;3','0*;1'])test('preprocessed ABNF count token retains source: '+count,async()=>{
  const raw='railroad-abnf-beta\nr = "style:#fff" '+count+'"x"\n;';
  const parsed=parseRailroad(raw,{keepTokens:true});
  assert.deepEqual(parsed.diagnostics,[],'This regression must reach the accepted pinned-parser path');
  assert.throws(()=>railroadRepetitionKey(raw),/repetition.*token/i,'Do not publish a key from only the prefix before the removed semicolon');
  const [result]=await renderMermaid([raw]);
  assert.equal(result.kind,'error');assert.match(result.message,/Source retained/);
  assert.equal(isMermaidResults([result]),true);
});

test('ordinary comments after intact count tokens retain exact limits and source ranges',async()=>{
  for(const [count,min,max] of [['2','2','2'],['2*3','2','3'],['0002*0003','2','3']]){
    for(const newline of ['\n','\r\n']){
      const expression=count+'; legitimate comment'+newline+'"x"';
      const raw='railroad-abnf-beta'+newline+'r = '+expression+newline+';';
      const expected=[row(expression,min,max)];
      assert.deepEqual(railroadRepetitionKey(raw),expected);
      const [result]=await renderMermaid([raw]);assert.equal(result.kind,'svg');
      assert.deepEqual(result.repetitionKey,expected);
    }
  }
  assert.deepEqual(railroadRepetitionKey(source('[2"x"] (2*3"y")')),[row('2"x"','2','2'),row('2*3"y"','2','3')]);
});

test('repetition reply boundary rejects wrong counts, sparse/extra fields and oversized data',()=>{
  const good=row('2"<img src=https://example.invalid onerror=alert(1)>"','2','2');
  assert.equal(isRailroadKey([good]),true);assert.equal(isMermaidResults([{...svg,repetitionKey:[good]}]),true);
  const badCounts=['',2,undefined,-1,'-1','2.5','Infinity','NaN','02','1e3','9'.repeat(129)];
  const bad=[undefined,null,{},[],Array(1),Object.assign([good],{extra:true}),[null],Array(257).fill(good),
    ...[...badCounts,null].map(min=>[{...good,min}]),...badCounts.map(max=>[{...good,max}]),
    [{...good,min:'3'}],[{...good,rule:''}],[{...good,expression:''}],[{...good,rule:9}],[{...good,expression:{}}],[{...good,url:'https://example.invalid'}],[{...good,expression:'x'.repeat(MAX_RAILROAD_KEY)}],[{...good,expression:'\u0000'.repeat(3000)}]];
  for(const value of bad)assert.equal(isMermaidResults([{...svg,repetitionKey:value}]),false,JSON.stringify(value));
  assert.equal(isMermaidResults([{...svg,key:[{kind:'leaf',depth:0,label:'T',value:1}],repetitionKey:[good]}]),false);
  const bounded=row('x','0',null);bounded.expression='x'.repeat(MAX_RAILROAD_KEY-JSON.stringify([bounded]).length+1);
  assert.equal(JSON.stringify([bounded]).length,MAX_RAILROAD_KEY);assert.equal(isRailroadKey([bounded]),true);bounded.expression+='x';assert.equal(isRailroadKey([bounded]),false);
  const full=Array.from({length:4},()=>({kind:'svg',light:'x'.repeat(65536),dark:'x'.repeat(65536)}));assert.equal(isMermaidResults(full),true);full[0].repetitionKey=[good];assert.equal(isMermaidResults(full),false);
});

test('independently authored repetition contracts reject loss, misbinding, reordering and changed values',()=>{
  const expected=[row('2"exact"','2','2','first'),row('2*3"range"','2','3','second')],fixture={repetitionRows:expected};
  railroadKeyVerdict(fixture,structuredClone(expected));
  for(const mutate of [r=>r.pop(),r=>r.reverse(),r=>{r[0].rule='second';},r=>{r[0].expression='2"other"';},r=>{r[1].min='1';},r=>{r[1].max=null;},r=>r.push({...r[0]})]){const changed=structuredClone(expected);mutate(changed);assert.throws(()=>railroadKeyVerdict(fixture,changed));}
  assert.throws(()=>railroadKeyVerdict(fixture,undefined));
});

test('repetition table inserts hostile and mixed-direction strings as selectable text only',async()=>{
  const built=await build({entryPoints:['src/railroad-key.ts'],bundle:true,write:false,format:'iife',globalName:'RailroadKey'});
  const profile=await mkdtemp(join(tmpdir(),'markkind-railroad-key-control-'));let browser;
  const stylesheet=(await readFile('src/renderer.html','utf8')).match(/<style>([\s\S]*?)<\/style>/)[1];
  const rows=[row('2"<img src=https://example.invalid onerror=alert(1)>"','2','2','<a href=https://example.invalid>'),row('3*("海港" / "مرحبا")','3',null,'rtl')];
  try{
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});const page=await browser.newPage(),requests=[];page.on('request',r=>requests.push(r.url()));await page.addScriptTag({content:built.outputFiles[0].text});
    await page.addStyleTag({content:stylesheet});
    const result=await page.evaluate(rows=>{
      document.body.style.width='700px';document.body.style.padding='0';
      const table=RailroadKey.railroadKeyTable(rows);document.body.append(table);
      const range=document.createRange();range.selectNodeContents(table.tBodies[0].rows[0].cells[1]);getSelection().removeAllRanges();getSelection().addRange(range);
      const lines=element=>{const r=document.createRange();r.selectNodeContents(element);return r.getClientRects().length;};
      return {caption:table.caption.textContent,rows:[...table.tBodies[0].rows].map(r=>[...r.cells].map(c=>c.textContent)),headers:[...table.tHead.rows[0].cells].map(c=>[c.textContent,c.scope]),countHeaderLines:[...table.tHead.rows[0].cells].slice(2).map(lines),unlimitedLines:lines(table.tBodies[0].rows[1].cells[3].firstChild),rowScopes:[...table.tBodies[0].rows].map(r=>r.cells[0].scope),selection:getSelection().toString(),active:table.querySelectorAll('img,script,iframe,a,svg,style,link,[onclick],[onerror]').length};
    },rows);
    assert.match(result.caption,/use these limits, not the loop shape/);assert.deepEqual(result.rows,rows.map(r=>[r.rule,r.expression,r.min,r.max??'No limit']));
    assert.deepEqual(result.headers,[['Rule','col'],['Expression','col'],['Minimum','col'],['Maximum','col']]);assert.deepEqual(result.rowScopes,['row','row']);assert.equal(result.selection,rows[0].expression);assert.equal(result.active,0);assert.deepEqual(requests,[]);
    assert.deepEqual(result.countHeaderLines,[1,1],'Count headers must fit the normal reader column');assert.equal(result.unlimitedLines,1,'No limit must not break across narrow treemap-derived columns');
  }finally{await browser?.close();await rm(profile,{recursive:true,force:true});}
});
