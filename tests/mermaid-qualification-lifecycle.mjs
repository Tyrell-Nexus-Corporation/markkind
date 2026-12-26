// Native lifecycle checks and non-vacuous replay instrumentation on the real worker handler.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, reloadPreview } from './launch.mjs';
import { center, crop, ink } from './r5a-display.mjs';
import { contrast } from '../src/theme.ts';
import { representatives, inventory, fence } from './mermaid-qualification-cases.mjs';
import { inspectDiagramSVG } from './mermaid-semantics.mjs';

export async function mermaidLifecycle(ctx) {
  const {name,s,f,report,ui,local,press,front,mode,profile,refresh,documentFor,facts,locate}=ctx;
  const {check,capture,key,input,text,click}=ui;
  let page=ctx.page,frame=ctx.frame;
  const normalCases=[...representatives,...inventory.filter(c=>['flowchart-elk','mindmap','sankey','packet','railroad-beta','wardley-beta','requirementDiagram','gitGraph'].includes(c.id))];
  const count=normalCases.length;
  const normal=()=>documentFor(normalCases);
  const images=()=>frame.waitForFunction(n=>document.querySelectorAll('.mermaid-image').length===n&&[...document.querySelectorAll('.mermaid-image')].every(e=>e.complete&&e.naturalWidth>0),{},count);
  await refresh(normal());await images();
  // Track every job and URL after a settled baseline. No app-only counters stand in for cleanup.
  await frame.evaluate(()=>{
    const Native=Worker,create=URL.createObjectURL,revoke=URL.revokeObjectURL;
    window.mmLive=new Set();window.mmURLs=new Set();window.mmCreated=0;window.mmPeak=0;
    window.Worker=class extends Native{constructor(...a){super(...a);window.mmCreated++;window.mmLive.add(this);window.mmPeak=Math.max(window.mmPeak,window.mmLive.size);}terminate(){window.mmLive.delete(this);return super.terminate();}};
    URL.createObjectURL=function(...a){const u=create.apply(this,a);window.mmURLs.add(u);return u;};
    URL.revokeObjectURL=function(u){window.mmURLs.delete(u);return revoke.call(this,u);};
  });
  for(const m of ['light','dark']){
    await mode(m);const b=await locate('.mermaid summary');center(b,click);await frame.waitForFunction(()=>document.querySelector('.mermaid details').open);key('space');await frame.waitForFunction(()=>!document.querySelector('.mermaid details').open);
    const focus=await frame.evaluate(()=>{const n=document.querySelector('.mermaid summary'),c=getComputedStyle(n);return {active:document.activeElement===n,width:parseFloat(c.outlineWidth),color:c.outlineColor,paper:getComputedStyle(document.body).backgroundColor};});
    check(m+' source disclosure is keyboard focused',focus.active&&focus.width>=2,focus);
    const shot=await capture('source-focus-'+m),pixels=ink(shot,crop({x:b.x-6,y:b.y-6,w:b.w+12,h:b.h+12})),color=focus.color.match(/\d+/g).map(Number);let strokes=0;
    for(let i=0;i<pixels.length;i+=3)if(color.every((v,j)=>Math.abs(v-pixels[i+j])<=1))strokes++;
    const hex=c=>'#'+c.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    check(m+' focus ring is painted with contrast',strokes>=20&&contrast(hex(focus.color),hex(focus.paper))>=3,{strokes});
    key('Return');await frame.waitForFunction(()=>document.querySelector('.mermaid details').open);
    check(m+' source disclosure retains exact original diagram',await frame.evaluate(()=>document.querySelector('.mermaid code').textContent)===representatives[0].source+'\n');
    const code=await locate('.mermaid pre','start');text(await capture('source-open-'+m),/flowchart LR/i,crop({...code,h:100}));await locate('.mermaid summary');key('Return');
  }
  for(const p of ['commonmark','technical','github']){
    await profile(p);
    check(p+' gates the mixed families and layouts without altering source',await frame.evaluate(({p,n})=>document.querySelectorAll('.mermaid-image').length===(p==='commonmark'?0:n)&&document.querySelectorAll('code.language-mermaid').length===n,{p,n:count}));await capture('profile-'+p);
  }
  const raw='\uFEFF'+normal().replaceAll('\n','\r\n');await refresh(raw);await images();check('raw acquisition preserves complete BOM and CRLF',await page.evaluate(()=>document.querySelector('#raw').textContent)===raw);
  const heading=await locate('h1');input('mousemove',Math.round(heading.x+4),Math.round(heading.y+15),'mousedown','1','mousemove','--sync',Math.round(heading.x+200),Math.round(heading.y+15),'mouseup','1');
  const selected=await frame.evaluate(()=>getSelection().toString());check('native selection holds a passage',selected.includes('Mermaid'),selected);
  const before=(await facts(page)).stamp.job,workers=await frame.evaluate(()=>window.mmCreated);await mode('light');await mode('dark');
  check('rapid palette changes preserve selection and create no jobs',selected===await frame.evaluate(()=>getSelection().toString())&&(await facts(page)).stamp.job===before&&workers===await frame.evaluate(()=>window.mmCreated));
  for(let i=0;i<3;i++)await refresh(normal().replace('Start','Newest '+i));
  check('selection holds the earlier diagram and newest-only update',await frame.evaluate(()=>decodeURIComponent(document.querySelector('.mermaid-image').src).includes('Start'))&&await page.evaluate(()=>!document.querySelector('#apply-update').hidden));await capture('selection-held');
  await press(page,'#apply-update');await images();check('Show latest applies only final revision',await frame.evaluate(()=>decodeURIComponent(document.querySelector('.mermaid-image').src).includes('Newest 2')));await capture('selection-applied');
  const instrument=async kind=>frame.evaluate(({kind,base})=>{
    const NativeWorker=Worker,NativeBlob=Blob;window.mmTicks=0;window.mmStopped=0;window.mmStopAt=0;window.mmProbe=undefined;window.releaseMM=undefined;window.mmReplayed=0;window.mmHandlerReplayed=0;
    if(kind==='loop'||kind==='network')window.Blob=class extends NativeBlob{constructor(parts,options){
      if(options?.type==='text/javascript'&&typeof parts[0]==='string'){
        const marker=kind==='loop'?parts[0].match(/const \w+ = \w+\.skipped\.length;(?=\s*const \w+ = drawWith\d*\()/)?.[0]:parts[0].match(/const \w+ = parseDocument\d*\(\w+, \w+\.profile\);/)?.[0];
        if(!marker||parts[0].split(marker).length!==2)throw Error('Unique actual Mermaid entry missing');
        const loop='let beat=performance.now();while(true){if(performance.now()-beat>25){self.postMessage({kind:"mm-tick"});beat=performance.now();}}';
        const network=`let denied=false;try{await fetch(${JSON.stringify(base+'/mermaid-worker-probe')});}catch{denied=true;}self.postMessage({kind:'mm-probe',denied,dom:typeof document!=='undefined',api:typeof chrome!=='undefined'&&!!chrome.runtime});`;
        parts=[parts[0].replace(marker,kind==='loop'?marker+loop:network+marker)];window.Blob=NativeBlob;
      }super(parts,options);}};
    window.Worker=class extends NativeWorker{
      held=false;heldData=undefined;
      set onmessage(handler){super.onmessage=event=>{if(this.heldData===event.data)window.mmHandlerReplayed++;handler?.call(this,event);};}
      get onmessage(){return super.onmessage;}
      constructor(...args){super(...args);window.Worker=NativeWorker;this.addEventListener('message',event=>{
        if(event.data.kind==='mm-tick')window.mmTicks++;
        if(event.data.kind==='mm-probe')window.mmProbe=event.data;
        if(event.data.kind!=='result')return;
        if(kind==='sparse')event.data.mermaid=Array(1);
        if(kind==='array-padding')event.data.mermaid.padding='x'.repeat(1000000);
        if(kind==='shadowed-entries')event.data.mermaid.entries=7;
        if(kind==='svg-padding')event.data.mermaid[0].padding='x'.repeat(1000000);
        if(kind==='error-padding')event.data.mermaid=[{kind:'error',message:'Source retained.',padding:'x'.repeat(1000000)}];
        if(kind==='failure')event.data.kind='error';
        if(kind==='hold'){
          if(!this.held){this.held=true;this.heldData=event.data;event.stopImmediatePropagation();window.releaseMM=()=>this.dispatchEvent(new MessageEvent('message',{data:this.heldData}));}
          else window.mmReplayed++;
        }
      });}
      terminate(){window.mmStopped++;window.mmStopAt=Date.now();return super.terminate();}
    };
  },{kind,base:f.base});
  const start=async()=>{await writeFile(f.file,normal());await press(page,'#refresh');};
  for(const scenario of ['cancel','deadline','sparse','array-padding','shadowed-entries','svg-padding','error-padding','failure']){
    await instrument(['cancel','deadline'].includes(scenario)?'loop':scenario);await start();
    if(['cancel','deadline'].includes(scenario))await frame.waitForFunction(()=>window.mmTicks>=3,{polling:10});
    if(scenario==='cancel'){await page.evaluate(()=>document.querySelector('#cancel').addEventListener('click',e=>{window.mmCancel={trusted:e.isTrusted,time:Date.now(),status:document.querySelector('#status').textContent};},{once:true,capture:true}));await press(page,'#cancel');}
    const status=scenario==='cancel'?'Rendering cancelled':scenario==='failure'?'Renderer worker failed':'Render deadline exceeded; worker terminated';
    await page.waitForFunction(status=>document.querySelector('#status').textContent===status,{},status);
    await delay(100);const ticks=await frame.evaluate(()=>window.mmTicks);await delay(200);
    const state=await frame.evaluate(()=>({ticks:window.mmTicks,stops:window.mmStopped,time:window.mmStopAt,images:document.querySelectorAll('.mermaid-image').length,workers:window.mmLive.size,urls:window.mmURLs.size}));
    check(scenario+' terminates real work and clears all workers/URLs',state.stops===1&&state.images===0&&state.workers===0&&state.urls===0&&state.ticks===ticks,state);
    if(scenario==='cancel'){const c=await page.evaluate(()=>window.mmCancel);check('trusted Cancel happens during draw-entry work before termination',c.trusted&&c.status==='Worker started'&&state.time>=c.time&&ticks>=3,c);}
    await capture(scenario+'-stopped');await press(page,'#refresh');await images();
    check(scenario+' identical-source explicit recovery works',await page.evaluate(()=>document.querySelector('#status').textContent)==='Rendered');
    if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');
  }
  await instrument('network');await refresh(normal());const probe=await frame.evaluate(()=>window.mmProbe);
  check('worker CSP blocks network with no DOM or extension API',probe?.denied&&!probe.dom&&!probe.api,probe);
  const frameProbe=await frame.evaluate(async base=>{let denied=false,parentDOM=false;try{await fetch(base+'/mermaid-frame-probe');}catch{denied=true;}try{parentDOM=!!parent.document.body;}catch{}return {denied,parentDOM,opaque:self.origin==='null',api:typeof chrome!=='undefined'&&!!chrome.runtime};},f.base);
  check('frame stays opaque without network/parent/extension authority',frameProbe.denied&&!frameProbe.parentDOM&&frameProbe.opaque&&!frameProbe.api,frameProbe);
  for(const change of ['source','profile','revoke','close']){
    await instrument('hold');await start();await frame.waitForFunction(()=>typeof window.releaseMM==='function');
    if(change==='source')await refresh(documentFor([{id:'fresh',source:'flowchart LR\nX[Fresh]-->Y[Revision]'}]));
    else if(change==='profile')await profile('commonmark');else await press(page,change==='revoke'?'#revoke':'#close');
    await frame.evaluate(()=>window.releaseMM());await delay(100);
    const state=await frame.evaluate(()=>({replayed:window.mmReplayed,handler:window.mmHandlerReplayed,text:document.querySelector('#document').textContent,images:document.querySelectorAll('.mermaid-image').length}));
    check(change+' stale replay reached the real handler exactly once',state.replayed===1&&state.handler===1,state);
    check(change+' cannot restore stale Mermaid presentation',change==='source'?state.text.includes('Fresh')&&state.images===1:state.images===0,state);await capture('stale-'+change);
    if(change==='profile')await profile('github');
    if(['revoke','close'].includes(change)){
      await page.evaluate(url=>{document.querySelector('#source').value=url;},f.fileURL);await press(page,'#open');await ctx.ready(page);
    }
    await refresh(normal());await images();
  }
  const cleanup=await frame.evaluate(()=>({workers:window.mmLive.size,urls:window.mmURLs.size,created:window.mmCreated,peak:window.mmPeak}));
  check('repeated failure/recovery and held updates do not accumulate workers or blob URLs',cleanup.workers===0&&cleanup.urls===0&&cleanup.peak===1&&cleanup.created>10,cleanup);report.qualification.lifecycle=cleanup;
  // A second source/reader has its own workers, settings, source and diagram state.
  const otherFile=join(dirname(f.file),'other-mermaid.md'),otherRaw='# Other document\n\n'+fence('pie\n"Separate" : 1');await writeFile(otherFile,otherRaw);
  const otherLocal=await s.browser.newPage();await otherLocal.goto(pathToFileURL(otherFile).href);await otherLocal.waitForFunction(()=>document.body?.hidden===true);
  const other=await actionReader(s,name,otherLocal,undefined,async()=>{await front(otherLocal);key('alt+shift+k');});await ctx.ready(other);const otherFrame=await other.renderer();
  await front(page);await profile('commonmark');await press(page,'#close');
  check('closing/profile changes in one reader do not affect the other document',await otherFrame.evaluate(()=>document.querySelector('h1').textContent==='Other document'&&document.querySelector('.mermaid-image')?.complete)&&await other.evaluate(()=>document.querySelector('#profile').value)==='github');await front(other);await capture('two-documents-isolated');await other.close();await otherLocal.close();
  // Offline must precede fresh acquisition/rendering, not merely inspection of cached images.
  const offline=async(p,on)=>{if(name==='chrome')await p.setOfflineMode(on);else{await p.driver.setContext('chrome');try{await p.driver.executeScript('Services.io.offline=arguments[0]',on);}finally{await p.driver.setContext('content');}}};
  await writeFile(f.file,normal().replace('Start','Offline'));await offline(local,true);await front(local);await reloadPreview(local,()=>key('ctrl+r'));frame=await ctx.previewFrame();ctx.setView(local,frame,'preview');
  check('fresh preview acquisition starts offline',await local.evaluate(()=>!navigator.onLine));
  await images();
  for(const m of ['light','dark']){
    await ctx.mode(m);const b=await ctx.locate('.mermaid-image'),svg=await frame.evaluate(()=>decodeURIComponent(document.querySelector('.mermaid-image').src.split(',').slice(1).join(','))),d=await frame.evaluate(inspectDiagramSVG,svg),t=d.texts.find(t=>t.text==='Offline'),[vx,vy,vw]=d.viewBox,k=b.w/vw;
    assert.ok(t,'Offline source was not freshly drawn');
    text(await capture('offline-preview-'+m),/Offline/i,crop({x:b.x+(t.box.x-vx)*k-4,y:b.y+(t.box.y-vy)*k-4,w:t.box.w*k+8,h:t.box.h*k+8}),7);
  }
  page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await offline(page,true);await ctx.ready(page);await front(page);frame=await page.renderer();ctx.setView(page,frame,'reader');
  await ctx.refresh(normal().replace('Start','Fresh offline'));await images();check('offline reader draws fresh source',await page.evaluate(()=>!navigator.onLine)&&await frame.evaluate(()=>decodeURIComponent(document.querySelector('.mermaid-image').src).includes('Fresh offline')));await capture('offline-reader');await offline(page,false);await offline(local,false);
  // Reinstall/reload these same local artifacts. This is not a store-version upgrade or ESR claim.
  await page.close();await front(s.page);
  if(name==='firefox'){await s.page.driver.installAddon(resolve('dist/markkind-firefox.xpi'),true);}
  else {const manage=await s.browser.newPage();await manage.goto('chrome://extensions/');await manage.evaluate(id=>new Promise((resolve,reject)=>chrome.developerPrivate.reload(id,{},()=>chrome.runtime.lastError?reject(Error(chrome.runtime.lastError.message)):resolve())),s.id);await manage.close();}
  const installed=await s.browser.newPage();await installed.goto(s.url);
  await installed.waitForFunction(()=>document.querySelector('#status')?.textContent==='Sandbox ready');
  const loaded=await installed.evaluate(async()=>{const result={};for(const name of ['renderer.js','file-tab.js']){const bytes=await(await fetch(chrome.runtime.getURL(name))).arrayBuffer();result[name]=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');}return result;});
  check('local package reload/update serves the exact tested Mermaid bundles',Object.entries(loaded).every(([p,h])=>report.identity.files[p]===h),loaded);report.qualification.installUpdate={kind:name==='chrome'?'same-unpacked-build reload':'same-XPI temporary update',loaded};await installed.close();
  await front(local);await reloadPreview(local,()=>key('ctrl+r'));frame=await ctx.previewFrame();ctx.setView(local,frame,'preview');await images();await capture('post-update-real-diagrams');
  // Leave a live reader for the common caller's deterministic shutdown.
  page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await ctx.ready(page);ctx.setView(page,await page.renderer(),'reader');
}
