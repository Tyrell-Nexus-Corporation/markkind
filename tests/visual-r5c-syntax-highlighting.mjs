// Normal installed packages: native controls, full-display syntax pixels, lifecycle and hostile output.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
import { colors, contrast, defaults } from '../src/theme.ts';
const bundle=await build({stdin:{contents:"export {parseDocument} from './src/markdown';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
const {parseDocument}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const hash = s => createHash('sha256').update(s).digest('hex');
const textOf = n => n.nodeName === '#text' ? n.value : (n.childNodes ?? []).map(textOf).join('');
function codeText(source,profile) {
  const blocks=[];
  function walk(node) { if(node.tagName==='pre' && node.childNodes[0]?.tagName==='code') blocks.push(textOf(node.childNodes[0])); for(const child of node.childNodes ?? []) walk(child); }
  walk(parseFragment(parseDocument(source,profile).html)); return blocks;
}

export async function highlightingVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text,input}=ui;
  const fixture=await readFile(new URL('./fixtures/r5c-syntax-highlighting.md',import.meta.url),'utf8');
  const body=fixture.replaceAll('"/never',`"${f.base}/never`).replaceAll("'/never",`'${f.base}/never`).replace('(/flag.png)',`(${f.base}/flag.png)`);
  const long=Array.from({length:55},(_,i)=>`## Watch ${i}\n\nThe lantern at berth ${i} stays steady.\n\n`).join('');
  let source='\uFEFF'+(body+'\n'+long+'## Reading berth\n\n```js\nconst position = "Keep this harbor in view";\n```\n\nEnd of the log.\n').replaceAll('\n','\r\n');
  await writeFile(f.file,source);
  report.fixture={path:'tests/fixtures/r5c-syntax-highlighting.md',sourceSHA256:hash(source),longDocument:true,BOM:true,CRLF:true};
  report.fixtureRequests=f.requests; report.readings={};
  await fileAccess(s,name,true);
  const front=async page=>{if(name==='chrome') await page.bringToFront(); else await page.focus(); await preparePermission(s,name);};
  const press=async(page,selector)=>{ await page.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector); center(await screenBox(page,selector),click); };
  const ready=page=>page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  const facts=page=>page.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const mode=async(page,frame,value)=>{
    await press(page,'#theme'); key(value==='light'?'Home':'End'); key('Return');
    await frame.waitForFunction(m=>document.documentElement.dataset.theme===m,{},value);
  };
  const local=await s.browser.newPage(); await local.goto(f.fileURL); await local.waitForFunction(()=>document.body.hidden);
  await front(local);
  async function previewFrame(page) {
    if(name==='chrome') return page.waitForFrame(fr=>fr.url().includes('/renderer.html#'));
    const frame={evaluate:async(fn,...args)=>{
      await page.focus();await page.driver.switchTo().frame(0);
      try{return await page.driver.executeScript(`return (${fn.toString()})(...arguments)`,...args);}finally{await page.driver.switchTo().defaultContent();}
    }};
    frame.waitForFunction=(fn,options={},...args)=>page.driver.wait(()=>frame.evaluate(fn,...args),options.timeout??10000,fn.toString());
    return frame;
  }
  const preview=await previewFrame(local);
  const expectedFirst='// Harbor lanterns stay local.\nconst harbor = "North quay";\nconst depth = 42;\nfunction signal() { return harbor; }\n';

  async function locate(page,frame,selector,contains='') {
    await page.evaluate(()=>document.querySelector('iframe').scrollIntoView({block:'center',behavior:'instant'}));
    const b=await frame.evaluate((selector,contains)=>{
      const node=[...document.querySelectorAll('#document '+selector)].find(n=>n.textContent.includes(contains));
      if(!node) throw Error('Missing '+selector+' '+contains);
      node.scrollIntoView({block:'center',behavior:'instant'}); const r=node.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height};
    },selector,contains);
    const outer=await screenBox(page,'iframe'); return {...b,x:outer.x+b.x,y:outer.y+b.y};
  }
  async function paintedCode(page,frame,label,modeName) {
    const region=await locate(page,frame,'pre','// Harbor lanterns');
    const nodes=await frame.evaluate(()=>{
      const code=[...document.querySelectorAll('pre code')].find(n=>n.textContent.startsWith('// Harbor lanterns'));
      const one=cls=>{ const node=code.querySelector('.syntax-'+cls), r=node?.getBoundingClientRect(); return r?{x:r.x,y:r.y,w:r.width,h:r.height,computed:getComputedStyle(node).color}:null; };
      return {text:code.textContent,slots:Object.fromEntries(['comment','keyword','string','number','name'].map(c=>[c,one(c)]))};
    });
    check(label+' retains exact selectable code text',nodes.text===expectedFirst);
    const outer=await screenBox(page,'iframe'), shot=await capture(label), palette=colors(defaults[modeName]);
    text(shot,/Harbor lanterns stay local/i,crop(region));
    const readings={};
    for(const [scope,b] of Object.entries(nodes.slots)) {
      check(label+' has '+scope+' tokens',!!b);
      const rect={x:outer.x+b.x,y:outer.y+b.y,w:b.w,h:b.h};
      check(label+' '+scope+' is fully on screen',rect.x>=0 && rect.y>=0 && rect.x+rect.w<=1400 && rect.y+rect.h<=1200,rect);
      const pixels=ink(shot,crop(rect)), expected=palette['syntax-'+scope], rgb=expected.slice(1).match(/../g).map(v=>parseInt(v,16));
      const ground=palette.wash.slice(1).match(/../g).map(v=>parseInt(v,16));
      let colored=0,paper=0;
      for(let i=0;i<pixels.length;i+=3) { if(rgb.every((v,j)=>Math.abs(pixels[i+j]-v)<=1)) colored++; if(ground.every((v,j)=>Math.abs(pixels[i+j]-v)<=1)) paper++; }
      readings[scope]={rect,color:expected,background:palette.wash,contrast:contrast(expected,palette.wash),colored,paper,computed:b.computed};
      check(label+' paints readable '+scope+' ink',colored>=4 && paper>=10 && readings[scope].contrast>=4.5,readings[scope]);
    }
    check(label+' distinguishes keyword, string and number colors',new Set(['keyword','string','number'].map(k=>readings[k].color)).size===3);
    report.readings[label]={file:shot.split('/').pop(),...readings};
  }
  async function exact(page,frame,profile,label) {
    const actual=await frame.evaluate(()=>[...document.querySelectorAll('pre > code')].map(n=>n.textContent));
    check(label+' matches plain parser text for every code block',JSON.stringify(actual)===JSON.stringify(codeText(source,profile)),{actual:actual.map(hash),expected:codeText(source,profile).map(hash)});
    check(label+' has no active code elements or executing globals',await frame.evaluate(()=>!window.compromised && !document.querySelector('#document script,#document style,#document iframe,#document svg,pre img,pre a,pre [onclick],pre [style]')));
    if(page!==local) check(label+' retains original BOM and CRLF in raw source',await page.evaluate(()=>document.querySelector('#raw').textContent)===source);
  }
  for(const m of ['light','dark']) {await mode(local,preview,m); await paintedCode(local,preview,'preview-'+m,m);}
  await exact(local,preview,'github','direct preview');
  check('preview keeps its original file URL',await local.evaluate(()=>location.href)===f.fileURL);
  // A real restore click recovers the exact displayed snapshot (the browser normalizes its file text).
  const nativeText=await local.evaluate(()=>document.body.textContent);
  await press(local,'#markkind-preview button');
  await local.waitForFunction(()=>!document.querySelector('#markkind-preview') && !document.body.hidden);
  check('Show raw file restores the displayed source',await local.evaluate(()=>document.body.textContent)===nativeText);
  text(await capture('preview-raw'),/# Harbor code notebook/i,'1200x220+0+90');
  const page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});
  await ready(page); await front(page); const frame=await page.renderer();
  await press(page,'#pause'); // deterministic saves below use explicit refresh until the live-reload check.
  async function profile(value) {
    const before=(await facts(page)).stamp.job;
    if(await page.evaluate(()=>document.querySelector('#profile').value)===value) return;
    await press(page,'#profile'); key(value==='technical'?'End':'Home'); if(value==='commonmark')key('Down'); key('Return');
    await page.waitForFunction((profile,job)=>document.querySelector('#profile').value===profile && document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},value,before);
  }
  async function refresh() {
    // Unchanged successful source deliberately skips rendering. Use a harmless save
    // to demand a new real job, including recovery after optional highlight fallback.
    const before=(await facts(page)).stamp.job; source+='\r\n';await writeFile(f.file,source);await press(page,'#refresh');
    await page.waitForFunction(job=>document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},before);
    if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');
  }
  for(const p of ['github','commonmark','technical']) {
    await profile(p); await exact(page,frame,p,p);
    const state=await frame.evaluate(()=>({math:document.querySelectorAll('math').length,diagrams:document.querySelectorAll('.mermaid-image').length,terms:document.querySelectorAll('dt').length,notes:document.querySelectorAll('.admonition').length}));
    check(p+' preserves math, Mermaid and Technical ownership',state.math===(p==='commonmark'?0:1) && state.diagrams===(p==='commonmark'?0:1) && state.terms===(p==='technical'?1:0) && state.notes===(p==='technical'?1:0),state);
    for(const m of ['light','dark']) {await mode(page,frame,m);await paintedCode(page,frame,p+'-'+m,m);}
    for(const [part,pattern] of [['Unknown harbor',/Unknown harbor stays plain/],['Hostile label',/Hostile label stays plain/],['not json',/not json/],['const nested',/Quoted harbor/],['const שלום',/literal/]]) {
      const b=await locate(page,frame,'pre',part), shot=await capture(p+'-'+(part==='const שלום'?'unicode':part.split(' ')[0]));text(shot,pattern,crop(b));
      if(part==='const שלום') {
        const letters=await frame.evaluate(()=>{
          const node=[...document.querySelectorAll('code .syntax-string')].find(n=>n.textContent.includes('مرحبا')).firstChild;
          return [node.textContent.indexOf('م'),node.textContent.indexOf('ا')].map(i=>{const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+1);const b=r.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};});
        });
        const outer=await screenBox(page,'#renderer'), ground=colors(defaults.dark).wash;
        // A thin Arabic stroke can contain only blended edge pixels, not a full RGB sample.
        const counts=letters.map(b=>{const pixels=ink(shot,crop({...b,x:b.x+outer.x,y:b.y+outer.y}));let n=0;for(let i=0;i<pixels.length;i+=3)if(contrast('#'+pixels.subarray(i,i+3).toString('hex'),ground)>=2)n++;return n;});
        check(p+' Arabic code text paints right-to-left within its string',letters[0].x>letters[1].x && counts.every(n=>n>=2),{letters,counts});
      }
    }
    const fallback=await frame.evaluate(()=>[...document.querySelectorAll('pre code')].filter(n=>/^(Unknown harbor|No label|Hostile label|not json|```mermaid)/.test(n.textContent)).map(n=>({text:n.textContent,spans:n.querySelectorAll('span').length})));
    check(p+' keeps unknown, absent, hostile, invalid and literal nested fences plain',fallback.length===5 && fallback.every(n=>n.spans===0),fallback);
  }
  for(const label of ['ts','json','py','sh','css','html','yaml','sql','rust','go','java','c','cpp','diff']) {
    const b=await locate(page,frame,`pre:has(code.language-${label})`);
    const spans=await frame.evaluate(label=>[...document.querySelectorAll('code.language-'+label+' [class^="syntax-"]')].map(n=>n.textContent),label);
    check(label+' has painted syntax tokens',spans.length>0,spans);
    const shot=await capture('language-'+label), pixels=ink(shot,crop(b));
    const palette=colors(defaults.dark), allowed=Object.entries(palette).filter(([k])=>k.startsWith('syntax-') && k!=='syntax-comment').map(([,v])=>v.slice(1).match(/../g).map(n=>parseInt(n,16)));
    let n=0; for(let i=0;i<pixels.length;i+=3) if(allowed.some(rgb=>rgb.every((v,j)=>Math.abs(pixels[i+j]-v)<=1))) n++;
    check(label+' colors occur in the whole-display capture',n>=4,{pixels:n});
  }
  await press(page,'#raw-toggle'); await page.waitForFunction(()=>!document.querySelector('#raw-panel').hidden);
  check('raw view preserves the full original acquisition',await page.evaluate(()=>document.querySelector('#raw').textContent)===source);
  text(await capture('reader-raw'),/# Harbor code notebook/i,crop({...await screenBox(page,'#raw'),h:240}));
  await press(page,'#raw-toggle');

  // Native selection across colored spans must survive a theme change and hold a saved revision.
  await mode(page,frame,'light'); await locate(page,frame,'pre','// Harbor lanterns');
  const ends=await frame.evaluate(()=>{
    const node=[...document.querySelectorAll('pre code')].find(n=>n.textContent.startsWith('// Harbor lanterns'));
    const tree=document.createTreeWalker(node,NodeFilter.SHOW_TEXT); const nodes=[];while(tree.nextNode())nodes.push(tree.currentNode);
    const first=document.createRange(),last=document.createRange();first.setStart(nodes[0],0);first.setEnd(nodes[0],1);
    const end=nodes.at(-1);last.setStart(end,end.length-2);last.setEnd(end,end.length-1);
    const a=first.getBoundingClientRect(),b=last.getBoundingClientRect();return {x1:a.x,y1:a.y+a.height/2,x2:b.right,y2:b.y+b.height/2};
  });
  const outer=await screenBox(page,'#renderer');
  input('mousemove',Math.round(outer.x+ends.x1),Math.round(outer.y+ends.y1),'mousedown','1','mousemove','--sync',Math.round(outer.x+ends.x2),Math.round(outer.y+ends.y2),'mouseup','1');
  const selected=await frame.evaluate(()=>getSelection().toString());
  check('native drag selects source across syntax spans',selected.includes('const harbor = "North quay";') && selected.includes('const depth = 42;'),selected);
  const job=(await facts(page)).stamp.job, scroll=await frame.evaluate(()=>scrollY);
  await mode(page,frame,'dark');
  check('theme does not start a job, drop selection or scroll',selected===await frame.evaluate(()=>getSelection().toString()) && job===(await facts(page)).stamp.job && Math.abs(scroll-await frame.evaluate(()=>scrollY))<1);
  await capture('selection-after-theme');
  source=source.replace('depth = 42','depth = 43'); await writeFile(f.file,source); await refresh();
  check('saved code waits behind the active selection',await frame.evaluate(()=>document.querySelector('code.language-javascript').textContent.includes('depth = 42')) && selected===await frame.evaluate(()=>getSelection().toString()));
  await press(page,'#apply-update'); await frame.waitForFunction(()=>document.querySelector('code.language-javascript')?.textContent.includes('depth = 43'));
  const applied=await locate(page,frame,'pre','// Harbor lanterns');text(await capture('selection-applied'),/depth = 43/i,crop(applied));
  await exact(page,frame,'technical','applied update');

  await locate(page,frame,'pre','Keep this harbor in view');
  const anchor=await frame.evaluate(()=>({y:scrollY,top:[...document.querySelectorAll('pre')].find(n=>n.textContent.includes('Keep this harbor')).getBoundingClientRect().top}));
  await capture('position-before');
  source=source.replace('## Watch 0','New text above the current passage.\r\n\r\n## Watch 0'); await writeFile(f.file,source); await refresh();
  const retained=await frame.evaluate(()=>({y:scrollY,top:[...document.querySelectorAll('pre')].find(n=>n.textContent.includes('Keep this harbor')).getBoundingClientRect().top}));
  check('long-document refresh retains the reading block offset',anchor.y>1000 && Math.abs(anchor.top-retained.top)<2,{anchor,retained});
  const passage=await locate(page,frame,'pre','Keep this harbor in view'); text(await capture('position-after'),/Keep this harbor in view/i,crop(passage));
  // Manual Refresh resumes live reload. Only click if an earlier step left it paused.
  if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Resume'))) await press(page,'#pause');
  source=source.replace('Keep this harbor in view','Keep the updated harbor in view'); await writeFile(f.file,source);
  await frame.waitForFunction(()=>document.querySelector('#document').textContent.includes('Keep the updated harbor in view'));
  check('live reload retains Technical and exact latest source',await page.evaluate(()=>document.querySelector('#profile').value)==='technical' && await page.evaluate(()=>document.querySelector('#raw').textContent)===source);
  await press(page,'#pause');

  // Bounds cover individual size, total input, count and expansion, with a readable last block.
  const normal=source;
  source='# Bounded harbor\n\n```js\n'+('x'.repeat(8193))+'\n```\n\n```js\n'+('1,'.repeat(4000))+'\n```\n\n'+Array.from({length:34},(_,i)=>'```js\nconst block = '+i+';\n```\n').join('\n');
  await writeFile(f.file,source); await refresh();
  const limits=await frame.evaluate(()=>[...document.querySelectorAll('pre code')].map(n=>({length:n.textContent.length,spans:n.querySelectorAll('span').length,text:n.textContent.slice(0,50)})));
  check('oversized, amplified and count-excess fences stay readable plain code',limits.length===36 && limits[0].spans===0 && limits[1].spans===0 && limits.at(-1).spans===0 && limits[2].spans>0,limits);
  await locate(page,frame,'pre','const block = 33'); text(await capture('count-fallback'),/const block = 33/i,crop(await locate(page,frame,'pre','const block = 33')));
  source='# Aggregate harbor\n\n'+Array.from({length:10},(_,i)=>'```js\n// '+i+' '+('x'.repeat(8000))+'\n```\n').join('\n');
  await writeFile(f.file,source); await refresh();
  check('aggregate input bound keeps later blocks plain',await frame.evaluate(()=>{const nodes=[...document.querySelectorAll('pre code')];return nodes.length===10 && !!nodes[0].querySelector('span') && !nodes.at(-1).querySelector('span');}));

  source='# Recoverable harbor\n\n```js\nconst recovered = "Harbor fallback";\n```\n';
  await writeFile(f.file,source);
  async function instrument(kind) {
    await frame.evaluate(kind=>{
      const NativeBlob=Blob,NativeWorker=Worker;window.highlightTicks=0;window.highlightTerminations=0;
      if(kind==='loop') window.Blob=class extends NativeBlob {constructor(parts,options){
        if(options?.type==='text/javascript' && typeof parts[0]==='string') {
          const marker='function renderHighlights(sources) {';if(!parts[0].includes(marker))throw Error('Highlight entry missing');
          parts=[parts[0].replace(marker,marker+'let tick=performance.now();while(true){if(performance.now()-tick>20){self.postMessage({kind:"highlight-tick"});tick=performance.now();}}')];window.Blob=NativeBlob;
        } super(parts,options);
      }};
      window.Worker=class extends NativeWorker {constructor(...args){super(...args);window.Worker=NativeWorker;
        this.addEventListener('message',event=>{
          if(event.data.kind==='highlight-tick')window.highlightTicks++;
          if(event.data.kind==='highlights') {
            if(kind==='hostile') event.data.highlights=event.data.highlights.map(()=>'<span class="resource-note syntax-string" style="background:url(/leak)" onclick="alert(1)"><img src="/leak">WRONG</span>');
            if(kind==='markup') event.data.highlights=event.data.highlights.map(()=>'<span class="hljs-keyword resource-note" style="background:url(/leak)" onclick="alert(1)"><img src="/leak">const recovered = &quot;Harbor fallback&quot;;\n</span>');
            if(kind==='error') {event.stopImmediatePropagation();this.dispatchEvent(new Event('error'));}
            if(kind==='hold') {event.stopImmediatePropagation();window.releaseHighlights=()=>this.dispatchEvent(new MessageEvent('message',{data:event.data}));}
          }
        });
      } terminate(){window.highlightTerminations++;window.highlightTerminatedAt=Date.now();return super.terminate();}};
    },kind);
  }
  for(const kind of ['hostile','markup','error','loop']) {
    await instrument(kind); await refresh();
    await delay(80);const ticks=await frame.evaluate(()=>window.highlightTicks);await delay(150);
    const state=await frame.evaluate(()=>({ticks:window.highlightTicks,terminated:window.highlightTerminations,text:document.querySelector('pre code')?.textContent,spans:document.querySelectorAll('pre span').length,active:document.querySelectorAll('pre img,pre [style],pre [onclick]').length}));
    check(kind+' retains exact text, removes active markup and terminates the highlight job',state.text==='const recovered = "Harbor fallback";\n' && state.spans===(kind==='markup'?1:0) && state.active===0 && state.terminated===1 && (kind!=='loop'||ticks>=2&&state.ticks===ticks),state);
    if(kind==='markup')check('engine classes map only to fixed syntax colors',await frame.evaluate(()=>document.querySelector('pre span').className)==='syntax-keyword');
    const b=await locate(page,frame,'pre');text(await capture(kind+'-fallback'),/Harbor fallback/i,crop(b));
    await refresh();check(kind+' recovers on the next real render',await frame.evaluate(()=>!!document.querySelector('pre .syntax-keyword')));
  }
  await instrument('loop');
  await page.evaluate(()=>document.querySelector('#cancel').addEventListener('click',e=>{window.highlightCancel={trusted:e.isTrusted,status:document.querySelector('#status').textContent,time:Date.now()};},{capture:true,once:true}));
  const cancelBox=await screenBox(page,'#cancel');
  source+='\r\n';await writeFile(f.file,source);
  await press(page,'#refresh'); await frame.waitForFunction(()=>window.highlightTicks>=2,{polling:10});
  center(cancelBox,click); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendering cancelled');
  await delay(80); const stopped=await frame.evaluate(()=>window.highlightTicks); await delay(160);
  const cancelled=await page.evaluate(()=>window.highlightCancel), terminatedAt=await frame.evaluate(()=>window.highlightTerminatedAt);
  check('real Cancel interrupts active highlighting and stops observed liveness',cancelled.trusted && cancelled.status==='Worker started' && terminatedAt>=cancelled.time && stopped>=2 && stopped===await frame.evaluate(()=>window.highlightTicks) && await frame.evaluate(()=>window.highlightTerminations)===1,{cancelled,terminatedAt,stopped});
  text(await capture('highlight-cancelled'),/Rendering cancelled/i,'1280x310+0+80');await refresh();
  check('Cancel recovers with a new highlighted job',await frame.evaluate(()=>!!document.querySelector('.syntax-keyword')));
  await instrument('hold');source+='\r\n';await writeFile(f.file,source);await press(page,'#refresh');await frame.waitForFunction(()=>typeof window.releaseHighlights==='function');
  await press(page,'#close');await frame.evaluate(()=>window.releaseHighlights());await delay(550);
  check('late highlight response and fallback timer cannot reopen a closed document',await frame.evaluate(()=>!document.querySelector('#document code') && document.querySelector('#document').textContent.includes('Document stopped')));
  text(await capture('late-result-closed'),/Document closed/i,'1280x310+0+80');

  // A fresh local open while the disposable browser is offline proves there is no grammar fetch.
  source=normal; await writeFile(f.file,source);
  const offline=async(tab,value)=>{
    if(name==='chrome') await tab.setOfflineMode(value);
    else {await tab.driver.setContext('chrome');try {await tab.driver.executeScript('Services.io.offline=arguments[0]',value);}finally{await tab.driver.setContext('content');}}
  };
  await offline(local,true); await front(local);key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);
  const offlineFrame=await previewFrame(local);
  check('offline direct preview still highlights',await local.evaluate(()=>!navigator.onLine) && await offlineFrame.evaluate(()=>!!document.querySelector('pre .syntax-keyword')));
  const b=await locate(local,offlineFrame,'pre','Harbor lanterns');text(await capture('offline-preview'),/Harbor lanterns stay local/i,crop(b));
  const offlineReader=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await offline(offlineReader,true);await ready(offlineReader);
  const offlineRender=await offlineReader.renderer(), offlineJob=(await facts(offlineReader)).stamp.job;
  // Demand fresh highlighting after offline mode is in effect, not a cached earlier presentation.
  await writeFile(f.file,normal.replace('depth = 43','depth = 44'));await front(offlineReader);await press(offlineReader,'#refresh');
  await offlineReader.waitForFunction(job=>document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},offlineJob);
  check('offline reader highlights fresh bytes without fetching a grammar',await offlineReader.evaluate(()=>!navigator.onLine) && await offlineRender.evaluate(()=>document.querySelector('code.language-javascript').textContent.includes('depth = 44') && [...document.querySelectorAll('code.language-javascript .syntax-number')].some(n=>n.textContent==='44')));
  await front(offlineReader);const rb=await locate(offlineReader,offlineRender,'pre','Harbor lanterns');text(await capture('offline-reader'),/Harbor lanterns stay local/i,crop(rb));
  await offline(offlineReader,false);await offline(local,false);
  check('no code, label, image or grammar URL caused a fixture request',f.requests.length===0,f.requests);
  await offlineReader.close();await page.close();await local.close();
}
