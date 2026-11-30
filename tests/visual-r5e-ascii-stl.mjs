// Normal packages on the isolated display. Geometry verdicts use pixels, not canvas readback.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
import { contrast } from '../src/theme.ts';
import { wedge, wedgeFaces, triangle, offsetTriangle, block, solid, invalid } from './stl-cases.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
// Six independently specified wedge corners. Convex hull/ray crossing does not use the production triangle rasterizer.
function silhouette({yaw=30,pitch=25,zoom=1}={}) {
  const points=[[-2,-1,0],[2,-1,0],[2,1,0],[-2,1,0],[-2,-1,3],[-2,1,3]];
  const a=yaw*Math.PI/180,b=pitch*Math.PI/180,k=168*zoom/(Math.sqrt(29)/2);
  const projected=points.map(([x,y,z])=>[320+k*(Math.cos(a)*x-Math.sin(a)*y),200-k*((z-1.5)*Math.cos(b)-(Math.sin(a)*x+Math.cos(a)*y)*Math.sin(b))]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const half=p=>{const h=[];for(const v of p){while(h.length>1&&cross(h.at(-2),h.at(-1),v)<=0)h.pop();h.push(v);}return h.slice(0,-1);};
  return [...half(projected),...half(projected.toReversed())];
}
const inside=(x,y,p)=>{let yes=false;for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!==(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])yes=!yes;return yes;};
export async function stlVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text,input}=ui;
  const fixture=await readFile(new URL('./fixtures/r5e-ascii-stl.md',import.meta.url),'utf8');
  check('literal fixture matches the original closed eight-facet wedge',fixture.match(/```stl\n([\s\S]*?)\n```/)[1]===wedge);
  const long=Array.from({length:35},(_,i)=>`## Watch ${i}\n\nThe workshop watch ${i} stays steady.\n\n`).join('');
  let source='\uFEFF'+fixture.replace('(/never-texture.png)',`(${f.base}/never-texture.png)`).replace('## Reading berth',long+'## Reading berth').replaceAll('\n','\r\n');
  const normal=source;await writeFile(f.file,source);report.fixture={path:'tests/fixtures/r5e-ascii-stl.md',sha256:hash(source),BOM:true,CRLF:true};report.fixtureRequests=f.requests;report.geometryReadings={};
  await fileAccess(s,name,true);
  const front=async p=>{if(name==='chrome')await p.bringToFront();else await p.focus();await preparePermission(s,name);};
  const press=async(p,sel)=>{await p.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),sel);center(await screenBox(p,sel),click);};
  const facts=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const ready=p=>p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  const local=await s.browser.newPage();await local.goto(f.fileURL);await local.waitForFunction(()=>document.body.hidden);await front(local);
  async function previewFrame() {
    if(name==='chrome'){const fr=await local.waitForFrame(fr=>fr.url().includes('/renderer.html#'));return {evaluate:fr.evaluate.bind(fr),waitForFunction:(fn,options={},...args)=>fr.waitForFunction(fn,{polling:50,...options},...args)};}
    const fr={evaluate:async(fn,...args)=>{await local.focus();await local.driver.switchTo().frame(0);try{return await local.driver.executeScript(`return (${fn.toString()})(...arguments)`,...args);}finally{await local.driver.switchTo().defaultContent();}}};
    fr.waitForFunction=(fn,options={},...args)=>local.driver.wait(()=>fr.evaluate(fn,...args),options.timeout??10000,fn.toString());return fr;
  }
  let page=local,frame=await previewFrame();
  async function locate(selector,block='center') {
    await page.evaluate(()=>document.querySelector('iframe').scrollIntoView({block:'center',behavior:'instant'}));
    const b=await frame.evaluate(({selector,block})=>{const n=document.querySelector(selector);n.scrollIntoView({block,behavior:'instant'});const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};},{selector,block});
    const outer=await screenBox(page,'iframe');return {...b,x:b.x+outer.x,y:b.y+outer.y};
  }
  const painted=()=>frame.waitForFunction(()=>document.querySelector('.stl-status')?.textContent.startsWith('Rotation')&&!document.querySelector('.stl-image').hidden);
  const button=async label=>{center(await locate(`.stl-controls button[aria-label="${label}"]`),click);await painted();};
  async function mode(value){await press(page,'#theme');key(value==='light'?'Home':'End');key('Return');await frame.waitForFunction(m=>document.documentElement.dataset.theme===m,{},value);}
  async function geometry(label,m,view={}) {
    await painted();const b=await locate('.stl-image'),shot=await capture(label+'-geometry');
    check(label+' canvas fits on the display',b.x>=0&&b.y>=0&&b.x+b.w<=1400&&b.y+b.h<=1200,b);
    const box={x:b.x+1,y:b.y+1,w:b.w-2,h:b.h-2},w=Math.floor(box.w),h=Math.floor(box.h),rgb=ink(shot,crop(box));
    const paper=m==='light'?[246,248,250]:[32,37,43],color=m==='light'?[48,116,164]:[129,191,232],poly=silhouette(view);
    const palette=new Set(Array.from({length:255},(_,i)=>Buffer.from(color.map(v=>Math.round(v*(.45+(i+1)/255*.55)))).toString('hex')));
    let union=0,intersection=0,actual=0,expected=0,colored=0;const shades=new Set();
    for(let y=2;y<h-2;y+=2)for(let x=2;x<w-2;x+=2){const offset=(y*w+x)*3,fg=paper.some((v,j)=>Math.abs(v-rgb[offset+j])>8),want=inside((x+.5)*640/w,(y+.5)*400/h,poly);if(fg){actual++;const hex=rgb.subarray(offset,offset+3).toString('hex');shades.add(hex);if(palette.has(hex))colored++;}if(want)expected++;if(fg||want)union++;if(fg&&want)intersection++;}
    const agreement=intersection/union;
    check(label+' paints the expected wedge silhouette and orientation',agreement>.97&&actual>1000,{agreement,actual,expected,hull:poly});
    check(label+' has distinct solid face shading',shades.size>=2,{shades:shades.size});
    check(label+' paints the selected palette',colored/actual>.94,{colored,actual});
    const state=await frame.evaluate(()=>({description:document.querySelector('.stl>p').textContent,alt:document.querySelector('.stl-image').getAttribute('aria-label'),role:document.querySelector('.stl-image').getAttribute('role'),status:document.querySelector('.stl-status').textContent,active:!!document.querySelector('#document script,#document svg,#document iframe')}));
    check(label+' has accessible bounds, units, view state and no active markup',state.role==='img'&&state.alt.startsWith(state.description)&&state.description.includes('8 facets. Bounds X -2 to 2, Y -1 to 1, Z 0 to 3')&&state.description.includes('Units unspecified')&&!state.active,state);
    report.geometryReadings[label]={capture:shot.split('/').pop(),agreement,actual,expected,view,shades:shades.size,paletteAgreement:colored/actual};return {actual,shot};
  }
  async function focusRing(selector,label) {
    const b=await locate(selector),state=await frame.evaluate(sel=>{const e=document.querySelector(sel),c=getComputedStyle(e);return {active:document.activeElement===e,width:parseFloat(c.outlineWidth),color:c.outlineColor,paper:getComputedStyle(document.body).backgroundColor};},selector);
    check(label+' is keyboard focused',state.active&&state.width>=2,state);
    const shot=await capture(label+'-focus'),pixels=ink(shot,crop({x:b.x-6,y:b.y-6,w:b.w+12,h:b.h+12})),color=state.color.match(/\d+/g).map(Number);let count=0;
    for(let i=0;i<pixels.length;i+=3)if(color.every((v,j)=>Math.abs(v-pixels[i+j])<=1))count++;
    const hex=c=>'#'+c.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    check(label+' focus ring is painted and contrasting',count>=20&&contrast(hex(state.color),hex(state.paper))>=3,{count});
  }
  async function controls(label,m) {
    await button('Reset view');const original=await geometry(label+'-initial',m);
    await button('Rotate right');await geometry(label+'-right',m,{yaw:45});
    await button('Rotate up');await geometry(label+'-up',m,{yaw:45,pitch:40});
    await button('Reset view');
    // Enter and Space activate actual native buttons. Tab moves between them.
    center(await locate('.stl-controls button[aria-label="Rotate left"]'),click);await painted();key('Tab');
    await focusRing('.stl-controls button[aria-label="Rotate right"]',label+'-right-keyboard');
    await frame.evaluate(()=>document.querySelector('.stl-controls').addEventListener('click',e=>{window.stlClickTrusted=e.isTrusted;},{once:true}));key('Return');await painted();
    check(label+' Enter is a trusted activation and reverses left rotation',await frame.evaluate(()=>window.stlClickTrusted===true&&document.querySelector('.stl-status').textContent.includes('Rotation 30°')));
    key('Tab');key('Tab');key('space');await painted();await geometry(label+'-down',m,{pitch:10});
    await button('Reset view');await button('Zoom in');const zoom=await geometry(label+'-zoom',m,{zoom:1.25});
    check(label+' zoom increases the painted area',zoom.actual>original.actual*1.45,{original:original.actual,zoom:zoom.actual});
    await button('Zoom out');await geometry(label+'-zoom-out',m);await button('Reset view');
    const summary=await locate('.stl summary');center(summary,click);await frame.waitForFunction(()=>document.querySelector('.stl details').open);key('space');await frame.waitForFunction(()=>!document.querySelector('.stl details').open);
    await focusRing('.stl summary',label+'-source');key('Return');await frame.waitForFunction(()=>document.querySelector('.stl details').open);
    check(label+' source disclosure retains exact original fence',await frame.evaluate(()=>document.querySelector('.stl pre code').textContent)===wedge+'\n');
    const code=await locate('.stl pre','start');text(await capture(label+'-source-open'),/solid Workshop wedge/i,crop({...code,h:Math.min(180,code.h)}));await locate('.stl summary');key('Return');
  }
  for(const m of ['light','dark']){await mode(m);await controls('preview-'+m,m);}
  check('preview retains exact source URL',await local.evaluate(()=>location.href)===f.fileURL);
  const native=await local.evaluate(()=>document.body.textContent);await press(local,'#markkind-preview button');await local.waitForFunction(()=>!document.body.hidden);check('Show raw restores the native snapshot',await local.evaluate(()=>document.body.textContent)===native);await capture('preview-raw');
  page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await ready(page);await front(page);frame=await page.renderer();await press(page,'#pause');
  async function profile(value){if(await page.evaluate(()=>document.querySelector('#profile').value)===value)return;const before=(await facts(page)).stamp.job;await press(page,'#profile');key(value==='technical'?'End':'Home');if(value==='commonmark')key('Down');key('Return');await page.waitForFunction((v,j)=>document.querySelector('#profile').value===v&&document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},value,before);}
  let refreshSerial=0;
  async function refresh(value=source){const before=(await facts(page)).stamp.job;source=value+'\r\n'.repeat(++refreshSerial);await writeFile(f.file,source);await press(page,'#refresh');await page.waitForFunction(j=>document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},before);if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');}
  for(const m of ['light','dark']){await mode(m);await controls('reader-'+m,m);}
  for(const p of ['github','technical']){await profile(p);await painted();check(p+' preserves raw BOM/CRLF, profile syntax, highlighting and outline',await page.evaluate(()=>document.querySelector('#raw').textContent)===source&&await frame.evaluate(p=>!!document.querySelector('.syntax-keyword')&&document.querySelectorAll('dt').length===(p==='technical'?1:0)&&document.querySelectorAll('.admonition').length===(p==='technical'?1:0)&&!!document.querySelector('[id="reader:contents"] nav a'),p));}
  for(const m of ['light','dark']){await mode(m);await geometry('technical-'+m,m);}
  await profile('commonmark');check('CommonMark retains exact disabled fence as code',await frame.evaluate(()=>!document.querySelector('.stl-image')&&document.querySelector('code.language-stl').textContent)===wedge+'\n');const common=await locate('pre:has(code.language-stl)','start');text(await capture('commonmark-code'),/solid Workshop wedge/i,crop({...common,h:180}));await profile('technical');await painted();
  const b=await locate('.stl>p');input('mousemove',Math.round(b.x+3),Math.round(b.y+12),'mousedown','1','mousemove','--sync',Math.round(b.x+160),Math.round(b.y+12),'mouseup','1');
  const selected=await frame.evaluate(()=>getSelection().toString());check('native drag selects mesh description',selected.includes('ASCII'),selected);
  const job=(await facts(page)).stamp.job,scroll=await frame.evaluate(()=>scrollY);await mode('light');
  check('theme retains selection, document job and scroll',selected===await frame.evaluate(()=>getSelection().toString())&&(await facts(page)).stamp.job===job&&Math.abs(scroll-await frame.evaluate(()=>scrollY))<2);
  await frame.evaluate(()=>{const NativeWorker=Worker;window.stlThemeWorkers=0;window.Worker=class extends NativeWorker{constructor(...args){super(...args);window.stlThemeWorkers++;}};window.restoreSTLWorker=()=>{window.Worker=NativeWorker;};});
  await mode('dark');await mode('light');check('palette changes do not start any view worker',await frame.evaluate(()=>window.stlThemeWorkers)===0);await frame.evaluate(()=>window.restoreSTLWorker());
  const oldImage=await frame.evaluate(()=>document.querySelector('.stl-image').toDataURL());await refresh(source.replaceAll('Workshop wedge','Updated wedge').replaceAll('vertex 2 ','vertex 3 '));
  check('selection holds mesh, description and pixels together',await frame.evaluate(()=>document.querySelector('.stl>p').textContent.includes('Workshop wedge'))&&oldImage===await frame.evaluate(()=>document.querySelector('.stl-image').toDataURL())&&selected===await frame.evaluate(()=>getSelection().toString()));await capture('selection-held');await press(page,'#apply-update');await painted();
  check('Show latest applies the changed geometry',await frame.evaluate(()=>document.querySelector('.stl>p').textContent.includes('Updated wedge'))&&oldImage!==await frame.evaluate(()=>document.querySelector('.stl-image').toDataURL()));await locate('.stl-image');await capture('selection-applied');
  await locate('#reading-berth');const position=await frame.evaluate(()=>({y:scrollY,top:document.querySelector('#reading-berth').getBoundingClientRect().top}));await refresh(source.replace('## Watch 0','New text before the workshop.\r\n\r\n## Watch 0'));await painted();
  check('reload retains the long-document passage position',position.y>1000&&Math.abs(position.top-await frame.evaluate(()=>document.querySelector('#reading-berth').getBoundingClientRect().top))<2,position);await capture('position-retained');
  if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Resume')))await press(page,'#pause');source=source.replaceAll('Updated wedge','Live wedge');await writeFile(f.file,source);await frame.waitForFunction(()=>document.querySelector('.stl>p').textContent.includes('Live wedge'));await painted();check('live reload preserves Technical and exact bytes',await page.evaluate(()=>document.querySelector('#profile').value)==='technical'&&await page.evaluate(()=>document.querySelector('#raw').textContent)===source);await press(page,'#pause');
  const hostile='<img src="'+f.base+'/stl-name" onerror="alert(1)">';await refresh('# Inert model\n\n'+block(solid(wedgeFaces,hostile)));await painted();
  check('solid name cannot create markup or network authority',await frame.evaluate(h=>document.querySelector('.stl>p').textContent.includes(h)&&!document.querySelector('.stl>p img,.stl>p a,.stl [onerror]')&&!window.compromised,hostile));const nameBox=await locate('.stl>p');text(await capture('hostile-name'),/img src|onerror/i,crop(nameBox));
  for(const [label,raw,message] of invalid){
    if(label==='binary')continue; // Binary is outside ASCII STL; its parser refusal has a focused unit test.
    await refresh('# Invalid model\n\n'+block(raw));const state=await frame.evaluate(()=>({source:document.querySelector('code.language-stl')?.textContent,message:document.querySelector('figure figcaption')?.textContent,canvas:!!document.querySelector('.stl-image')}));
    check(label+' retains exact source and diagnostic',state.source===raw+'\n'&&state.message.includes(message)&&!state.canvas,state);const caption=await locate('figure figcaption');text(await capture(label+'-fallback'),new RegExp(message+'.*Source retained','i'),crop(caption));
  }
  await refresh('# Count limit\n\n'+block(triangle).repeat(5));await frame.waitForFunction(()=>[...document.querySelectorAll('.stl-status')].length===4&&[...document.querySelectorAll('.stl-status')].every(e=>e.textContent.startsWith('Rotation')));check('fifth mesh retains source after four bounded views',await frame.evaluate(()=>document.querySelectorAll('.stl-image').length===4&&document.querySelectorAll('code.language-stl').length===5&&document.querySelector('.engine-unavailable').textContent.includes('input limit')));
  await refresh('# Source limit\n\n'+block(' '.repeat(131073)));check('oversized fence retains code',await frame.evaluate(()=>!document.querySelector('.stl-image')&&document.querySelector('code.language-stl').textContent.length===131074&&document.querySelector('figcaption').textContent.includes('input limit')));
  await refresh('# Raster work limit\n\n'+block(solid(Array(512).fill(wedgeFaces[4]))));await frame.waitForFunction(()=>document.querySelector('.stl-status')?.textContent.includes('Rendering work limit'));
  check('excessive raster overlap keeps source visible',await frame.evaluate(()=>document.querySelector('.stl-image').hidden&&document.querySelector('.stl details').open));const limit=await locate('.stl-status');text(await capture('raster-work-limit'),/Rendering work limit.*Source retained/i,crop(limit));
  await refresh('# Offset mesh regression\n\n'+block(offsetTriangle));await painted();
  check('small offset mesh survives parser and receiving guard',await frame.evaluate(()=>document.querySelector('h1').textContent==='Offset mesh regression'&&document.querySelector('.stl>p').textContent.includes('Bounds X 100000 to 100000.000001')&&document.querySelector('.stl pre code').textContent)===offsetTriangle+'\n');await locate('.stl>p');await capture('small-offset-mesh');
  await refresh(normal);await painted();
  async function instrument(target,kind){await frame.evaluate(({target,kind,base})=>{
    const NativeBlob=Blob,NativeWorker=Worker;window.stlTicks=0;window.stlTerminations=0;window.stlProbe=undefined;window.releaseSTL=undefined;window.stlReleased=0;
    window.Blob=class extends NativeBlob{constructor(parts,options){if(options?.type==='text/javascript'&&typeof parts[0]==='string'){
      const marker=target==='parse'?'function parseSTL(source) {':'function rasterSTL(mesh, view) {';
      if(parts[0].includes(marker)){
        if(parts[0].split(marker).length!==2)throw Error('Ambiguous STL entry');let code=parts[0];
        if(kind==='loop')code=code.replace(marker,marker+'let beat=performance.now();while(true){if(performance.now()-beat>25){self.postMessage({kind:"stl-tick"});beat=performance.now();}}');
        // Successful view jobs terminate immediately; finish the asynchronous probe before their reply.
        if(kind==='network')code='const isolationProbe=(async()=>{let denied=false;try{await fetch('+JSON.stringify(base+'/stl-worker-probe')+');}catch{denied=true;}self.postMessage({kind:"stl-probe",denied,dom:typeof document!=="undefined",extensionAPI:typeof chrome!=="undefined"&&!!chrome.runtime});})();\n'+code+'\nconst originalHandler=self.onmessage;self.onmessage=async event=>{await isolationProbe;originalHandler(event);};';
        parts=['self.postMessage({kind:"stl-instrument-ready"});\n'+code];window.Blob=NativeBlob;
      }
    }super(parts,options);}};
    window.Worker=class extends NativeWorker{tracked=false;held=false;constructor(...args){super(...args);this.addEventListener('message',event=>{
      if(event.data.kind==='stl-instrument-ready'){this.tracked=true;window.Worker=NativeWorker;}
      if(event.data.kind==='stl-tick')window.stlTicks++;
      if(event.data.kind==='stl-probe')window.stlProbe=event.data;
      if(!this.tracked)return;
      if(event.data.kind==='result'){
        if(kind==='schema')event.data.stl=[{kind:'mesh',positions:[NaN,...Array(8).fill(0)],description:'hostile'}];
        if(kind==='sparse')event.data.stl=[{kind:'mesh',positions:Array(9),description:'sparse'}];
        if(kind==='padding')event.data.stl[0].padding='x'.repeat(1000000);
        if(kind==='error-padding')event.data.stl=[{kind:'error',message:'test',padding:'x'.repeat(1000000)}];
      }
      if(event.data.kind==='raster'&&kind==='schema')event.data.pixels=new Uint8Array(256001);
      if(event.data.kind==='raster'&&kind==='backing')event.data.pixels=new Uint8Array(new ArrayBuffer(67108864),0,256000);
      if(event.data.kind==='raster'&&kind==='offset')event.data.pixels=new Uint8Array(new ArrayBuffer(256004),4,256000);
      if((event.data.kind==='result'||event.data.kind==='raster')&&kind==='hold'){
        if(!this.held){this.held=true;event.stopImmediatePropagation();window.releaseSTL=()=>this.dispatchEvent(new MessageEvent('message',{data:event.data}));}
        else window.stlReleased++;
      }
    });}terminate(){if(this.tracked){window.stlTerminations++;window.stlTerminatedAt=Date.now();}return super.terminate();}};
  },{target,kind,base:f.base});}
  for(const target of ['parse','view']){
    for(const scenario of ['cancel','deadline','schema',...(target==='parse'?['sparse','padding','error-padding']:['backing','offset'])]){
      await instrument(target,['cancel','deadline'].includes(scenario)?'loop':scenario);
      if(target==='parse'){source+='\n';await writeFile(f.file,source);await press(page,'#refresh');}else{center(await locate('.stl-controls button[aria-label="Rotate right"]'),click);}
      if(['cancel','deadline'].includes(scenario))await frame.waitForFunction(()=>window.stlTicks>=3,{polling:10});
      if(scenario==='cancel'){await page.evaluate(()=>document.querySelector('#cancel').addEventListener('click',e=>{window.stlCancel={trusted:e.isTrusted,time:Date.now()};},{once:true,capture:true}));await press(page,'#cancel');}
      if(scenario==='cancel'||target==='parse')await page.waitForFunction(expected=>document.querySelector('#status').textContent===expected,{},scenario==='cancel'?'Rendering cancelled':scenario==='deadline'?'Render deadline exceeded; worker terminated':'Renderer worker failed');
      else await frame.waitForFunction(expected=>document.querySelector('.stl-status').textContent.includes(expected),{},scenario==='deadline'?'View deadline exceeded':'Invalid view worker output');
      await delay(80);const ticks=await frame.evaluate(()=>window.stlTicks);await delay(160);const state=await frame.evaluate(()=>({ticks:window.stlTicks,stops:window.stlTerminations,time:window.stlTerminatedAt}));
      check(target+' '+scenario+' terminates actual work and rejects output',state.stops===1&&state.ticks===ticks&&(!['cancel','deadline'].includes(scenario)||ticks>=3),state);
      if(scenario==='cancel'){const c=await page.evaluate(()=>window.stlCancel);check(target+' native Cancel precedes worker termination',c.trusted&&state.time>=c.time,c);}
      await capture(target+'-'+scenario+'-stopped');
      if(target==='view'&&scenario!=='cancel')await button('Reset view');else await refresh(normal);
      await painted();check(target+' '+scenario+' recovers with actual mesh',await frame.evaluate(()=>!document.querySelector('.stl-image').hidden));
    }
    await instrument(target,'network');if(target==='parse'){await refresh();await painted();}else await button('Rotate right');await frame.waitForFunction(()=>window.stlProbe!==undefined);
    const probe=await frame.evaluate(()=>window.stlProbe);check(target+' worker has no network, DOM or extension API',probe.denied&&!probe.dom&&!probe.extensionAPI,probe);
  }
  const frameProbe=await frame.evaluate(async base=>{let denied=false,parentDOM=false;try{await fetch(base+'/stl-frame-probe');}catch{denied=true;}try{parentDOM=!!parent.document.body;}catch{}return {denied,parentDOM,opaque:self.origin==='null',api:typeof chrome!=='undefined'&&!!chrome.runtime};},f.base);check('renderer remains opaque and network blocked',frameProbe.denied&&!frameProbe.parentDOM&&frameProbe.opaque&&!frameProbe.api,frameProbe);
  await instrument('parse','hold');source=normal.replaceAll('Workshop wedge','Delayed wedge');await writeFile(f.file,source);await press(page,'#refresh');await frame.waitForFunction(()=>typeof window.releaseSTL==='function');await refresh(normal);await painted();await frame.evaluate(()=>window.releaseSTL());await delay(100);
  check('late parsed mesh cannot replace the newer document',await frame.evaluate(()=>window.stlReleased===1&&document.querySelector('.stl>p').textContent.includes('Workshop wedge')&&!document.querySelector('.stl>p').textContent.includes('Delayed wedge')));await locate('.stl-image');await capture('late-parsed-mesh');
  await instrument('view','hold');center(await locate('.stl-controls button[aria-label="Rotate right"]'),click);await frame.waitForFunction(()=>typeof window.releaseSTL==='function');await button('Rotate left');const latest=await frame.evaluate(()=>document.querySelector('.stl-image').toDataURL());await frame.evaluate(()=>window.releaseSTL());await delay(100);check('superseded view cannot overwrite the newest view',await frame.evaluate(()=>window.stlReleased)===1&&latest===await frame.evaluate(()=>document.querySelector('.stl-image').toDataURL()));await locate('.stl-image');await capture('late-view-rejected');
  await instrument('view','hold');center(await locate('.stl-controls button[aria-label="Rotate right"]'),click);await frame.waitForFunction(()=>typeof window.releaseSTL==='function');await press(page,'#close');await frame.evaluate(()=>window.releaseSTL());check('late view cannot reopen a closed document',await frame.evaluate(()=>window.stlReleased===1&&!document.querySelector('.stl-image')&&document.querySelector('#document').textContent.includes('Document stopped')));await capture('late-view-closed');
  const offline=async(p,on)=>{if(name==='chrome')await p.setOfflineMode(on);else{await p.driver.setContext('chrome');try{await p.driver.executeScript('Services.io.offline=arguments[0]',on);}finally{await p.driver.setContext('content');}}};
  await writeFile(f.file,normal);await offline(local,true);await front(local);key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);page=local;frame=await previewFrame();check('preview offline before fresh rendering',await local.evaluate(()=>!navigator.onLine));for(const m of ['light','dark']){await mode(m);await geometry('offline-preview-'+m,m);await button('Rotate right');await geometry('offline-preview-rotated-'+m,m,{yaw:45});await button('Reset view');}
  const reader=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await offline(reader,true);await ready(reader);page=reader;frame=await reader.renderer();await front(reader);await refresh(normal.replaceAll('Workshop wedge','Offline wedge'));await painted();check('offline reader renders fresh bytes',await reader.evaluate(()=>!navigator.onLine)&&await frame.evaluate(()=>document.querySelector('.stl>p').textContent.includes('Offline wedge')));await mode('light');await geometry('offline-reader','light');await button('Zoom in');await geometry('offline-reader-zoom','light',{zoom:1.25});await offline(reader,false);await offline(local,false);
  check('no model, texture, script, worker or frame request escaped',f.requests.length===0,f.requests);await reader.close();await local.close();
}
