// Full-display qualification of the exact installed Mermaid-enabled local packages.
import assert from 'node:assert/strict';
import { wireLabelParts, assertWireLabels } from './mermaid-labels.mjs';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, fileAccess, reloadPreview } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
import { contrast, defaults } from '../src/theme.ts';
import { inventory, representatives, syntax, policySyntax, stressCases, fence, pinned, featureCoverage, selectRequiredCases } from './mermaid-qualification-cases.mjs';
import { inspectDiagramSVG, semanticVerdict, paintedVerdict, architectureIconSVG, sequenceLabelBacking, sequenceLabelBackgrounds } from './mermaid-semantics.mjs';
import { upstreamCases, upstreamVariants } from './mermaid-upstream-cases.mjs';
import { build } from 'esbuild';
import { mermaidPatches } from '../scripts/mermaid-compat-patch.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const labels={flowchart:['Start','Finish'],sequence:['Alice','Bob','Hello'],class:['Animal','Duck','eat'],state:['Ready'],er:['CUSTOMER','ORDER','places'],pie:['Fruit','Apple','Pear'],gantt:['Harbor schedule','Task'],xychart:['Jan','Feb','Mar']};
export function labelOCRIndex(data,indexes,requested,labels){
  const upright=indexes.filter(i=>{
    const t=data.texts[i],m=t.matrix;
    const eligible=!labels||labels.some(label=>label.includes(t.text)||t.text.includes(label))||requested&&t.text.includes(requested);
    return eligible&&m&&m[0]>0&&m[3]>0&&Math.abs(m[1])<.01&&Math.abs(m[2])<.01;
  });
  return (requested?upright.find(i=>data.texts[i].text.includes(requested)):undefined)??
    upright.filter(i=>/^[A-Za-z][A-Za-z ]{3,}$/.test(data.texts[i].text)).sort((a,b)=>data.texts[b].size-data.texts[a].size||data.texts[b].text.length-data.texts[a].text.length)[0];
}
export function labelBackdropColor(reference,paper){
  const bg=[1,3,5].map(i=>parseInt(paper.slice(i,i+2),16)),counts=new Map();
  for(let y=2;y<reference.h-2;y++)for(let x=2;x<reference.w-2;x++){
    const at=(y*reference.w+x)*4,alpha=reference.rgba[at+3]/255;
    const key=bg.map((v,i)=>Math.round(v*(1-alpha)+reference.rgba[at+i]*alpha).toString(16).padStart(2,'0')).join('');
    counts.set(key,(counts.get(key)??0)+1);
  }
  assert.ok(counts.size,'Missing OCR background pixels');
  return '#'+[...counts].sort((a,b)=>b[1]-a[1])[0][0];
}
export function labelOCRFilters(color,palette,backed=false,background){
  const hex=color?.replace(/^#/,'');let rgb;
  if(/^[a-f\d]{3}$/i.test(hex))rgb=[...hex].map(c=>parseInt(c+c,16));
  else if(/^[a-f\d]{6}$/i.test(hex))rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));
  else if(color==='white'||color==='black')rgb=Array(3).fill(color==='white'?255:0);
  assert.ok(color===undefined||rgb,'OCR foreground must be native-normalized before filtering');
  const bg=/^#[a-f\d]{6}$/i.test(background??'')?[1,3,5].map(i=>parseInt(background.slice(i,i+2),16)):null;
  const luminance=c=>c[0]*.2126+c[1]*.7152+c[2]*.0722;
  const invert=rgb?luminance(rgb)>(bg?luminance(bg):128):palette==='dark';
  // The shared OCR helper scales once. Scaling here too blurs small letter counters.
  return ['-colorspace','gray','-auto-level',...(invert?['-negate']:[]),...(backed?['-evaluate','Pow','0.5']:[]),'-bordercolor','white','-border','12'];
}
export function labelOCRBox(data,text,image){
  assert.ok(text.glyphBox,'Missing measured glyph bounds');
  const glyph=text.glyphBox;
  const [vx,vy,vw,vh]=data.viewBox,k=Math.min(image.w/vw,image.h/vh);
  const core={x:image.x+(image.w-vw*k)/2+(glyph.x-vx)*k,y:image.y+(image.h-vh*k)/2+(glyph.y-vy)*k,w:glyph.w*k,h:glyph.h*k};
  // Padding comes from the OCR filter's white border, not adjacent diagram geometry.
  const x=Math.floor(core.x),y=Math.floor(core.y),right=Math.ceil(core.x+core.w),bottom=Math.ceil(core.y+core.h);
  return {x,y,w:right-x,h:bottom-y};
}
export function iconRasterAssets(data,marks,image){
  const [vx,vy,vw,vh]=data.viewBox,k=Math.min(image.w/vw,image.h/vh);
  return marks.filter(m=>m.asset).map(m=>{
    const x=image.x+(image.w-vw*k)/2+(m.region.x-vx)*k,y=image.y+(image.h-vh*k)/2+(m.region.y-vy)*k,size=m.region.w*k;
    const crop={x:Math.floor(x),y:Math.floor(y),w:Math.ceil(size)+1,h:Math.ceil(size)+1};
    const art=architectureIconSVG(m.asset).replace(/^<svg[^>]*>|<\/svg>$/g,'');
    // Rasterize the pinned vector at display resolution, without an intermediate scaled bitmap.
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${crop.w}" height="${crop.h}" font-family="system-ui, sans-serif"><g transform="translate(${x-crop.x},${y-crop.y}) scale(${size/80})">${art}</g></svg>`;
    return {name:m.asset,region:m.region,crop,svg};
  });
}
export async function rasterizeIconAssets(assets){
  return Promise.all(assets.map(async a=>{
    const canvas=document.createElement('canvas');canvas.width=a.crop.w;canvas.height=a.crop.h;
    const context=canvas.getContext('2d'),image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(a.svg);await image.decode();
    context.drawImage(image,0,0);
    return {name:a.name,region:a.region,crop:a.crop,rgba:[...context.getImageData(0,0,canvas.width,canvas.height).data]};
  }));
}
export function labelOCRRasterBox({data,text,image,viewport=image,svg,core}){
  if(!text.glyphBox||data.texts.some(t=>!t.glyphBox))throw Error('Missing measured glyph bounds');
  const [vx,vy,vw,vh]=data.viewBox,k=Math.min(image.w/vw,image.h/vh),ox=image.x+(image.w-vw*k)/2,oy=image.y+(image.h-vh*k)/2;
  const project=b=>({x:ox+(b.x-vx)*k,y:oy+(b.y-vy)*k,w:b.w*k,h:b.h*k});
  const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  const contains=(a,b,inset=0)=>b.x>=a.x+inset&&b.y>=a.y+inset&&b.x+b.w<=a.x+a.w-inset&&b.y+b.h<=a.y+a.h-inset;
  const limit={x:Math.max(0,image.x,viewport.x),y:Math.max(0,image.y,viewport.y),w:0,h:0};
  limit.w=Math.min(1400,image.x+image.w,viewport.x+viewport.w)-limit.x;limit.h=Math.min(1200,image.y+image.h,viewport.y+viewport.h)-limit.y;
  const source=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,nodes=[...source.querySelectorAll('*')];
  const measuring=document.createElementNS('http://www.w3.org/2000/svg','svg');measuring.style.cssText='position:fixed;left:-100000px;top:-100000px;width:1px;height:1px';document.body.append(measuring);
  try{
    const obstacles=data.shapes.flatMap(s=>{
      const box=s.paintBounds??s.box;if(!box)return [];
      const node=nodes[s.index]?.cloneNode(false);if(!node||typeof node.isPointInStroke!=='function')throw Error('Missing native OCR obstacle');
      node.removeAttribute('transform');const matrix=new DOMMatrix(s.matrix),scale=Math.min(Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d));
      if(!(scale>0))throw Error('Singular OCR obstacle transform');
      const stroke=s.stroke!=='none',fill=s.fill&&s.fill!=='none'&&s.fill!=='transparent';
      node.setAttribute('stroke',stroke?'black':'none');node.setAttribute('stroke-width',String((s.strokeWidth??1)+2/(k*scale)));measuring.append(node);
      return [{node,box:project(box),inverse:matrix.inverse(),radius:stroke?(s.strokeWidth??1)*k/2+1:0,stroke,fill}];
    });
    const others=data.texts.filter(t=>t!==text&&!(t.index===text.index&&t.glyphBox.x===text.glyphBox.x&&t.glyphBox.y===text.glyphBox.y)).map(t=>project(t.glyphBox));
    const backing=data.shapes.findLast(s=>s.tag==='rect'&&s.group===text.group&&s.index<text.index&&s.opacity>0&&s.fillOpacity>0&&s.fill!=='none'&&s.fill!=='transparent'&&contains(s.box,text.box));
    let b=core;
    // A compositor can paint one row beyond TextMetrics. Inspect actual native
    // curves, not their bounding boxes, before admitting that clear pixel band.
    for(const side of ['left','right','top','bottom']){
      const band=side==='left'?{x:b.x-1,y:b.y,w:1,h:b.h}:side==='right'?{x:b.x+b.w,y:b.y,w:1,h:b.h}:side==='top'?{x:b.x,y:b.y-1,w:b.w,h:1}:{x:b.x,y:b.y+b.h,w:b.w,h:1};
      const horizontal=side==='left'||side==='right',grown={x:Math.min(b.x,band.x),y:Math.min(b.y,band.y),w:b.w+(horizontal?1:0),h:b.h+(horizontal?0:1)};
      if(!contains(limit,grown)||others.some(o=>overlaps(o,band)))continue;
      // A clear band outside the owned backing is still a different background.
      if(backing&&!contains(project(backing.box),grown))continue;
      const blocked=obstacles.some(o=>{
        if(!overlaps({x:o.box.x-o.radius,y:o.box.y-o.radius,w:o.box.w+o.radius*2,h:o.box.h+o.radius*2},band))return false;
        const sameFill=o.fill&&contains(o.box,grown,o.radius+1);
        for(let y=band.y+.25;y<band.y+band.h;y+=.5)for(let x=band.x+.25;x<band.x+band.w;x+=.5){
          const p=new DOMPoint((x-ox)/k+vx,(y-oy)/k+vy).matrixTransform(o.inverse);
          if(o.stroke&&o.node.isPointInStroke(p)||o.fill&&!sameFill&&o.node.isPointInFill(p))return true;
        }
        return false;
      });
      if(!blocked)b=grown;
    }
    return b;
  }finally{measuring.remove();}
}
export const diagramNeedsScroll=(box,viewport)=>box.h>Math.min(viewport.h,1200-viewport.y)-10||box.y<viewport.y||box.y+box.h>Math.min(1200,viewport.y+viewport.h);
export function diagramViewport(frame,contentsBottom){
  const y=frame.y+Math.max(0,contentsBottom);
  return {...frame,y,h:Math.max(0,Math.min(1200,frame.y+frame.h)-y)};
}
export function diagramClip(image,viewport,scrollport=viewport){
  // Visibility is continuous geometry. Round only the pixel envelope at capture.
  const x=Math.max(0,image.x,viewport.x,scrollport.x),y=Math.max(0,image.y,viewport.y,scrollport.y);
  const right=Math.min(1400,image.x+image.w,viewport.x+viewport.w,scrollport.x+scrollport.w);
  const bottom=Math.min(1200,image.y+image.h,viewport.y+viewport.h,scrollport.y+scrollport.h);
  return {x,y,w:Math.max(0,right-x),h:Math.max(0,bottom-y)};
}

export async function mermaidQualificationVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text,words,input}=ui;
  const scope=process.env.MERMAID_QUALIFICATION_SCOPE??'full';
  assert.ok(['full','inventory','syntax','representatives','upstream','lifecycle','stress'].includes(scope));
  const caseFilter=(process.env.MERMAID_QUALIFICATION_MATCH??'').split(',').filter(Boolean);
  const syntaxCases=syntax.filter(c=>c.expected==='rendered'&&!representatives.some(r=>r.id===c.id));
  const policyCases=policySyntax.map(c=>({...c,source:c.source.replaceAll('https://example.invalid',f.base+'/mermaid-policy-probe')}));
  const target=[...(['full','inventory'].includes(scope)?inventory:[]),...(['full','representatives'].includes(scope)?representatives:[]),...(['full','syntax'].includes(scope)?syntaxCases:[]),...(['full','upstream'].includes(scope)?[...upstreamCases,...upstreamVariants,...policyCases]:[])];
  const selected=selectRequiredCases(target,caseFilter);
  report.qualification={scope,caseFilter,expectedCaseIDs:selected.map(c=>c.id),pinned,localOnly:true,matrix:[],syntax:[],upstream:[],profileControls:[],stress:[],findings:[],featureCoverage:featureCoverage()};
  report.fixtureRequests=f.requests;
  const front=async p=>{if(name==='chrome')await p.bringToFront();else await p.focus();await preparePermission(s,name);};
  const press=async(p,sel)=>{await p.evaluate(sel=>{const e=document.querySelector(sel);for(let p=e.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;e.scrollIntoView({block:'center',behavior:'instant'});},sel);center(await screenBox(p,sel),click);};
  const facts=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const ready=p=>p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  await fileAccess(s,name,true);
  let serial=0,source='',page,frame,view='preview',currentProfile='github';
  const documentFor=cases=>'# Mermaid qualification '+(++serial)+'\n\n'+cases.map(c=>`## ${c.id}\n\n${fence(c.source)}`).join('\n')+'\n## Healthy tail\n\nThe harbor reader is still responsive.\n';
  source=documentFor([representatives[0]]);await writeFile(f.file,source);
  const local=await s.browser.newPage();await local.goto(f.fileURL);await local.waitForFunction(()=>document.body.hidden);await front(local);
  const pid=name==='chrome'?s.browser.process().pid:(await s.page.driver.getCapabilities()).get('moz:processID');
  const windows=input('search','--onlyvisible','--pid',String(pid),'--class',name==='chrome'?'google-chrome':'firefox').toString().trim().split(/\s+/);
  assert.equal(windows.length,1,'Resize only the disposable test window');
  input('windowsize',windows[0],1400,1200);
  async function previewFrame() {
    if(name==='chrome'){const fr=await local.waitForFrame(fr=>fr.url().includes('/renderer.html#'));return {evaluate:fr.evaluate.bind(fr),waitForFunction:(fn,options={},...args)=>fr.waitForFunction(fn,{polling:50,...options},...args)};}
    const fr={evaluate:async(fn,...args)=>{await local.focus();await local.driver.switchTo().frame(0);try{return await local.driver.executeScript(`return (${fn.toString()})(...arguments)`,...args);}finally{await local.driver.switchTo().defaultContent();}}};
    fr.waitForFunction=(fn,options={},...args)=>local.driver.wait(()=>fr.evaluate(fn,...args),options.timeout??10000,fn.toString());return fr;
  }
  page=local;frame=await previewFrame();
  async function locate(selector,block='center') {
    await page.evaluate(()=>document.querySelector('iframe').scrollIntoView({block:'center',behavior:'instant'}));
    const b=await frame.evaluate(({selector,block})=>{const n=document.querySelector(selector);assertExists(n);function assertExists(n){if(!n)throw Error('Missing '+selector);}n.scrollIntoView({block,behavior:'instant'});const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};},{selector,block});
    const outer=await screenBox(page,'iframe');return {...b,x:b.x+outer.x,y:b.y+outer.y};
  }
  async function readingViewport(){
    const outer=await screenBox(page,'iframe'),bottom=await frame.evaluate(()=>document.getElementById('reader:contents')?.getBoundingClientRect().bottom??0);
    return diagramViewport(outer,bottom);
  }
  async function mode(value){await press(page,'#theme');key(value==='light'?'Home':'End');key('Return');await frame.waitForFunction(m=>document.documentElement.dataset.theme===m,{},value);}
  async function refresh(raw){
    // Read the job first: live reload can render the new file before Refresh is pressed.
    const before=view==='reader'?(await facts(page)).stamp.job:0;
    source=raw;await writeFile(f.file,source);
    if(view==='preview'){await front(local);await reloadPreview(local,()=>key('ctrl+r'));frame=await previewFrame();}
    else {await press(page,'#refresh');await page.waitForFunction(j=>document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},before);if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');}
    await frame.waitForFunction(()=>document.querySelector('#healthy-tail'));
  }
  async function profile(value){
    if(await page.evaluate(()=>document.querySelector('#profile').value)!==value){
      const before=view==='reader'?(await facts(page)).stamp.job:0;
      await press(page,'#profile');key(value==='technical'?'End':'Home');if(value==='commonmark')key('Down');key('Return');
      if(view==='reader')await page.waitForFunction((v,j)=>document.querySelector('#profile').value===v&&document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>j,{},value,before);
      else await page.waitForFunction(v=>document.querySelector('#profile').value===v&&!document.querySelector('#profile').disabled&&document.querySelector('#profile').getAttribute('aria-busy')!=='true',{},value);
      check(view+' profile keeps keyboard focus after rerender',await page.evaluate(()=>document.activeElement===document.querySelector('#profile')));
    }
    currentProfile=value;
  }
  async function inspect(index){const svg=await frame.evaluate(i=>decodeURIComponent(document.querySelectorAll('.mermaid-image')[i].src.split(',').slice(1).join(',')),index);return frame.evaluate(inspectDiagramSVG,svg);}
  async function labelBackgrounds(data,svg,box){
    const fx=box.x-Math.floor(box.x),fy=box.y-Math.floor(box.y);
    data.labelBackgrounds??=[];
    assert.ok(data.texts.every(t=>t.glyphBox),'Missing measured glyph bounds');
    const labels=data.texts.filter(t=>sequenceLabelBacking(data,t)&&!data.labelBackgrounds.some(p=>p.index===t.index&&p.bounds.x===t.glyphBox.x&&p.bounds.y===t.glyphBox.y&&Math.abs(p.fx-fx)<.02&&Math.abs(p.fy-fy)<.02));
    if(labels.length)data.labelBackgrounds.push(...await frame.evaluate(sequenceLabelBackgrounds,{svg,box,labels}));
  }
  async function ocrBox(data,svg,text,image,viewport=image){
    return frame.evaluate(labelOCRRasterBox,{data,svg,text,image,viewport,core:labelOCRBox(data,text,image)});
  }
  async function ocrFilters(data,svg,text,image,palette){
    assert.ok(text.glyphBox,'Missing measured glyph bounds');
    const fx=image.x-Math.floor(image.x),fy=image.y-Math.floor(image.y);
    let reference=data.labelBackgrounds?.find(p=>p.index===text.index&&p.bounds.x===text.glyphBox.x&&p.bounds.y===text.glyphBox.y&&Math.abs(p.fx-fx)<.02&&Math.abs(p.fy-fy)<.02);
    if(!reference)[reference]=await frame.evaluate(sequenceLabelBackgrounds,{svg,box:image,labels:[text]});
    const background=labelBackdropColor(reference,defaults[palette].paper);
    return labelOCRFilters(reference.foreground,palette,!!sequenceLabelBacking(data,text),background);
  }
  async function focusDiagram(sel,id){
    const heading=await frame.evaluate(sel=>document.querySelector(sel).previousElementSibling.id,sel);
    center(await locate('#'+heading),click);
    let focused=false;
    for(let i=0;i<20;i++){
      key('Tab');
      if(await frame.evaluate(sel=>document.activeElement===document.querySelector(sel+' .mermaid-viewport'),sel)){focused=true;break;}
    }
    check(id+' native Tab reaches the wide diagram',focused);
    await locate(sel+' img','start');
    const outer=await screenBox(page,'iframe'),visible=await readingViewport();
    const state=await frame.evaluate(sel=>{
      const e=document.querySelector(sel+' .mermaid-viewport'),r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return {x:r.x,y:r.y,w:r.width,h:r.height,focus:e.matches(':focus-visible'),width:parseFloat(s.outlineWidth),color:s.outlineColor,paper:getComputedStyle(document.body).backgroundColor};
    },sel);
    const y=Math.max(visible.y+10,outer.y+state.y+10),h=Math.min(60,outer.y+state.y+state.h-y,visible.y+visible.h-y);
    const region={x:outer.x+state.x-6,y,w:6,h};
    check(id+' keyboard focus has an on-display ring',state.focus&&state.width>=2&&region.x>=0&&h>10,state);
    const shot=await capture(id+'-scroll-focus'),pixels=ink(shot,crop(region)),rgb=state.color.match(/\d+/g).map(Number);let count=0;
    for(let i=0;i<pixels.length;i+=3)if(rgb.every((v,j)=>Math.abs(pixels[i+j]-v)<=1))count++;
    const hex=c=>'#'+c.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    const ratio=contrast(hex(state.color),hex(state.paper));
    check(id+' scroll focus is visibly contrasting',count>=20&&ratio>=3,{count,contrast:ratio,capture:shot.split('/').pop()});
  }
  async function caseCheck(c,index,palette,collection){
    const id=`${collection===report.qualification.matrix?'inventory':collection===report.qualification.upstream?'upstream':'syntax'}-${view}-${currentProfile}-${palette}-${c.id}`,sel=`figure[data-mermaid="${index}"]`;
    const row={id:c.id,family:c.family,detection:c.detection,view,profile:currentProfile,palette,expected:c.expected??'rendered',sourceSHA256:sha(c.source),outcome:'untested'};collection.push(row);
    try {
      await frame.waitForFunction(sel=>{const e=document.querySelector(sel);return !!e&&(e.classList.contains('engine-unavailable')||e.querySelector('img')?.complete);},{},sel);
      const state=await frame.evaluate(sel=>{const e=document.querySelector(sel);return {code:e.querySelector('code')?.textContent,image:!!e.querySelector('.mermaid-image'),caption:e.querySelector('figcaption')?.textContent,alt:e.querySelector('img')?.alt,inline:!!e.querySelector('svg,script,iframe,a,[onclick]')};},sel);
      check(id+' preserves exact source and has no active markup',state.code===c.source+'\n'&&!state.inline,state);
      if(c.expected==='fallback') {
        const diagnostic=new RegExp((c.diagnostic??'unsupported')+'.*Source.*retained','i');
        check(id+' has explicit expected fallback below unrelated input quotas',!state.image&&diagnostic.test(state.caption)&&!/(?:limit exceeded|SVG safety)/i.test(state.caption),state);
        const b=await locate(sel+' figcaption'),shot=await capture(id);text(shot,diagnostic,crop(b));
        await locate(sel+' pre');
        const glyph=await frame.evaluate(({sel,keyword})=>{const code=document.querySelector(sel+' code'),walk=document.createTreeWalker(code,NodeFilter.SHOW_TEXT);let n;while(n=walk.nextNode()){const at=n.textContent.indexOf(keyword);if(at<0)continue;const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+keyword.length);const b=r.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};}throw Error('Missing source keyword');},{sel,keyword:c.keyword});
        const outer=await screenBox(page,'iframe'),region={x:outer.x+glyph.x-4,y:outer.y+glyph.y-4,w:glyph.w+8,h:glyph.h+8};row.sourceBox={outer,glyph,region};
        // Invert dark source crops before OCR; the retained full-display PNG is unchanged.
        text(await capture(id+'-source'),new RegExp(c.keyword.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'),crop(region),7,palette==='dark'?['-negate']:[]);
        row.outcome='verified-fallback';
      } else {
        check(id+' decodes a bounded image with accessible source',state.image&&!!state.alt,state);
        const svg=await frame.evaluate(sel=>decodeURIComponent(document.querySelector(sel+' img').src.split(',').slice(1).join(',')),sel),data=await frame.evaluate(inspectDiagramSVG,svg);
        if(c.keyRows){
          const keyData=await frame.evaluate(sel=>{
            const table=document.querySelector(sel+' .mermaid-key');if(!table)return null;
            return {rows:[...table.tBodies[0].rows].map(tr=>({kind:tr.dataset.kind,depth:Math.round((parseFloat(tr.cells[0].style.paddingInlineStart)-.8)/1.25),label:tr.cells[0].textContent,value:Number(tr.cells[1].textContent)})),values:[...table.tBodies[0].rows].map(tr=>tr.cells[1].textContent)};
          },sel);
          check(id+' has a readable treemap key',!!keyData);data.key=keyData.rows;
          assert.deepEqual(keyData.values,c.keyRows.map(r=>String(r.value)),'Key values must be exact visible numbers');
        }
        if(c.repetitionRows){
          data.repetitionKey=await frame.evaluate(sel=>{
            const table=document.querySelector(sel+' .mermaid-repetition-key');if(!table)return null;
            return [...table.tBodies[0].rows].map(tr=>({rule:tr.cells[0].textContent,expression:tr.cells[1].textContent,min:tr.cells[2].textContent,max:tr.cells[3].textContent==='No limit'?null:tr.cells[3].textContent}));
          },sel);
          check(id+' has an exact repetition-count key',!!data.repetitionKey);
        }
        const semanticCase=collection===report.qualification.matrix?{...c,id:'inventory-'+c.id,labels:c.labels??labels[c.family]}:c.labels?c:{...c,labels:labels[c.family]};
        for(const expected of Object.values(c.accessibility??{}))if(expected)check(id+' retains accessibility metadata',state.alt.replace(/\s+/g,' ').includes(expected.replace(/\s+/g,' ')),state.alt);
        if(c.noticeContains){
          for(const expected of c.noticeContains)check(id+' retains visible note '+expected,state.caption.includes(expected),state.caption);
          const caption=await locate(sel+' figcaption');text(await capture(id+'-notice'),/not drawn|legacy conversion|scale statement/i,crop(caption));
        }
        const presentation=await frame.evaluate(sel=>{
          const e=document.querySelector(sel+' img'),v=document.querySelector(sel+' .mermaid-viewport');
          if(v)v.scrollLeft=0;
          return {natural:!!v,label:v?.getAttribute('aria-label'),wide:!!v&&v.scrollWidth>v.clientWidth+1,width:e.getBoundingClientRect().width,declaredWidth:Number(e.getAttribute('width')),pageWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth};
        },sel);
        const contrast=c.family==='sequence'&&(!!c.rectangles?.length||c.boxes?.some(b=>b.color&&b.color!=='transparent'));
        check(id+' uses a renderer-owned readable-size region',presentation.natural,presentation);
        check(id+' names the diagram without assuming overflow',presentation.label==='Mermaid diagram at readable size',presentation.label);
        check(id+' retains native image size without page overflow',presentation.width===presentation.declaredWidth&&presentation.pageWidth<=presentation.viewportWidth,presentation);
        const wide=presentation.wide;
        if(wide)await focusDiagram(sel,id);
        else if(['sequence-contrast-cross-head','minimal-flow'].includes(c.id)){
          const heading=await frame.evaluate(sel=>document.querySelector(sel).previousElementSibling.id,sel);
          center(await locate('#'+heading),click);key('Tab');
          check(id+' small diagram introduces no extra keyboard stop',await frame.evaluate(sel=>document.activeElement===document.querySelector(sel+' summary'),sel));
        }
        let b=await locate(sel+' img'),viewport=await readingViewport();const tall=diagramNeedsScroll(b,viewport);
        if(tall||wide){b=await locate(sel+' img','start');viewport=await readingViewport();}
        const port=wide?await locate(sel+' .mermaid-viewport','start'):null;
        if(wide)b=await locate(sel+' img','start');
        row.imageBox=b;row.presentation=presentation;
        check(id+' image viewport fits horizontally and is reachable',(wide?port.x>=0&&port.x+port.w<=1400:b.x>=0&&b.x+b.w<=1400)&&((tall||wide)?b.y>=viewport.y-1&&b.y<1200:b.y>=0&&b.y+b.h<=1200),{image:b,viewport,port});
        row.geometry=data;
        if(contrast)await labelBackgrounds(data,svg,b);
        const shot=await capture(id);
        const marks=semanticVerdict(semanticCase,data);
        if(marks.some(m=>m.asset))data.iconRasters=await frame.evaluate(rasterizeIconAssets,iconRasterAssets(data,marks,b));
        for(const word of c.absent??[])check(id+' omits syntax-only label '+word,!data.texts.some(t=>t.text.includes(word)));
        if(tall||wide){
          const seenLabels=new Set(),seenMarks=new Set();row.scrollCaptures=[];let complete=false,direction='Right';
          for(let step=0;step<(wide?64:16);step++){
            const outer=await screenBox(page,'iframe');
            const {local,contentsBottom,port}=await frame.evaluate(sel=>{
              const r=document.querySelector(sel+' img').getBoundingClientRect(),v=document.querySelector(sel+' .mermaid-viewport'),p=v?.getBoundingClientRect();
              return {local:{x:r.x,y:r.y,w:r.width,h:r.height},contentsBottom:document.getElementById('reader:contents')?.getBoundingClientRect().bottom??0,
                port:p?{x:p.x+v.clientLeft,y:p.y+v.clientTop,w:v.clientWidth,h:v.clientHeight,left:v.scrollLeft,total:v.scrollWidth}:null};
            },sel);
            b={...local,x:outer.x+local.x,y:outer.y+local.y};
            const visible=diagramViewport(outer,contentsBottom);
            const clip=diagramClip(b,visible,port?{...port,x:outer.x+port.x,y:outer.y+port.y}:visible);
            if(contrast)await labelBackgrounds(data,svg,b);
            if(marks.some(m=>m.asset))data.iconRasters=await frame.evaluate(rasterizeIconAssets,iconRasterAssets(data,marks,b));
            check(id+' scroll region stays on display',clip.w>0&&clip.h>0&&clip.y>=0,clip);
            const file=step===0?shot:await capture(id+'-scroll-'+step),part=paintedVerdict(semanticCase,data,file,b,clip);
            for(const i of part.labelIndexes)seenLabels.add(i);for(const i of part.markIndexes)seenMarks.add(i);
            row.scrollCaptures.push({capture:file.split('/').pop(),box:b,clip,labels:part.labelIndexes,marks:part.markIndexes,...(data.iconRasters?{iconRasters:data.iconRasters}:{})});
            const ocrIndex=labelOCRIndex(data,part.labelIndexes,c.ocr);
            if(ocrIndex!==undefined){const t=data.texts[ocrIndex];text(file,new RegExp(t.text,'i'),crop(await ocrBox(data,svg,t,b,clip)),7,await ocrFilters(data,svg,t,b,palette));}
            if(part.requiredLabels.every(i=>seenLabels.has(i))&&part.requiredMarks.every(i=>seenMarks.has(i))){complete=true;break;}
            if(wide){
              const atEdge=direction==='Right'?port.left+port.w>=port.total-1:port.left<=1;
              if(!atEdge){
                input('key','--repeat',String(Math.max(1,Math.floor(port.w*.6/40))),'--repeat-delay','15',direction);await delay(200);
                const after=await frame.evaluate(sel=>document.querySelector(sel+' .mermaid-viewport').scrollLeft,sel);
                check(id+' native horizontal key advances the diagram',direction==='Right'?after>port.left:after<port.left,{before:port.left,after,direction});
                continue;
              }
              direction=direction==='Right'?'Left':'Right';
            }else if(step===0)center(clip,click);
            const before=b.y;key('Next');await delay(180);
            const after=await frame.evaluate(sel=>document.querySelector(sel+' img').getBoundingClientRect().y,sel);
            check(id+' native PageDown advances the diagram',after<before-outer.y-1,{before:before-outer.y,after});
          }
          check(id+' every required label and geometry region was visibly reached',complete,{labels:[...seenLabels],marks:[...seenMarks]});
          row.visual={paintedLabels:seenLabels.size,semanticMarks:seenMarks.size,captures:row.scrollCaptures.length};
        }else row.visual=paintedVerdict(semanticCase,data,shot,b);
        check(id+' expected semantics and painted labels/geometry',true,row.visual);
        if(c.keyRows){
          row.keyCaptures=[];
          for(const [i,expected] of c.keyRows.entries()){
            const keyRow=sel+' .mermaid-key tbody tr:nth-child('+(i+1)+')',r=await locate(keyRow);
            check(id+' key row fits display '+i,r.x>=0&&r.y>=0&&r.x+r.w<=1400&&r.y+r.h<=1200,r);
            const file=await capture(id+'-key-'+i);row.keyCaptures.push(file.split('/').pop());
            text(file,new RegExp(expected.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'),crop(r),7,palette==='dark'?['-negate']:[]);
            text(file,new RegExp('\\b'+String(expected.value).replace('.','\\.')+'\\b'),crop(r),7,palette==='dark'?['-negate']:[]);
          }
        }
        if(c.repetitionRows){
          row.repetitionCaptures=[];row.repetitionBounds=[];
          for(const [i,expected] of c.repetitionRows.entries()){
            const keyRow=sel+' .mermaid-repetition-key tbody tr:nth-child('+(i+1)+')',r=await locate(keyRow);
            check(id+' repetition row fits display '+i,r.x>=0&&r.y>=0&&r.x+r.w<=1400&&r.y+r.h<=1200,r);
            const outer=await screenBox(page,'iframe'),cells=(await frame.evaluate(selector=>[...document.querySelector(selector).cells].map(cell=>{
              const text=cell.querySelector('bdi');if(!text)throw Error('Missing repetition cell text');
              const range=document.createRange();range.selectNodeContents(text);const b=range.getBoundingClientRect();
              return {x:b.x-2,y:b.y-2,w:b.width+4,h:b.height+4};
            }),keyRow)).map(cell=>({...cell,x:cell.x+outer.x,y:cell.y+outer.y}));
            row.repetitionBounds.push({row:i,box:r,cells});
            const shot=await capture(id+'-repetition-'+i);row.repetitionCaptures.push(shot.split('/').pop());
            text(shot,new RegExp('\\b'+expected.rule+'\\b'),crop(r),7,palette==='dark'?['-negate']:[]);
            for(const [column,value] of [[3,expected.min],[4,expected.max??'No limit']]){
              const selector=keyRow+' > :nth-child('+column+')',box=cells[column-1],pattern=new RegExp('\\b'+value+'\\b','i'),filters=labelOCRFilters(undefined,palette);
              text(shot,pattern,crop(box),7,filters);
              if(i===0&&column===4){
                try{
                  await frame.evaluate(selector=>document.querySelector(selector).style.color='transparent',selector);await delay(100);
                  const hidden=await capture(id+'-repetition-negative');
                  const seen=words(hidden,crop(box),7,filters);
                  check(id+' detects hidden repetition-count pixels',!pattern.test(seen),{expected:value,seen});
                }finally{await frame.evaluate(selector=>document.querySelector(selector).style.removeProperty('color'),selector);}
              }
            }
          }
        }
        // OCR is independent of the XML labels and raster-stroke locator.
        const ocrIndex=labelOCRIndex(data,data.texts.map((_,i)=>i),c.ocr,semanticCase.labels??[]);
        const word=c.ocr??data.texts[ocrIndex]?.text;
        if(word&&!tall&&!wide){const t=data.texts[ocrIndex];assert.ok(t&&t.text.includes(word),'Requested OCR label must be visible and upright');
          text(shot,new RegExp(word,'i'),crop(await ocrBox(data,svg,t,b)),7,await ocrFilters(data,svg,t,b,palette));}
        row.outcome=c.policyCase?'verified-inert-policy-control':'rendered';
        const negativeLabel=c.id==='sequence-rect-title-accessibility'?'Highlighted message':['sequence-contrast-crossing-activation','sequence-contrast-crossing-lifeline'].includes(c.id)?'crossing message over B':null;
        if(negativeLabel){
          const target=data.texts.find(t=>t.text===negativeLabel),[vx,,vw]=data.viewBox;
          await frame.evaluate(({sel,left})=>{const p=document.querySelector(sel+' .mermaid-viewport');if(p)p.scrollLeft=left;},{sel,left:Math.max(0,Math.round((target.box.x-vx)*b.w/vw-40))});
          b=await locate(sel+' img','start');
          const visible=await readingViewport(),outer=await screenBox(page,'iframe');
          const p=await frame.evaluate(sel=>{const e=document.querySelector(sel+' .mermaid-viewport'),r=e?.getBoundingClientRect();return r?{x:r.x+e.clientLeft,y:r.y+e.clientTop,w:e.clientWidth,h:e.clientHeight}:null;},sel);
          const clip=diagramClip(b,visible,p?{...p,x:outer.x+p.x,y:outer.y+p.y}:visible);
          await labelBackgrounds(data,svg,b);
          row.messageControl={label:negativeLabel,box:b,clip};
          const before=await capture(id+'-message-control-original');
          const present=paintedVerdict(semanticCase,data,before,b,clip);
          check(id+' message negative begins with visible original ink',present.labelIndexes.includes(data.texts.indexOf(target)));
          const original=await frame.evaluate(sel=>document.querySelector(sel+' img').src,sel);
          try{
            await frame.evaluate(async({sel,svg,negativeLabel})=>{
              const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
              const labels=[...doc.querySelectorAll('text')].filter(n=>n.textContent===negativeLabel);
              if(labels.length!==1)throw Error('Sequence pixel control must alter exactly one label');
              labels[0].setAttribute('fill','none');labels[0].setAttribute('stroke','none');
              const image=document.querySelector(sel+' img');image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(doc.documentElement));await image.decode();
            },{sel,svg,negativeLabel});
            const hidden=await capture(id+'-hidden-message');
            assert.throws(()=>paintedVerdict(semanticCase,data,hidden,b,clip),error=>error.message==='Unpainted label '+negativeLabel);
            check(id+' rejects a blank label backing on the full display',true);
          }finally{
            const restored=await frame.evaluate(async({sel,original})=>{const image=document.querySelector(sel+' img');image.src=original;await image.decode();return image.src===original;},{sel,original});
            check(id+' restores the original Sequence image after pixel control',restored);
            const restoredShot=await capture(id+'-message-control-restored');
            check(id+' restored message ink is visible again',paintedVerdict(semanticCase,data,restoredShot,b,clip).labelIndexes.includes(data.texts.indexOf(target)));
          }
        }
        if(c.policyCase){
          check(id+' contains no active links, callbacks or menu targets',!/<(?:a|script|foreignObject)\b|\b(?:href|on\w+)=|mermaid-policy-probe|external-element-id/i.test(svg));
          const before=await page.evaluate(()=>location.href);center(b,click);await delay(150);
          check(id+' image click cannot navigate',await page.evaluate(()=>location.href)===before);
          check(id+' does not read or request participant menu destinations',f.requests.length===0,f.requests);
        }
        if(c.markerStyle){
          const original=await frame.evaluate(sel=>document.querySelector(sel+' img').src,sel);
          const controlFrame=async()=>{
            const outer=await screenBox(page,'iframe'),visible=await readingViewport();
            const {image,port}=await frame.evaluate(sel=>{
              const image=document.querySelector(sel+' img').getBoundingClientRect(),v=document.querySelector(sel+' .mermaid-viewport'),p=v.getBoundingClientRect();
              return {image:{x:image.x,y:image.y,w:image.width,h:image.height},port:{x:p.x+v.clientLeft,y:p.y+v.clientTop,w:v.clientWidth,h:v.clientHeight}};
            },sel);
            const box={...image,x:outer.x+image.x,y:outer.y+image.y};
            return {box,clip:diagramClip(box,visible,{...port,x:outer.x+port.x,y:outer.y+port.y})};
          };
          try {
            for(const [name,color] of [['wrong-hue','#aa5521'],['missing-line','none']]){
              await frame.evaluate(async({sel,svg,stroke,color})=>{
                const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),lines=[...doc.querySelectorAll('line')].filter(n=>n.getAttribute('stroke')===stroke);
                if(lines.length!==1)throw Error('Marker pixel control must alter exactly one line');
                lines[0].setAttribute('stroke',color);
                const image=document.querySelector(sel+' img');image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(doc.documentElement));await image.decode();
              },{sel,svg,stroke:c.markerStyle.stroke,color});
              await delay(100);
              const current=await controlFrame();
              const changed=await capture(id+'-negative-'+name);
              assert.throws(()=>paintedVerdict(semanticCase,data,changed,current.box,current.clip),/Authored line color is not painted/);
              check(id+' pixel oracle rejects '+name,true);
            }
          } finally {
            const restored=await frame.evaluate(async({sel,original})=>{const image=document.querySelector(sel+' img');image.src=original;await image.decode();return image.src===original;},{sel,original});
            check(id+' restores the original image after pixel controls',restored);
            const current=await controlFrame(),shot=await capture(id+'-marker-restored');
            check(id+' restored marker pixels pass the original oracle',paintedVerdict(semanticCase,data,shot,current.box,current.clip).semanticMarks>0);
          }
        }
        if(view==='preview'&&palette==='light'&&c.bars){
          assert.throws(()=>semanticVerdict({...c,bars:c.bars.toReversed()},data));
          if(c.line)assert.throws(()=>semanticVerdict({...c,line:c.line.map(v=>v+5)},data));
          check(c.id+' oracle rejects wrong bar heights and any supplied line values',true);
        }
        if(view==='preview'&&palette==='light'&&c.id==='pie'&&c.proportions){
          assert.throws(()=>semanticVerdict({...c,proportions:[1/3,1/3,1/3]},data));check('pie oracle rejects incorrect proportions',true);
          await frame.evaluate(sel=>{document.querySelector(sel+' img').style.visibility='hidden';},sel);
          try {const blank=await capture(id+'-negative-control-blank-pie');assert.throws(()=>paintedVerdict(c,data,blank,b));check('pixel oracle rejects deliberately blank image',true);}
          finally {await frame.evaluate(sel=>{document.querySelector(sel+' img').style.removeProperty('visibility');},sel);}
        }
        if(view==='preview'&&palette==='light'&&representatives.some(r=>r.id===c.id)&&c.relations){
          const mutated=structuredClone(data);mutated.texts=mutated.texts.filter(t=>!t.text.includes(c.labels[0]));assert.throws(()=>semanticVerdict(c,mutated));
          check(c.id+' oracle rejects a deliberately missing label',true);
          if(c.id==='flowchart'){const reversed={...c,relations:c.relations.map(([a,b])=>[b,a])};assert.throws(()=>semanticVerdict(reversed,data));check('flowchart oracle rejects reversed connections',true);}
        }
        row.geometry=data;
      }
    } catch(error){row.outcome='failed';row.error=String(error);report.qualification.findings.push({case:id,error:String(error)});console.error(id,String(error));}
  }
  const run=async(cases,collection)=>{
    if(caseFilter.length)cases=cases.filter(c=>caseFilter.includes(c.id));
    for(let start=0;start<cases.length;start+=7){
      const batch=cases.slice(start,start+7),compare=collection===report.qualification.upstream&&view==='reader';
      if(compare)await frame.evaluate(()=>{const Native=Worker;window.mmWire=null;window.Worker=class extends Native{constructor(...a){super(...a);window.Worker=Native;this.addEventListener('message',e=>{if(e.data.kind==='result')window.mmWire=e.data.mermaid;});}};});
      await refresh(documentFor(batch));
      if(compare){
        const built=await build({stdin:{contents:"export {renderMermaid} from './src/mermaid';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',plugins:mermaidPatches});
        const node=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
        const expected=await node.renderMermaid(batch.map(c=>c.source)),actual=await frame.evaluate(()=>window.mmWire);
        assertWireLabels(await frame.evaluate(wireLabelParts,actual),await frame.evaluate(wireLabelParts,expected));
        check('upstream batch '+start+' worker preserves Node dispositions and exact labels with local font metrics',true,{ids:batch.map(c=>c.id),nodeSHA256:sha(JSON.stringify(expected)),workerSHA256:sha(JSON.stringify(actual))});
      }
      for(const p of ['github','technical']){
        await profile(p);
        for(const m of ['light','dark']){await mode(m);for(const [i,c] of batch.entries())await caseCheck(c,i,m,collection);}
      }
      await profile('commonmark');
      const literal=await frame.evaluate(()=>({images:document.querySelectorAll('.mermaid-image').length,source:[...document.querySelectorAll('code.language-mermaid')].map(c=>c.textContent)}));
      check(view+' CommonMark retains the same complete batch as literal code',literal.images===0&&JSON.stringify(literal.source)===JSON.stringify(batch.map(c=>c.source+'\n')),literal);
      const shot=await capture(view+'-commonmark-'+serial);report.qualification.profileControls.push({view,ids:batch.map(c=>c.id),capture:shot.split('/').pop(),literal:true});
      await profile('github');
    }
  };
  for(const readingView of ['preview','reader']){
    if(readingView==='reader'){
      page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});await ready(page);await front(page);frame=await page.renderer();view='reader';await press(page,'#pause');

    }
    if(['full','representatives'].includes(scope))await run(representatives,report.qualification.syntax);
    if(['full','inventory'].includes(scope)){
      await run(inventory,report.qualification.matrix);
    }
    if(['full','syntax'].includes(scope)){
      await run(syntaxCases,report.qualification.syntax);
    }
    if(['full','upstream'].includes(scope))await run([...upstreamCases,...upstreamVariants,...policyCases],report.qualification.upstream);
  }
  const matrixRows=[...report.qualification.matrix,...report.qualification.syntax,...report.qualification.upstream];
  assert.equal(matrixRows.length,selected.length*2*2*2,'Every selected case needs both views, profiles and palettes');
  for(const c of selected)assert.equal(new Set(matrixRows.filter(r=>r.id===c.id).map(r=>[r.view,r.profile,r.palette].join(':'))).size,8,'Incomplete matrix for '+c.id);
  if(scope==='representatives') {if(report.qualification.findings.length)throw Error('Representative failures: '+report.qualification.findings.length);return;}
  const context={name,s,f,report,ui,local,get page(){return page;},get frame(){return frame;},front,press,mode,profile,refresh,facts,ready,locate,documentFor,caseCheck,run,
    setView(p,fr,v){page=p;frame=fr;view=v;},previewFrame};
  if(['full','stress'].includes(scope)){
    const {mermaidStress}=await import('./mermaid-qualification-stress.mjs');await mermaidStress(context);
  }
  if(['full','lifecycle'].includes(scope)){
    const {mermaidLifecycle}=await import('./mermaid-qualification-lifecycle.mjs');await mermaidLifecycle(context);
  }
  check('no diagram, plugin, image, font or stylesheet fixture request escaped',f.requests.length===0,f.requests);
  await page.close();await local.close();
  if(report.qualification.findings.length)throw Error('Qualification failures: '+report.qualification.findings.length);
}
