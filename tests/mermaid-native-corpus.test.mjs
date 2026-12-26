// Fast native-worker semantic preflight. Installed display/lifecycle checks remain separate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventory, representatives, syntax, policySyntax } from './mermaid-qualification-cases.mjs';
import { upstreamCases, upstreamVariants } from './mermaid-upstream-cases.mjs';
import { inspectDiagramSVG, semanticVerdict } from './mermaid-semantics.mjs';

const cases=[...inventory.map(c=>({...c,id:'inventory-'+c.id})),...representatives,
  ...syntax.filter(c=>c.expected==='rendered'&&!representatives.some(r=>r.id===c.id)),
  ...upstreamCases,...upstreamVariants,...policySyntax];

test('complete qualification corpus passes native-worker SVG semantics in both palettes',async t=>{
  await mkdir('test-results',{recursive:true});
  const out=await mkdtemp('test-results/mermaid-native-corpus-');
  const profile=await mkdtemp(join(tmpdir(),'markkind-native-corpus-'));
  const rows=[];let browser;
  try{
    const worker=await build({stdin:{contents:"import 'elkjs/lib/elk-worker.min.js'; import {renderMermaid} from './src/mermaid'; self.onmessage=async({data})=>self.postMessage(await renderMermaid([data]));",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser',target:'es2022'});
    const sanitizer=await build({entryPoints:['src/svg.ts'],bundle:true,write:false,format:'iife',globalName:'sanitizer',platform:'browser'});
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    const page=await browser.newPage();await page.setOfflineMode(true);await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    // Transfer the immutable bundle once. Each input still gets an isolated, disposable worker.
    const url=await page.evaluate(code=>URL.createObjectURL(new Blob([code],{type:'text/javascript'})),worker.outputFiles[0].text);
    for(const c of cases)await t.test(c.id,async t=>{
      let result;
      try {
        [result]=await page.evaluate((url,source)=>new Promise((resolve,reject)=>{
          const w=new Worker(url);
          const dispose=()=>{clearTimeout(timer);w.terminate();};
          const timer=setTimeout(()=>{dispose();reject(Error('Native worker deadline'));},10000);
          w.onmessage=e=>{dispose();resolve(e.data);};w.onerror=e=>{dispose();reject(Error(e.message));};w.postMessage(source);
        }),url,c.source);
        if(c.expected==='fallback'){
          assert.equal(result.kind,'error');assert.match(result.message,/Source retained/i);
          rows.push({id:c.id,expected:'fallback',outcome:'passed'});return;
        }
        assert.equal(result.kind,'svg',JSON.stringify(result));
      } catch(error) {
        const evidence=`${String(rows.length+1).padStart(4,'0')}.json`;
        rows.push({id:c.id,expected:c.expected,outcome:'failed',error:String(error),evidence});
        await writeFile(join(out,evidence),JSON.stringify({fixture:c,result,error:String(error)},null,2)+'\n');throw error;
      }
      for(const palette of ['light','dark'])await t.test(palette,async()=>{
        const row={id:c.id,palette,outcome:'untested'};rows.push(row);let svg,data;
        try{
          const safe=await page.evaluate(svg=>sanitizer.sanitizeDiagram(svg),result[palette]);
          assert.ok(safe,c.id+' passes SVG safety');svg=decodeURIComponent(safe.src.split(',')[1]);
          data=await page.evaluate(inspectDiagramSVG,svg);
          if(result.key)data.key=result.key;if(result.repetitionKey)data.repetitionKey=result.repetitionKey;
          const marks=semanticVerdict(c,data);
          assert.ok(marks.length||c.family==='info'||c.family==='gantt'&&c.tasks.length===0,'Rendered fixture has no geometry contract: '+c.id);
          row.semanticMarks=marks.length;row.visibleLabels=data.texts.length;
          row.negativeControls=[];
          if(c.absent?.length&&data.texts.length){
            assert.throws(()=>semanticVerdict({...c,absent:[data.texts[0].text]},data),/Unexpected syntax-only label/);
            row.negativeControls.push('visible text cannot be declared absent');
          }
          if(c.documentTitle?.drawn===false){
            assert.throws(()=>semanticVerdict({...c,documentTitle:{text:data.texts[0].labelText??data.texts[0].text,drawn:false}},data),/Non-drawn document title/);
            row.negativeControls.push('non-drawn title cannot become visible');
          }
          if(c.family==='info'){
            assert.throws(()=>semanticVerdict({...c,version:'0.0.0'},data),/Wrong Info version/);
            const clipped=structuredClone(data);clipped.texts[0].box.x=data.viewBox[0]-2;
            assert.throws(()=>semanticVerdict(c,clipped),/Info version is clipped/);
            const extra=structuredClone(data);extra.shapes.push({tag:'rect'});
            assert.throws(()=>semanticVerdict(c,extra),/Info gained unrelated geometry/);
            row.negativeControls.push('wrong version','clipped version','unrelated geometry');
          }
          row.outcome='passed';
        }catch(error){
          row.outcome='failed';row.error=String(error);
          row.evidence=`${String(rows.length).padStart(4,'0')}.json`;
          await writeFile(join(out,row.evidence),JSON.stringify({fixture:c,palette,svg,data,error:String(error)},null,2)+'\n');throw error;
        }
      });
    });
    await page.evaluate(url=>URL.revokeObjectURL(url),url);
  }finally{
    await writeFile(join(out,'report.json'),JSON.stringify({scope:'Native semantic preflight, not installed acceptance',expectedCases:cases.length,rows},null,2)+'\n');
    console.log(out+'/report.json');
    try{await browser?.close();}finally{await rm(profile,{recursive:true,force:true});}
  }
});

test('directed connections touch the diamond outline, not its bounding rectangle',()=>{
  const c={family:'flowchart',labels:['A','B'],relations:[['A','B']]};
  const path=(points,group,closed=false)=>({tag:'path',group,endpoints:points,commands:[...points.map((v,i)=>({op:i?'L':'M',v})),...(closed?[{op:'Z',v:[]}]:[])]});
  const data={texts:[{text:'A',x:100,y:100,box:{x:96,y:88,w:8,h:12}},{text:'B',x:290,y:100,box:{x:286,y:88,w:8,h:12}}],shapes:[
    {...path([[100,50],[150,100],[100,150],[50,100]],1,true),box:{x:50,y:50,w:100,h:100}},
    {tag:'rect',group:2,box:{x:250,y:50,w:80,h:100}},
    path([[125,75],[230,75]],3),path([[250,75],[230,70],[230,80]],3,true)
  ]};
  assert.equal(semanticVerdict(c,data).length,1);
  const missing=structuredClone(data);missing.shapes.pop();
  assert.throws(()=>semanticVerdict(c,missing),/Missing or ambiguous directed connection/);
  const gap=structuredClone(data);gap.shapes[2].endpoints[1]=[220,75];
  assert.throws(()=>semanticVerdict(c,gap),/Missing or ambiguous directed connection/);
  const detached=structuredClone(data);detached.shapes[2].endpoints[0]=[150,75];
  assert.throws(()=>semanticVerdict(c,detached),/Missing or ambiguous directed connection/);
  const reversed=structuredClone(data);reversed.shapes[2].endpoints[1]=[270,75];reversed.shapes[3].endpoints=[[250,75],[270,70],[270,80]];
  assert.throws(()=>semanticVerdict(c,reversed),/Reversed arrow/);
});
