// Installed D2 diagrams, from local Markdown through the actual display.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
const diagram='direction: right\nClient -> Service: fetch\nService -> Database\nDatabase.shape: cylinder';
const block=body=>'```d2\n'+body+'\n```\n\n';
export async function d2Visual({name,s,f,report},{capture,check,click,key,text,hit}) {
  let source='# Local system\n\n'+block(diagram)+block('x ->')+block('x.icon: '+f.base+'/d2-icon.png')+block('East <-> West')+block('excess');
  await writeFile(f.file,source);
  report.fixtureSHA256=createHash('sha256').update(source).digest('hex');report.requests=f.requests;
  await fileAccess(s,name,true);
  const front=async p=>{if(name==='chrome')await p.bringToFront();else await p.focus();await preparePermission(s,name);};
  const press=async(p,sel)=>{await p.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),sel);center(await screenBox(p,sel),click);};
  const facts=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const ready=p=>p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  const local=await s.browser.newPage();
  await local.goto(f.fileURL);await local.waitForFunction(()=>document.body.hidden);await front(local);
  async function previewFrame() {
    if(name==='chrome') {const fr=await local.waitForFrame(fr=>fr.url().includes('/renderer.html#'));return {evaluate:fr.evaluate.bind(fr),waitForFunction:(fn,options={},...args)=>fr.waitForFunction(fn,{polling:50,...options},...args)};}
    const fr={evaluate:async(fn,...args)=>{await local.focus();await local.driver.switchTo().frame(0);try{return await local.driver.executeScript(`return (${fn.toString()})(...arguments)`,...args);}finally{await local.driver.switchTo().defaultContent();}}};
    fr.waitForFunction=(fn,options={},...args)=>local.driver.wait(()=>fr.evaluate(fn,...args),options.timeout??10000,fn.toString());return fr;
  }
  let page=local,frame=await previewFrame();
  async function locate(selector) {
    await page.evaluate(()=>document.querySelector('iframe').scrollIntoView({block:'center',behavior:'instant'}));
    const b=await frame.evaluate(sel=>{const node=document.querySelector(sel);node.scrollIntoView({block:'center',behavior:'instant'});const r=node.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};},selector);
    const outer=await screenBox(page,'iframe');return {...b,x:b.x+outer.x,y:b.y+outer.y};
  }
  async function mode(value) {
    await press(page,'#theme');key(value==='light'?'Home':'End');key('Return');await frame.waitForFunction(m=>document.documentElement.dataset.theme===m,{},value);
  }
  async function verify(label,m) {
    const captions=await frame.evaluate(()=>[...document.querySelectorAll('figure figcaption')].map(c=>c.textContent));
    check(label+' diagrams and retained source',captions.length===5&&captions[0]==='D2 diagram'&&captions[3]==='D2 diagram'&&[1,2,4].every(i=>captions[i].includes('Source retained')),captions);
    await mode(m);
    await frame.waitForFunction(m=>[...document.querySelectorAll('.d2-image')].every(i=>i.dataset.d2Theme===m&&i.complete&&i.naturalWidth),{},m);
    const state=await frame.evaluate(()=>[...document.querySelectorAll('.d2-image')].map(img=>{
      const xml=decodeURIComponent(img.src.split(',')[1]),doc=new DOMParser().parseFromString(xml,'image/svg+xml');
      return {size:[img.naturalWidth,img.naturalHeight],labels:[...doc.querySelectorAll('text')].map(t=>t.textContent),heads:doc.querySelectorAll('polygon').length,inert:!/<(?:style|marker|mask|a|image|script|foreignObject)\b|href=|url\(/i.test(xml)};
    }));
    check(label+' directed and bidirectional arrows, exact labels and passive output',state.length===2&&state.every(s=>s.heads===2&&s.inert)&&state[0].labels.join(',')==='Client,Service,Database,fetch'&&state[0].size.join(',')==='544,168',state);
    const b=await locate('.d2-image'),shot=await capture(label);
    check(label+' diagram fits',b.x>=0&&b.y>=0&&b.x+b.w<=1400&&b.y+b.h<=1200&&b.w===544&&b.h===168,b);
    const region=(x,y,w,h)=>crop({x:b.x+x,y:b.y+y,w,h});
    text(shot,/\bDatabase\b/i,region(414,82,100,28),7,['-colorspace','gray','-auto-level',...(m==='dark'?['-negate']:[]),'-bordercolor','white','-border','12']);
    const target=m==='light'?[13,50,178]:[203,166,247];
    const paper=m==='light'?[255,255,255]:[30,30,46];
    // A 1.5px shaft centered on a pixel boundary paints two 75% rows.
    const count=(x,y,w,h)=>{
      const pixels=ink(shot,region(x,y,w,h));let hits=0;
      for(let i=0;i<pixels.length;i+=3){
        const alpha=(pixels[i]-paper[0])/(target[0]-paper[0]);
        if(alpha>=0.6&&alpha<=1.02&&target.every((v,j)=>Math.abs(pixels[i+j]-paper[j]-alpha*(v-paper[j]))<=3))hits++;
      }
      return hits;
    };
    const samples=[count(328,81,50,6),count(398,78,9,12),count(328,68,50,6)];
    check(label+' connector shaft, arrowhead and blank control',samples[0]>=35&&samples[1]>=25&&samples[2]===0,samples);
  }
  const ordinary=()=>frame.evaluate(()=>!document.querySelector('.d2-image,figure[data-d2]')&&document.querySelectorAll('pre code.language-d2').length===5);
  check('GitHub-style preview keeps ordinary code',await ordinary());
  await press(local,'#profile');key('End');key('Return');
  await local.waitForFunction(()=>document.querySelector('#profile').value==='technical'&&!document.querySelector('#profile').hasAttribute('aria-busy'));
  for(const m of ['light','dark'])await verify('preview-'+m,m);
  center(await locate('.d2 summary'),click);await frame.waitForFunction(()=>document.querySelector('.d2 details').open);
  check('exact diagram source',await frame.evaluate(()=>document.querySelector('.d2 code').textContent)===diagram+'\n');
  key('space');await frame.waitForFunction(()=>!document.querySelector('.d2 details').open);
  page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await ready(page);await front(page);frame=await page.renderer();await press(page,'#pause');
  async function profile(value) {
    if(await page.evaluate(()=>document.querySelector('#profile').value)===value)return;
    const before=(await facts(page)).stamp.job;await press(page,'#profile');key(value==='technical'?'End':'Home');if(value==='commonmark')key('Down');key('Return');
    await page.waitForFunction((v,j)=>document.querySelector('#profile').value===v&&document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},value,before);
  }
  async function refresh(value=source) {
    const before=(await facts(page)).stamp.job;source=value+'\r\n';await writeFile(f.file,source);await press(page,'#refresh');
    await page.waitForFunction(j=>document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},before);
    if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');
  }
  for(const p of ['github','commonmark']) {
    await profile(p);check(p+' keeps ordinary code',await ordinary());
  }
  await profile('technical');
  for(const m of ['light','dark'])await verify('technical-'+m,m);
  await frame.evaluate(base=>{
    const Native=Worker;
    window.Worker=class extends Native {
      constructor(...args){
        super(...args);window.Worker=Native;
        this.addEventListener('message',({data})=>{
          if(data.kind!=='result')return;
          data.d2[0].dark=`<svg xmlns="http://www.w3.org/2000/svg"><svg viewBox="0 0 12 12"><image href="${base}/unsafe-d2.png"/></svg></svg>`;
        });
      }
    };
  },f.base);
  await refresh('# Output control\n\n'+block(diagram));
  check('unsafe alternate palette rejects the whole diagram',await frame.evaluate(()=>!document.querySelector('.d2-image')&&document.querySelector('.d2 figcaption')?.textContent.includes('SVG safety checks')&&!!document.querySelector('.d2 pre')));
  const offline=async(p,on)=>{if(name==='chrome')await p.setOfflineMode(on);else{await p.driver.setContext('chrome');try{await p.driver.executeScript('Services.io.offline=arguments[0]',on);}finally{await p.driver.setContext('content');}}};
  await offline(page,true);await refresh('# Offline\n\n'+block('Worker -> Offline'));
  check('offline new bytes',await page.evaluate(()=>!navigator.onLine)&&await frame.evaluate(()=>decodeURIComponent(document.querySelector('.d2-image')?.src??'').includes('>Offline</text>')));
  await offline(page,false);
  await nestedWorker({name,f,page,frame,facts,press,check,refresh,capture,text,locate});
  check('no fixture network requests',!f.requests.length,f.requests);
  await page.close();
  // A web preview runs the renderer in a data document, not the packaged sandbox page.
  f.setContent(()=>'# Web system\n\n'+block(diagram));
  await local.goto(f.base+'/login');await local.goto(f.base+'/doc.md');await front(local);key('alt+shift+m');
  await local.waitForFunction(()=>document.body.hidden,{timeout:8000,polling:50});await front(local);
  // The page cannot reach these controls: they are in a closed shadow root. Click the
  // painted selector instead, found by its text in the toolbar.
  const raw=await screenBox(local,'#markkind-preview > header > button');
  hit(await capture('web-preview-toolbar'),/GitHub-style/i,640,40,0,Math.round(raw.y+raw.h/2-20),7);key('End');key('Return');
  const painted=()=>{const i=document.querySelector('.d2-image');return i?.complete&&i.naturalWidth?decodeURIComponent(i.src).match(/<text[^>]*>[^<]+/g).map(t=>t.replace(/.*>/,'')).join(','):'';};
  let labels='';
  if(name==='chrome'){const fr=await local.waitForFrame(fr=>fr.url().startsWith('data:text/html'));await fr.waitForFunction(()=>document.querySelector('.d2-image')?.naturalWidth,{polling:50,timeout:8000});labels=await fr.evaluate(painted);}
  else {
    await local.focus();await local.driver.switchTo().frame(0);await local.driver.switchTo().frame(0);
    try{labels=await local.driver.wait(()=>local.driver.executeScript(`return (${painted})()`),8000,'web preview diagram');}finally{await local.driver.switchTo().defaultContent();}
  }
  check('web preview renders the same diagram',labels==='Client,Service,Database,fetch',labels);
  text(await capture('web-preview'),/Database/i,'1100x700+20+120',11,['-colorspace','gray','-negate']);
  check('web preview reads the source once and nothing else',f.requests.map(r=>r.path).filter(p=>p!=='/favicon.ico').join(',')==='/login,/doc.md',f.requests);
  await local.close();
}

// D2 starts its own worker inside the document worker. Observe that inner worker
// over a direct port, so a dead relay cannot be mistaken for a stopped engine.
async function nestedWorker({name,f,page,frame,facts,press,check,refresh,capture,text,locate}) {
  const instrument=mode=>frame.evaluate(({mode,url})=>{
    const NativeBlob=Blob,NativeWorker=Worker;
    window.d2Ticks=0;window.d2Probe=undefined;
    const inner=`(()=>{let port;self.addEventListener('message',e=>{
      if(e.data?.type==='d2-port'){port=e.data.port;e.stopImmediatePropagation();
        (async()=>{let denied=false,evalDenied=false,importDenied=false;
          try{await fetch(${JSON.stringify(url)});}catch{denied=true;}
          try{(0,eval)('1');}catch{evalDenied=true;}
          try{importScripts(${JSON.stringify(url)}+'.js');}catch{importDenied=true;}
          port.postMessage({denied,evalDenied,importDenied,dom:typeof document!=='undefined',api:!!(globalThis.chrome?.runtime||globalThis.browser?.runtime)});})();
      } else if(${mode!=='probe'}&&e.data?.type===${JSON.stringify(mode==='startup'?'init':'compile')}){
        let beat=performance.now();while(true)if(performance.now()-beat>25){port.postMessage('tick');beat=performance.now();}
      }});})();\n`;
    const outer=`(()=>{let port;const NativeBlob=Blob,NativeWorker=Worker,later=setTimeout;
      self.addEventListener('message',e=>{
        if(e.data?.type==='d2-port'){port=e.data.port;e.stopImmediatePropagation();}
        // Only the hard-stop controls ignore the finish message and layout timer.
        else if(${mode==='cancel'||mode==='deadline'}&&e.data?.kind==='finish')e.stopImmediatePropagation();
      });
      function onReady(e) {
        if(e.data?.type==='ready' && ${mode==='cancel'||mode==='deadline'}) {
          self.setTimeout=()=>{self.setTimeout=later;return 0;};
        }
      }
      self.Blob=class extends NativeBlob{constructor(parts,o){super(o?.type==='text/javascript;charset=utf-8'?[${JSON.stringify(inner)},...parts]:parts,o);}};
      self.Worker=class extends NativeWorker{constructor(...a){super(...a);this.addEventListener('message',onReady);this.postMessage({type:'d2-port',port},[port]);}};
    })();\n`;
    window.Blob=class extends NativeBlob{constructor(parts,o){if(o?.type==='text/javascript'){parts=[outer,...parts];window.Blob=NativeBlob;}super(parts,o);}};
    window.Worker=class extends NativeWorker{constructor(...a){
      super(...a);window.Worker=NativeWorker;const channel=new MessageChannel();
      channel.port1.onmessage=({data})=>{if(data==='tick')window.d2Ticks++;else window.d2Probe=data;};
      this.postMessage({type:'d2-port',port:channel.port2},[channel.port2]);
    }};
  },{mode,url:f.base+'/d2-worker-network'});
  await instrument('probe');await refresh('# Inner worker\n\n'+block(diagram));
  await frame.waitForFunction(()=>window.d2Probe);
  const probe=await frame.evaluate(()=>window.d2Probe);
  check('nested engine worker has no network, eval, script import, DOM or extension API',probe.denied&&probe.evalDenied&&probe.importDenied&&!probe.dom&&!probe.api,probe);
  check('instrumented engine still renders',await frame.evaluate(()=>document.querySelector('.d2-image')?.naturalWidth)===544);
  // The caption tells a slow engine from a rejected diagram when this fails.
  async function recovered(label) {
    const seen=await frame.evaluate(()=>({width:document.querySelector('.d2-image')?.naturalWidth,caption:document.querySelector('.d2 figcaption')?.textContent}));
    check(label,seen.width===544,seen);
  }
  // A page left open while the computer sleeps has a clock behind its new workers.
  const setClock=behind=>{if(behind)Object.defineProperty(performance,'timeOrigin',{value:performance.timeOrigin-600000,configurable:true});else delete performance.timeOrigin;};
  await page.evaluate(setClock,true);await frame.evaluate(setClock,true);
  await refresh('# After sleep\n\n'+block(diagram));
  await recovered('a page clock ten minutes behind does not expire the engine');
  await page.evaluate(setClock,false);await frame.evaluate(setClock,false);
  // Delay dispatch after the controller arms its timer. A renderer-relative
  // startup budget would miss the deadline and discard the whole document.
  await instrument('startup');
  await page.evaluate(()=>{
    const send=MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage=function(message,...args){
      if(message?.kind!=='render')return send.call(this,message,...args);
      MessagePort.prototype.postMessage=send;
      const start=performance.now();
      setTimeout(()=>{window.dispatchDelay=performance.now()-start;send.call(this,message,...args);},800);
    };
  });
  await refresh('# Startup fallback\n\n'+block(diagram));
  const delay=await page.evaluate(()=>window.dispatchDelay);
  const stalled=await frame.evaluate(()=>({ticks:window.d2Ticks,source:document.querySelector('.d2 pre')?.textContent,caption:document.querySelector('.d2 figcaption')?.textContent}));
  check('stalled initialization preserves the document after late dispatch',delay>=750&&stalled.ticks>=3&&stalled.source===diagram+'\n'&&stalled.caption==='D2 did not finish. Source retained.',{delay,...stalled});
  const heading=await locate('h1');
  text(await capture('startup-fallback'),/Startup fallback/i,crop(heading),7);
  await refresh('# Recovered startup\n\n'+block(diagram));
  await recovered('startup timeout recovers');
  for(const [mode,status] of [['cancel','Rendering cancelled'],['deadline','Render deadline exceeded; worker terminated'],['engine-limit','Rendered']]) {
    const job=(await facts(page)).stamp.job;
    await instrument(mode);await writeFile(f.file,`# Inner ${mode}\n\n`+block(diagram)+block('East -> West'));await press(page,'#refresh');
    await frame.waitForFunction(()=>window.d2Ticks>=3);
    if(mode==='cancel')await press(page,'#cancel');
    await page.waitForFunction((s,j)=>document.querySelector('#status').textContent===s&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{timeout:8000},status,job);
    // One limit covers the whole batch: a later fence must not restart the engine.
    // Chrome lets a busy worker started by another worker run for two more seconds before
    // forcing it to stop, whether its parent is terminated or terminates it. Firefox does not.
    const grace=name==='chrome'?2500:150;
    await new Promise(r=>setTimeout(r,grace));const ticks=await frame.evaluate(()=>window.d2Ticks);
    await new Promise(r=>setTimeout(r,400));
    const state=await frame.evaluate(()=>({ticks:window.d2Ticks,images:document.querySelectorAll('.d2-image').length,sources:[...document.querySelectorAll('.d2 pre')].map(p=>p.textContent)}));
    check(mode+' stops the synchronous nested engine',ticks>=3&&state.ticks===ticks&&state.images===0&&(mode!=='engine-limit'||state.sources.join()===diagram+'\n,East -> West\n'),{...state,before:ticks,grace});
    await refresh(`# Recovered ${mode}\n\n`+block(diagram));
    await recovered(mode+' recovers with a fresh diagram');
  }
}
