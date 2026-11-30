// Normal installed extensions, native input and whole-display pixels, not a web-page proxy.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
import { contrast } from '../src/theme.ts';
const hash=s=>createHash('sha256').update(s).digest('hex');
import {block, point, topology, shared, invalid} from './topojson-cases.mjs';
const feature=(geometry,name)=>topology({...geometry,properties:{name}});

export async function topoJSONVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text,input}=ui;
  const fixture=await readFile(new URL('./fixtures/r5d-topojson.md',import.meta.url),'utf8');
  const long=Array.from({length:40},(_,i)=>`## Watch ${i}\n\nThe harbor watch ${i} stays steady.\n\n`).join('');
  let source='\uFEFF'+fixture.replace('(/never-chart.png)',`(${f.base}/never-chart.png)`).replace('## Reading berth',long+'## Reading berth').replaceAll('\n','\r\n');
  const normal=source;await writeFile(f.file,source);
  report.fixture={path:'tests/fixtures/r5d-topojson.md',sha256:hash(source),BOM:true,CRLF:true};report.fixtureRequests=f.requests;report.geometryReadings={};
  await fileAccess(s,name,true);
  const front=async p=>{if(name==='chrome')await p.bringToFront();else await p.focus();await preparePermission(s,name);};
  const press=async(p,sel)=>{await p.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),sel);center(await screenBox(p,sel),click);};
  const facts=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const ready=p=>p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  const local=await s.browser.newPage();await local.goto(f.fileURL);await local.waitForFunction(()=>document.body.hidden);await front(local);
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
  const imageReady=()=>frame.waitForFunction(()=>document.querySelector('.geojson-image')?.complete && document.querySelector('.geojson-image')?.naturalWidth===640);
  async function geometry(label,m) {
    await imageReady();const b=await locate('.geojson-image'),shot=await capture(label+'-geometry');
    check(label+' image fits on the whole display',b.x>=0&&b.y>=0&&b.x+b.w<=1400&&b.y+b.h<=1200,b);
    const rgb=hex=>hex.slice(1).match(/../g).map(n=>parseInt(n,16));
    const palette=m==='light'?{point:'#a02e55',line:'#155db0',area:'#d8e9dd',edge:'#29613e',paper:'#ffffff'}:{point:'#ff9dbd',line:'#80baff',area:'#334d3e',edge:'#8cd4a1',paper:'#20252b'};
    const samples=[['northwest point',152,32,'point'],['east point',488,158,'point'],['west route slope',236,347,'line'],['east route slope',404,347,'line'],['route low vertex',320,368,'line'],['polygon interior',383,200,'area'],['polygon hole',320,200,'paper'],['outside polygon',446,200,'paper'],['polygon east edge',404,200,'edge']];
    const scale=(b.w-2)/640,readings={};
    for(const [part,x,y,color] of samples) {
      const region={x:b.x+1+x*scale-3,y:b.y+1+y*scale-3,w:7,h:7},pixels=ink(shot,crop(region)),expected=rgb(palette[color]);let n=0;
      for(let i=0;i<pixels.length;i+=3)if(expected.every((v,j)=>Math.abs(pixels[i+j]-v)<=2))n++;
      check(label+' paints '+part,n>=(['paper','area'].includes(color)?30:5),{region,matching:n,color:palette[color]});readings[part]={matching:n,color:palette[color]};
    }
    const semantic=await frame.evaluate(()=>({alt:document.querySelector('.geojson-image').alt,description:document.querySelector('.geojson>p').textContent,labels:[...document.querySelectorAll('.geojson-features li')].map(n=>n.textContent),active:!!document.querySelector('#document svg,#document script,#document iframe,.geojson-features a,.geojson-features img')}));
    check(label+' describes projection, exact bounds and numbered features',semantic.alt===semantic.description && semantic.alt.includes('longitude -8 to 8, latitude -8 to 8') && semantic.alt.includes('North up, east right') && semantic.labels.length===4 && semantic.labels[3].includes('1 hole') && !semantic.active,semantic);
    const labels=await locate('.geojson-features'),labelShot=await capture(label+'-labels');
    for(const re of [/North beacon/i,/East buoy/i,/Southern route/i,/Harbor reserve/i])text(labelShot,re,crop(labels));
    report.geometryReadings[label]={file:shot.split('/').pop(),samples:readings,description:semantic.description};
  }
  async function disclosure(label) {
    const b=await locate('.geojson summary');center(b,click);await frame.waitForFunction(()=>document.querySelector('.geojson details').open);
    key('space');await frame.waitForFunction(()=>!document.querySelector('.geojson details').open);
    const focus=await frame.evaluate(()=>{const el=document.querySelector('.geojson summary'),c=getComputedStyle(el);return {active:document.activeElement===el,width:parseFloat(c.outlineWidth),color:c.outlineColor,paper:getComputedStyle(document.body).backgroundColor};});
    check(label+' native source summary is keyboard focused with a ring',focus.active&&focus.width>=2,focus);
    const shot=await capture(label+'-source-focus'),r={x:b.x-6,y:b.y-6,w:b.w+12,h:b.h+12},pixels=ink(shot,crop(r)),rgb=focus.color.match(/\d+/g).map(Number);let ring=0;
    for(let i=0;i<pixels.length;i+=3)if(rgb.every((v,j)=>Math.abs(pixels[i+j]-v)<=1))ring++;
    const hex=c=>'#'+c.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    check(label+' focus is painted and contrasting',ring>=20&&contrast(hex(focus.color),hex(focus.paper))>=3,{ring});
    key('Return');await frame.waitForFunction(()=>document.querySelector('.geojson details').open);
    const code=await locate('.geojson pre');text(await capture(label+'-source-open'),/Topology/i,crop({...code,h:Math.min(code.h,250)}));
    check(label+' source disclosure retains exact fence text',await frame.evaluate(()=>document.querySelector('.geojson pre code').textContent)===fixture.match(/```topojson\n([\s\S]*?)\n```/)[1]+'\n');
    await locate('.geojson summary');key('Return');await frame.waitForFunction(()=>!document.querySelector('.geojson details').open);
  }
  for(const m of ['light','dark']){await mode(m);await geometry('preview-'+m,m);await disclosure('preview-'+m);}
  check('direct preview keeps the file URL',await local.evaluate(()=>location.href)===f.fileURL);
  const native=await local.evaluate(()=>document.body.textContent);await press(local,'#markkind-preview button');await local.waitForFunction(()=>!document.body.hidden);
  check('Show raw file restores the native snapshot',await local.evaluate(()=>document.body.textContent)===native);
  text(await capture('preview-raw'),/Harbor topology notebook/i,'1280x280+0+90');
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
  for(const p of ['github','technical']) {
    await profile(p);for(const m of ['light','dark']){await mode(m);await geometry(p+'-'+m,m);}
    check(p+' keeps highlighting, profile syntax and TOC',await frame.evaluate(p=>!!document.querySelector('.syntax-keyword')&&document.querySelectorAll('.admonition').length===(p==='technical'?1:0)&&document.querySelectorAll('dt').length===(p==='technical'?1:0)&&!!document.querySelector('[id="reader:contents"] nav a'),p));
    check(p+' raw source preserves BOM and CRLF',await page.evaluate(()=>document.querySelector('#raw').textContent)===source);
  }
  await disclosure('reader');await profile('commonmark');
  check('CommonMark keeps TopoJSON as exact code with no map',await frame.evaluate(()=>!document.querySelector('.geojson-image')&&document.querySelector('code.language-topojson').textContent.includes('Topology')));
  const commonSource=await locate('pre:has(code.language-topojson)');
  text(await capture('commonmark-source'),/Topology/i,crop({...commonSource,h:Math.min(commonSource.h,250)}));
  await profile('technical');
  // Native selection holds maps, labels and the outline together, including a palette change.
  const labelBox=await locate('.geojson-features li');
  input('mousemove',Math.round(labelBox.x+3),Math.round(labelBox.y+12),'mousedown','1','mousemove','--sync',Math.round(labelBox.x+110),Math.round(labelBox.y+12),'mouseup','1');
  const selected=await frame.evaluate(()=>getSelection().toString());check('native drag selects a feature description',selected.includes('North'),selected);
  const before=(await facts(page)).stamp.job,scroll=await frame.evaluate(()=>scrollY);
  await mode('light');check('theme preserves selection and does not start a worker job',selected===await frame.evaluate(()=>getSelection().toString())&&(await facts(page)).stamp.job===before&&Math.abs(scroll-await frame.evaluate(()=>scrollY))<2);
  const litImage=await frame.evaluate(()=>document.querySelector('.geojson-image').src);
  await refresh(source.replace('North beacon','Northern beacon').replace('[0,32]','[2,32]'));
  check('selection holds the original map and labels',await frame.evaluate(()=>document.querySelector('.geojson-features').textContent.includes('North beacon'))&&await frame.evaluate(()=>document.querySelector('.geojson-image').src)===litImage&&selected===await frame.evaluate(()=>getSelection().toString()));
  await capture('selection-held');await press(page,'#apply-update');await frame.waitForFunction(()=>document.querySelector('.geojson-features').textContent.includes('Northern beacon'));
  check('Show latest replaces map and descriptions atomically',await frame.evaluate(()=>document.querySelector('.geojson-image').src)!==litImage);await capture('selection-applied');
  await locate('#reading-berth');const oldPosition=await frame.evaluate(()=>({y:scrollY,top:document.querySelector('#reading-berth').getBoundingClientRect().top}));await capture('position-before');
  await refresh(source.replace('## Watch 0','New text above the current passage.\r\n\r\n## Watch 0'));
  const newPosition=await frame.evaluate(()=>({y:scrollY,top:document.querySelector('#reading-berth').getBoundingClientRect().top}));
  check('refresh preserves the long-document reading position',oldPosition.y>1000&&Math.abs(oldPosition.top-newPosition.top)<2,{oldPosition,newPosition});await capture('position-after');
  if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Resume')))await press(page,'#pause');
  source=source.replace('Northern beacon','Live beacon');await writeFile(f.file,source);await frame.waitForFunction(()=>document.querySelector('.geojson-features').textContent.includes('Live beacon'));
  check('live reload keeps Technical and exact acquisition',await page.evaluate(()=>document.querySelector('#profile').value)==='technical'&&await page.evaluate(()=>document.querySelector('#raw').textContent)===source);await press(page,'#pause');

  const hostile='<img src="'+f.base+'/geo-label" onerror="alert(1)">';
  await refresh('# Inert geography\n\n'+block(feature({type:'Point',coordinates:[12,34]},hostile))+'\n'+block(topology({type:'LineString',arcs:[0],properties:{name:'שלום עולם'}},[[[0,0],[1,1]]])));
  const labels=await frame.evaluate(()=>[...document.querySelectorAll('.geojson-features li')].map(n=>n.textContent));
  check('hostile and RTL labels remain inert text',labels[0].startsWith(hostile)&&labels[1].startsWith('שלום עולם')&&await frame.evaluate(()=>!document.querySelector('.geojson-features img,.geojson-features a,.geojson-features [onerror]')&&!window.compromised),labels);
  const hb=await locate('.geojson-features');text(await capture('hostile-label'),/img src|onerror/i,crop(hb));
  // Shared boundary is traversed in opposite directions by two adjacent polygons.
  await refresh('# Shared districts\n\n'+block(shared));
  async function sharedGeometry(view) {
   for(const m of ['light','dark']) {
    await mode(m);await imageReady();const b=await locate('.geojson-image'),shot=await capture(view+'-shared-arcs-'+m),scale=(b.w-2)/640;
    const palette=m==='light'?{area:[216,233,221],edge:[41,97,62],paper:[255,255,255]}:{area:[51,77,62],edge:[140,212,161],paper:[32,37,43]};
    for(const [label,x,y,color] of [['west district',236,200,'area'],['east district',404,200,'area'],['shared boundary',320,200,'edge'],['outside districts',510,200,'paper']]) {
      const pixels=ink(shot,crop({x:b.x+1+x*scale-3,y:b.y+1+y*scale-3,w:7,h:7}));let matching=0;
      for(let i=0;i<pixels.length;i+=3)if(palette[color].every((v,j)=>Math.abs(v-pixels[i+j])<=2))matching++;
      check(view+' '+m+' paints '+label+' from shared reversed arc',matching>=(color==='edge'?5:30),{matching});
    }
    const labels=await locate('.geojson-features');text(await capture(view+'-shared-labels-'+m),/West district.*East district/i,crop(labels));
   }
  }
  await sharedGeometry('reader');
  for(const [label,value,message] of invalid) {
    const raw=typeof value==='string'?value:JSON.stringify(value);await refresh('# Invalid topology\n\n'+block(raw));
    const state=await frame.evaluate(()=>({caption:document.querySelector('figure figcaption')?.textContent,source:document.querySelector('code.language-topojson')?.textContent,image:!!document.querySelector('.geojson-image')}));
    check(label+' has an exact readable source fallback and useful reason',state.source===raw+'\n'&&state.caption.toLowerCase().includes(message.toLowerCase())&&!state.image,state);
    const b=await locate('figure figcaption');text(await capture(label+'-fallback'),new RegExp(message+'.*Source retained','i'),crop(b));
  }
  await refresh('# Map count bound\n\n'+block(point).repeat(9));
  check('ninth map stays source after eight bounded maps',await frame.evaluate(()=>document.querySelectorAll('.geojson-image').length===8&&document.querySelectorAll('code.language-topojson').length===9&&document.querySelector('.engine-unavailable figcaption').textContent.includes('input limit')));
  await refresh('# Mixed map count bound\n\n'+('```geojson\n{"type":"Point","coordinates":[0,0]}\n```\n').repeat(4)+block(point).repeat(5));
  check('both formats share the eight-map budget and retain the ninth source',await frame.evaluate(()=>document.querySelectorAll('[data-geojson] .geojson-image').length===4&&document.querySelectorAll('[data-topojson] .topojson-image').length===4&&document.querySelectorAll('code.language-topojson').length===5&&document.querySelector('.engine-unavailable figcaption').textContent.includes('input limit')));
  await refresh('# Recovered geometry\n\n'+block(point));await imageReady();

  async function instrument(kind) {
    await frame.evaluate(({kind,base})=>{
      const NativeBlob=Blob,NativeWorker=Worker;window.geoTicks=0;window.geoTerminations=0;window.geoProbe=undefined;window.releaseGeo=undefined;window.geoReplayed=0;window.geoHandlerReplayed=0;
      if(kind==='loop'||kind==='network')window.Blob=class extends NativeBlob {constructor(parts,options){
        if(options?.type==='text/javascript'&&typeof parts[0]==='string') {
          const marker=kind==='loop'?'function convertTopoJSON(source) {':parts[0].match(/const \w+ = parseDocument\d*\(text\d*, data\d*\.profile\);/)?.[0];
          if(!marker||parts[0].split(marker).length!==2)throw Error('Unique TopoJSON worker entry missing');
          const loop='let beat=performance.now();while(true){if(performance.now()-beat>25){self.postMessage({kind:"geo-tick"});beat=performance.now();}}';
          const network=`let denied=false;try{await fetch(${JSON.stringify(base+'/geo-worker-probe')});}catch{denied=true;}self.postMessage({kind:'geo-probe',denied,dom:typeof document!=='undefined',extensionAPI:typeof chrome!=='undefined'&&!!chrome.runtime});`;
          parts=[parts[0].replace(marker,kind==='loop'?marker+loop:network+marker)];window.Blob=NativeBlob;
        }super(parts,options);
      }};
      window.Worker=class extends NativeWorker {
        held=false;heldData=undefined;
        set onmessage(handler){super.onmessage=event=>{if(this.heldData===event.data)window.geoHandlerReplayed++;handler?.call(this,event);};}
        get onmessage(){return super.onmessage;}
        constructor(...args){super(...args);window.Worker=NativeWorker;this.addEventListener('message',event=>{
        if(event.data.kind==='geo-tick')window.geoTicks++;
        if(event.data.kind==='geo-probe')window.geoProbe=event.data;
        if(event.data.kind==='result') {
          if(kind==='hostile')event.data.topojson=[{kind:'svg',light:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><image href="'+base+'/geo-svg-leak"/></svg>',dark:'<svg/>',description:'unsafe',features:[]}];
          if(kind==='schema')event.data.topojson=[{kind:'svg',light:'x',dark:'x',description:3,features:[]}];
          if(kind==='sparse'){const labels=Array(1);labels.every=7;event.data.topojson[0].features=labels;}
          if(kind==='combined'){event.data.geojson=Array(5).fill(event.data.topojson[0]);event.data.topojson=Array(5).fill(event.data.topojson[0]);}
          if(kind==='hold'){
            if(!this.held){this.held=true;this.heldData=event.data;event.stopImmediatePropagation();window.releaseGeo=()=>this.dispatchEvent(new MessageEvent('message',{data:this.heldData}));}
            else window.geoReplayed++;
          }
        }
      });}terminate(){window.geoTerminations++;window.geoTerminatedAt=Date.now();return super.terminate();}};
    },{kind,base:f.base});
  }
  await instrument('hostile');await refresh();
  check('hostile worker SVG is rejected at the existing insertion boundary',await frame.evaluate(()=>!document.querySelector('.geojson-image')&&document.querySelector('figure figcaption').textContent.includes('SVG safety checks')&&!!document.querySelector('code.language-topojson')));
  const unsafeCaption=await locate('figure figcaption');
  text(await capture('hostile-svg-fallback'),/SVG safety checks.*Source retained/i,crop(unsafeCaption));await refresh();await imageReady();
  await instrument('network');await refresh();const probe=await frame.evaluate(()=>window.geoProbe);
  check('worker CSP denies network and worker has no DOM or extension API',probe?.denied===true&&probe.dom===false&&probe.extensionAPI===false,probe);
  const frameProbe=await frame.evaluate(async base=>{let denied=false,parentDOM=false;try{await fetch(base+'/geo-frame-probe');}catch{denied=true;}try{parentDOM=!!parent.document.body;}catch{}return {denied,parentDOM,opaque:self.origin==='null',extensionAPI:typeof chrome!=='undefined'&&!!chrome.runtime};},f.base);
  check('opaque renderer remains isolated and network-blocked',frameProbe.denied&&!frameProbe.parentDOM&&frameProbe.opaque&&!frameProbe.extensionAPI,frameProbe);
  for(const kind of ['cancel','deadline','schema','sparse','combined']) {
    const invalid=['schema','sparse','combined'].includes(kind);
    await instrument(invalid?kind:'loop');source+='\n';await writeFile(f.file,source);
    await page.evaluate(()=>document.querySelector('#cancel').addEventListener('click',e=>{window.geoCancel={trusted:e.isTrusted,status:document.querySelector('#status').textContent,time:Date.now()};},{capture:true,once:true}));
    await press(page,'#refresh');if(!invalid)await frame.waitForFunction(()=>window.geoTicks>=3,{polling:10});
    if(kind==='cancel')await press(page,'#cancel');
    await page.waitForFunction(expected=>document.querySelector('#status').textContent===expected,{},kind==='cancel'?'Rendering cancelled':'Render deadline exceeded; worker terminated');
    await delay(100);const ticks=await frame.evaluate(()=>window.geoTicks);await delay(180);
    const state=await frame.evaluate(()=>({ticks:window.geoTicks,terminated:window.geoTerminations,at:window.geoTerminatedAt,images:document.querySelectorAll('.geojson-image').length}));
    check(kind+' terminates the worker and rejects incomplete output',state.terminated===1&&state.images===0&&(invalid||ticks>=3&&state.ticks===ticks),state);
    if(kind==='cancel'){const c=await page.evaluate(()=>window.geoCancel);check('native Cancel occurred during active TopoJSON work before termination',c.trusted&&c.status==='Worker started'&&state.at>=c.time,c);}
    text(await capture(kind+'-stopped'),/cancelled|deadline exceeded/i,'1280x300+0+80');await refresh();await imageReady();check(kind+' recovers with a fresh real map',await frame.evaluate(()=>document.querySelector('.geojson-image').naturalWidth)===640);
  }
  await instrument('hold');source+='\n';await writeFile(f.file,source);await press(page,'#refresh');await frame.waitForFunction(()=>typeof window.releaseGeo==='function');
  await press(page,'#close');await frame.evaluate(()=>window.releaseGeo());await delay(150);
  const replay=await frame.evaluate(()=>({replayed:window.geoReplayed,handler:window.geoHandlerReplayed}));
  check('late worker replay reaches the real handler exactly once',replay.replayed===1&&replay.handler===1,replay);
  check('late worker output cannot reopen a closed document',await frame.evaluate(()=>!document.querySelector('.geojson-image')&&document.querySelector('#document').textContent.includes('Document stopped')));await capture('late-result-closed');

  const offline=async(p,on)=>{if(name==='chrome')await p.setOfflineMode(on);else{await p.driver.setContext('chrome');try{await p.driver.executeScript('Services.io.offline=arguments[0]',on);}finally{await p.driver.setContext('content');}}};
  await writeFile(f.file,normal);await offline(local,true);await front(local);key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);page=local;frame=await previewFrame();
  check('direct preview is offline before fresh geometry',await local.evaluate(()=>!navigator.onLine));await mode('light');await geometry('offline-preview','light');
  await writeFile(f.file,'# Shared districts offline\n\n'+block(shared));key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);frame=await previewFrame();
  await sharedGeometry('offline-preview');
  await writeFile(f.file,normal);key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);frame=await previewFrame();await imageReady();
  const reader=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await offline(reader,true);await ready(reader);page=reader;frame=await reader.renderer();await front(reader);
  await refresh(normal.replace('North beacon','Offline beacon'));
  check('offline reader rendered new source bytes',await reader.evaluate(()=>!navigator.onLine)&&await frame.evaluate(()=>document.querySelector('.geojson-features').textContent.includes('Offline beacon')));
  await locate('.geojson-image');await capture('offline-reader');check('offline map decoded locally',await frame.evaluate(()=>document.querySelector('.geojson-image').naturalWidth)===640);
  await offline(reader,false);await offline(local,false);
  check('no label, dataset, map tile, SVG, image, worker or frame fixture request escaped',f.requests.length===0,f.requests);
  await reader.close();await local.close();
}
