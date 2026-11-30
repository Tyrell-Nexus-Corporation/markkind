// Fresh worker output, real sanitized pixels and deliberate corruptions. Not installed qualification.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEventModel } from '@mermaid-js/diagram-eventmodeling';
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { radarVerdict, eventModelVerdict } from './mermaid-radar-event-semantics.mjs';

const root=process.env.MARKKIND_REPOSITORY??join(import.meta.dirname,'..');
const [{mermaidPatches},{inventory,representatives,syntax},{inspectDiagramSVG,isColorBlend,isBorderBlend}]=await Promise.all([
  import(join(root,'scripts/mermaid-compat-patch.mjs')),
  import(join(root,'tests/mermaid-qualification-cases.mjs')),
  import(join(root,'tests/mermaid-semantics.mjs'))
]);
const cases=new Map([...inventory,...representatives,...syntax].filter(c=>['radar','eventmodeling'].includes(c.family)&&c.expected==='rendered')
  .map(c=>[c.id,c]));
const I='eventmodeling',R='radar-circle-positional',P='radar-polygon-detailed',H='radar-plain-header';
const E='eventmodeling-frames-data-gwt-accessibility',A='eventmodeling-reset-aliases-datatypes';
const palettes=['light','dark'];
const verdict=c=>c.family==='radar'?radarVerdict:eventModelVerdict;
const one=(ms,why)=>{assert.equal(ms.length,1,why);return ms[0];};
const byTag=(d,tag)=>d.shapes.filter(s=>s.tag===tag);
const label=(d,name)=>one(d.texts.filter(t=>t.text===name),'unique text '+name);
const rectFor=(d,t)=>one(byTag(d,'rect').filter(s=>s.group===t.group),'owner rectangle '+t.text);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const lineDelta=(p,[a,b])=>Math.abs((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]))/distance(a,b);
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const maxDelta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const diagramPaper={light:'#fcfbf8',dark:'#202123'};
const replace=(source,pattern,value)=>{
  const changed=source.replace(pattern,value);
  assert.notEqual(changed,source,'Source mutation must change an original token');
  return changed;
};

function eventSourceVerdict(c){
  const {model,diagnostics}=parseEventModel(c.source);
  assert.deepEqual(diagnostics.filter(d=>d.severity==='error'),[]);
  assert.deepEqual(model.frames.map(f=>[f.id,f.keyword,f.name,f.reset,f.sources,f.dataRef]),
    c.eventFrames.map(f=>[f.id,f.keyword,f.name,!!f.reset,f.sources,f.dataRef]),'Event frame spelling, IDs, reset flags and source ownership');
  assert.deepEqual(model.entities.map(e=>e.name),c.entities??[],'Event entity declarations');
  assert.deepEqual(model.dataBlocks.map(b=>({name:b.name,...b.data})),c.dataBlocks??[],'Event data-block declarations');
  const phases=['given','when','then'];
  assert.deepEqual(model.gwts.map(g=>[g.frame,...phases.map(p=>g[p].map(s=>[s.keyword,s.name]))]),
    (c.gwts??[]).map(g=>[g.frame,...phases.map(p=>g[p])]),'Event GWT owner and step order');
  if(c.id===E){
    assert.deepEqual(model.notes.map(n=>[n.frame,n.data.type,n.data.text]),[['04','text','Created by the cart']]);
    assert.deepEqual(model.frames.map(f=>f.data&&[f.data.type,f.data.text]),[
      ['text','"screen": "cart"'],['jsobj','"sku":"A"'],undefined,['md','"delta":1'],undefined
    ],'Event inline types and payloads remain attached even when a block overrides the drawing');
  }else assert.deepEqual(model.frames.map(f=>f.data?.type),c.eventFrames.map(f=>f.dataType),'Event inline data type ownership');
}

test('Event source-only ownership, aliases and types are not inferred from the SVG',async t=>{
  for(const id of [I,E,A])await t.test(id,()=>eventSourceVerdict(cases.get(id)));
  for(const [name,id,original,wrong,error] of [
    ['GWT owner',E,'gwt 04','gwt 05',/GWT owner/],
    ['GWT steps',E,'given ui Cart','given ui AddItem',/GWT owner and step/],
    ['entity declaration',E,'entity ItemAdded','entity Inventory.ItemAdded',/entity declarations/],
    ['data-block type',E,'data CartData `json`','data CartData `text`',/data-block declarations/],
    ['frame data type',A,'Boot `figma`','Boot `uri`',/inline data type ownership/]
  ])await t.test('rejects wrong '+name,()=>{
    const c=cases.get(id),source=replace(c.source,original,wrong);
    assert.throws(()=>eventSourceVerdict({...c,source}),error);
  });
});

// Apply changes to sanitized XML, then pass the altered result through the same sanitizer and measurement.
const domMutations=[
  ['missing Radar spoke',R,(d)=>[byTag(d,'line')[0].index,'remove'],/spoke count/],
  ['shifted Radar spoke',R,(d)=>[byTag(d,'line')[1].index,'transform','translate(12 0)'],/clockwise axis/],
  ['detached Radar axis label',R,(d)=>[label(d,'Beta').index,'transform','translate(12 0)'],/detached axis label/],
  ['hidden Radar tick',R,(d)=>[byTag(d,'circle')[1].index,'stroke-opacity','0'],/graticule is not painted/],
  ['off-center Radar tick',R,(d)=>[byTag(d,'circle')[1].index,'cx','365'],/tick center/],
  ['missing Radar curve',H,(d)=>[byTag(d,'path')[0].index,'remove'],/curve count/],
  ['shifted Radar round controls, same vertices',R,(d)=>{
    const s=byTag(d,'path')[0],commands=structuredClone(s.commands);commands[1].v[0]+=10;
    return [s.index,'d',commands.map(c=>c.op+c.v.join(',')).join(' ')];
  },/round curve controls/],
  ['Radar legend detached from swatch',R,(d)=>[label(d,'Boat').index,'transform','translate(22 0)'],/detached or reordered legend/],
  ['Radar legend wrong swatch hue',R,(d)=>[byTag(d,'rect')[0].index,'fill','#123456'],/wrong legend owner\/swatch/],
  ['missing Event lane',E,(d)=>[rectFor(d,label(d,'Events')).index,'remove'],/missing\/extra frame or lane/],
  ['shifted Event frame column',E,(d)=>[label(d,'Validate').group,'transform','translate(6 0)'],/frame time\/position/],
  ['swapped Event frame time',A,(d)=>[label(d,'Boot').index,'text','Retry',label(d,'Retry').index,'text','Boot'],/frame time\/position/],
  ['wrong Event frame kind within the same lane',A,(d)=>{
    const boot=rectFor(d,label(d,'Boot')),start=rectFor(d,label(d,'Start'));
    return [boot.index,'fill',start.fill,boot.index,'stroke',start.stroke,start.index,'fill',boot.fill,start.index,'stroke',boot.stroke];
  },/frame kind paint/],
  ['Event stream frame placed in the default Events lane',E,(d)=>{
    const events=rectFor(d,label(d,'Events')),inventory=rectFor(d,label(d,'Stream: Inventory'));
    return [d.texts.filter(t=>t.text==='ItemAdded').at(-1).group,'transform',`translate(0 ${events.box.y-inventory.box.y})`];
  },/frame name\/lane/],
  ['Event payloads swapped across owners',E,(d)=>{
    const cart=label(d,'Cart'),data=one(d.texts.filter(t=>t.group===cart.group&&t!==cart),'Cart owns its referenced payload'),sku=label(d,'"sku":"A"');
    return [data.index,'text',sku.text,sku.index,'text',data.text];
  },/misowned label/],
  ['standalone Event entity drawing with an otherwise expected name',E,(d)=>[label(d,'Cart').index,'duplicate'],/duplicate\/misowned label|unexpected\/unowned text/],
  ['GWT printed in an Event frame',E,(d)=>[label(d,'Cart').index,'duplicate','Given ui Cart'],/unexpected\/unowned text/],
  ['missing Event relation',E,(d)=>[byTag(d,'path')[0].index,'remove'],/relation stem/],
  ['missing Event arrowhead',E,(d)=>[byTag(d,'polygon')[0].index,'remove'],/relation arrowhead/],
  ['shifted Event stem with the original head',A,(d)=>[byTag(d,'path')[0].index,'transform','translate(6 0)'],/detached stem/],
  ['reversed Event stem',E,(d)=>{
    const s=byTag(d,'path')[0],[[x1,y1],[x2,y2]]=s.endpoints;
    return [s.index,'d',`M${x2},${y2}L${x1},${y1}`];
  },/reversed\/detached stem/],
  ['reversed Event arrowhead at the right frame',A,(d)=>{
    const s=byTag(d,'polygon')[0],tip=s.points[1];
    return [s.index,'points',s.points.map(p=>p.map((v,i)=>2*tip[i]-v).join(',')).join(' ')];
  },/reversed\/detached arrowhead/],
  ['forbidden same-lane Event reset ancestry',A,(d)=>{
    const boot=rectFor(d,label(d,'Boot')).box,retry=rectFor(d,label(d,'Retry')).box;
    return [byTag(d,'path')[0].index,'append-path',`M${boot.x+boot.w},${boot.y+boot.h/2}L${retry.x},${retry.y+retry.h/2}`];
  },/forbidden relation 01 -> 02/]
];

const sourceMutations=[
  ['Radar maximum not honored',R,'max 4','max 6',/curve axis\/value/],
  ['Radar minimum not honored',P,'min 1','min 0',/curve axis\/value/],
  ['Radar tick count ignored',R,'ticks 4','ticks 6',/tick count/],
  ['Radar graticule changed',P,'graticule polygon','graticule circle',/graticule shape/],
  ['Radar series values shifted to other axes',R,'{1, 2, 3}','{3, 1, 2}',/curve axis\/value/],
  ['Radar detailed values given the wrong axis',P,'{A: 2, B 3, C: 4}','{A: 3, B 2, C: 4}',/curve axis\/value/],
  ['disabled Radar legend redrawn',P,'showLegend false','showLegend true',/legend swatches/],
  ['unexpected Event owner for explicit relation',E,'Inventory.ItemAdded ->> 03','Inventory.ItemAdded ->> 02',/forbidden relation 02 -> 05/],
  ['changed Event shared data block',E,'{"items": 1}','{"items": 9}',/misowned label/],
  ['Event inline data wins over a reference',E,'Cart [[CartData]]','Cart',/misowned label/]
];

function displayTargets(c,d,marks){
  if(c.family==='radar'){
    assert.equal(marks.length,d.shapes.length);
    return marks.map((mark,i)=>({mark,index:d.shapes[i].index}));
  }
  return marks.map(mark=>{
    let candidates;
    if(mark.kind.startsWith('event relation'))candidates=byTag(d,'path').filter(s=>s.endpoints.slice(1).some((b,j)=>{
      const a=s.endpoints[j];return lineDelta(mark.point,[a,b])<.04&&mark.point.every((v,i)=>v>=Math.min(a[i],b[i])&&v<=Math.max(a[i],b[i]));
    }));
    else if(mark.kind.startsWith('event arrowhead'))candidates=byTag(d,'polygon').filter(s=>{
      const [x,y]=mark.point,signs=s.points.map(([a,b],i)=>{const [c,d]=s.points[(i+1)%3];return (c-a)*(y-b)-(d-b)*(x-a);});
      return signs.every(v=>v>0)||signs.every(v=>v<0);
    });
    else candidates=byTag(d,'rect').filter(({box:b})=>Math.abs(mark.point[0]-b.x)<.04&&mark.point[1]>b.y&&mark.point[1]<b.y+b.h);
    return {mark,index:one(candidates,'unique paint target '+mark.kind).index};
  });
}

async function markPixels({svg,width,height,viewBox,paper,targets}){
  const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,nodes=[...root.querySelectorAll('*')];
  const raster=async()=>{
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),img=new Image();
    img.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(root));await img.decode();
    ctx.fillStyle=paper;ctx.fillRect(0,0,width,height);ctx.drawImage(img,0,0);
    return ctx;
  };
  const [vx,vy,vw,vh]=viewBox,scale=Math.min(width/vw,height/vh),original=await raster(),rows=[];
  const sample=(ctx,[x,y],r)=>{
    const px=Math.floor((width-vw*scale)/2+(x-vx)*scale),py=Math.floor((height-vh*scale)/2+(y-vy)*scale);
    const a=ctx.getImageData(px-r,py-r,2*r+1,2*r+1).data;
    return Array.from({length:a.length/4},(_,i)=>[a[i*4],a[i*4+1],a[i*4+2]]);
  };
  for(const {mark,index} of targets){
    const node=nodes[index],attribute=mark.strokePoints?'stroke-opacity':'opacity',before=node.getAttribute(attribute);
    node.setAttribute(attribute,'0');const omitted=await raster();
    if(before===null)node.removeAttribute(attribute);else node.setAttribute(attribute,before);
    const samples=(mark.strokePoints??[mark.point]).map(p=>{
      const radius=mark.strokePoints?1:mark.exactColor?2:0;
      return [sample(original,p,radius),sample(omitted,p,radius)];
    });
    rows.push(samples);
  }
  return rows;
}

async function assertMarkPixels(page,c,row,palette,marks){
  const {geometry,svg,width,height}=row,paper=diagramPaper[palette],targets=displayTargets(c,geometry,marks);
  const sampled=await page.evaluate(markPixels,{svg,width,height,viewBox:geometry.viewBox,paper,targets});
  const unpainted=[];
  for(const [i,m] of marks.entries()){
    if(m.strokePoints){
      const fg=rgb(m.color),bg=rgb(m.background),outside=m.outerBackground&&rgb(m.outerBackground);
      const hits=sampled[i].filter(([actual,omitted])=>actual.some((p,j)=>maxDelta(p,omitted[j])>0&&
        (outside?isBorderBlend(p,fg,bg,outside):isColorBlend(p,fg,bg))));
      if(hits.length<2)unpainted.push({kind:m.kind,hits:hits.length,fg,bg,outside});
    }else{
      const [[actual,omitted]]=sampled[i];
      if(m.exactColor){
        const matches=actual.filter(p=>maxDelta(p,rgb(m.exactColor))<12).length;
        if(matches<=4||!actual.some((p,j)=>maxDelta(p,omitted[j])>8))unpainted.push({kind:m.kind,matches});
      }else if(maxDelta(actual[0],omitted[0])<=8){
        unpainted.push({kind:m.kind,painted:actual[0],omitted:omitted[0],delta:maxDelta(actual[0],omitted[0])});
      }
    }
  }
  assert.deepEqual(unpainted,[],c.id+' '+palette+' needs its own visible paint at every witness');
}

async function overlapPixels({svg,width,height,viewBox,paper,edge,labels}){
  const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,all=[...root.querySelectorAll('*')];
  const raster=async()=>{
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),img=new Image();
    img.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(root));await img.decode();
    ctx.fillStyle=paper;ctx.fillRect(0,0,width,height);ctx.drawImage(img,0,0);return ctx;
  };
  all[edge].setAttribute('stroke-opacity','0');const glyphs=await raster();
  labels.forEach(t=>all[t.index].setAttribute('opacity','0'));const backing=await raster();
  all[edge].removeAttribute('stroke-opacity');const line=await raster();
  const [vx,vy,vw,vh]=viewBox,scale=Math.min(width/vw,height/vh),dx=(width-vw*scale)/2-vx*scale,dy=(height-vh*scale)/2-vy*scale;
  return labels.map(({text,box:b})=>{
    const read=ctx=>ctx.getImageData(Math.floor(dx+b.x*scale)-1,Math.floor(dy+b.y*scale)-1,Math.ceil(b.w*scale)+3,Math.ceil(b.h*scale)+3).data;
    const a=read(glyphs),bg=read(backing),s=read(line),diff=(p,i)=>[0,1,2].some(j=>Math.abs(p[i+j]-bg[i+j])>8);
    let count=0;
    for(let i=0;i<a.length;i+=4)if(diff(a,i)&&diff(s,i))count++;
    return {text,overprintedPixels:count};
  });
}

test('Radar and Event Modeling native paint and semantic checks', {timeout:180000},async t=>{
  assert.deepEqual([...cases.keys()].sort(),[I,'radar-beta','radar-beta:','radar-beta :',H,R,P,E,A].sort());
  const buildOne=(contents,options)=>build({stdin:{contents,resolveDir:root},write:false,bundle:true,platform:'browser',target:'es2022',...options});
  const [worker,sanitizer]=await Promise.all([
    buildOne("import {renderMermaid} from './src/mermaid'; self.onmessage=async ({data})=>self.postMessage(await renderMermaid([data]));",{format:'iife',plugins:mermaidPatches}),
    buildOne("export {sanitizeDiagram} from './src/svg';",{format:'iife',globalName:'MarkkindSVG'})
  ]);
  const profile=await mkdtemp(join(tmpdir(),'chrome-radar-event-'));let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN??'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    t.diagnostic(await browser.version());
    const page=await browser.newPage();await page.setOfflineMode(true);
    await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    const inspect=async raw=>{
      const {src,width,height}=await page.evaluate(raw=>MarkkindSVG.sanitizeDiagram(raw),raw);
      const svg=decodeURIComponent(src.slice(src.indexOf(',')+1)),geometry=await page.evaluate(inspectDiagramSVG,svg);
      return {svg,width,height,geometry};
    };
    const draw=async c=>{
      const [result]=await page.evaluate((code,source)=>new Promise((resolve,reject)=>{
        const href=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=new Worker(href);
        const dispose=()=>{clearTimeout(timer);w.terminate();URL.revokeObjectURL(href);};
        const timer=setTimeout(()=>{dispose();reject(Error('Worker deadline'));},10000);
        w.onmessage=e=>{dispose();resolve(e.data);};w.onerror=e=>{dispose();reject(Error(e.message));};w.postMessage(source);
      }),worker.outputFiles[0].text,c.source);
      assert.equal(result.kind,'svg',c.id+': '+result.message);
      return new Map(await Promise.all(palettes.map(async p=>[p,await inspect(result[p])])));
    };
    const kept=new Map();
    for(const c of cases.values())await t.test('fresh geometry '+c.id,async ()=>{
      const rows=await draw(c);kept.set(c.id,rows);
      for(const p of palettes){
        const marks=verdict(c)(c,rows.get(p).geometry);
        assert.ok(marks.length&&marks.every(m=>m.point.length===2&&m.point.every(Number.isFinite)));
        rows.get(p).marks=marks;
      }
    });
    for(const c of cases.values())for(const p of palettes)await t.test('paint witnesses '+c.id+' '+p,async()=>{
      const row=kept.get(c.id).get(p);
      await assertMarkPixels(page,c,row,p,row.marks);
    });
    for(const p of palettes)await t.test('Event relation avoids unrelated frame glyphs '+p,async()=>{
      const row=kept.get(E).get(p),d=row.geometry,mark=one(row.marks.filter(m=>m.kind==='event relation 03 -> 05'),'03 -> 05');
      const index=displayTargets(cases.get(E),d,[mark])[0].index;
      const item=d.texts.filter(t=>t.text==='ItemAdded').sort((a,b)=>a.x-b.x)[0];
      const labels=d.texts.filter(t=>t.group===item.group);
      const overlap=await page.evaluate(overlapPixels,{...row,viewBox:d.viewBox,paper:diagramPaper[p],edge:index,labels});
      assert.deepEqual(overlap,labels.map(t=>({text:t.text,overprintedPixels:0})),'Event arrow 03 -> 05 paints over frame 04 glyphs');
    });
    for(const [name,id,change,error] of domMutations)await t.test('rejects '+name,async()=>{
      const c=cases.get(id);
      for(const p of palettes){
        const {svg,geometry}=kept.get(id).get(p),edits=change(geometry);
        const altered=await page.evaluate((svg,edits)=>{
          const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,nodes=[...root.querySelectorAll('*')];
          while(edits.length){
            const [i,action]=edits.splice(0,2),n=nodes[i];if(!n)throw Error('Missing mutation target '+i);
            if(action==='remove'){n.remove();continue;}
            const value=edits.shift();
            if(action==='text')n.querySelector('tspan').textContent=value;
            else if(action==='duplicate'){const copy=n.cloneNode(true);if(value)copy.querySelector('tspan').textContent=value;n.after(copy);}
            else if(action==='append-path'){const copy=n.cloneNode();copy.setAttribute('d',value);n.after(copy);}
            else n.setAttribute(action,value);
          }
          return new XMLSerializer().serializeToString(root);
        },svg,edits);
        const bad=await inspect(altered);
        assert.throws(()=>verdict(c)(c,bad.geometry),error,p);
      }
    });
    for(const [name,id,original,value,error] of sourceMutations)await t.test('rejects '+name,async()=>{
      const c=cases.get(id),source=replace(c.source,original,value);
      for(const [p,row] of await draw({...c,source}))assert.throws(()=>verdict(c)(c,row.geometry),error,p);
    });
    await t.test('reordered Radar detailed entries still bind by ID',async()=>{
      const c=cases.get(P),source=replace(c.source,'{A: 2, B 3, C: 4}','{C: 4, A: 2, B 3}');
      for(const [,row] of await draw({...c,source}))radarVerdict(c,row.geometry);
    });
    await t.test('Radar legend ownership distinguishes two differently shaped series',async()=>{
      const c=cases.get(R),second={id:'ship',label:'Ship',entries:[3,1,2]};
      const source=replace(c.source,'showLegend true','curve ship["Ship"]{3,1,2}\nshowLegend true'),fixture={...c,source,curves:[...c.curves,second]};
      for(const [p,row] of await draw(fixture)){
        radarVerdict(fixture,row.geometry);
        const wrong=structuredClone(row.geometry),[a,b]=byTag(wrong,'rect');
        for(const key of ['fill','stroke'])[a[key],b[key]]=[b[key],a[key]];
        assert.throws(()=>radarVerdict(fixture,wrong),/wrong legend owner\/swatch/,p);
        assert.throws(()=>radarVerdict({...fixture,curves:[{...c.curves[0],entries:second.entries},{...second,entries:c.curves[0].entries}]},row.geometry),/curve axis\/value/,p);
      }
    });
    for(const [id,keyword] of [['01','rf'],['02','resetframe']])await t.test(keyword+' suppresses an otherwise drawable inferred relation',async()=>{
      const base=cases.get(A),reset={...base,source:replace(base.source,'tf 00 ui Start','tf 00 readmodel Start'),eventFrames:base.eventFrames.map(f=>f.id==='00'?{...f,keyword:'readmodel'}:f),absentRelations:[...base.absentRelations,['00','02']]};
      for(const [,row] of await draw(reset))eventModelVerdict(reset,row.geometry);
      const normal={...reset,source:replace(reset.source,`${keyword} ${id}`,`tf ${id}`),
        eventFrames:reset.eventFrames.map(f=>f.id===id?{...f,reset:false,inferredFromPrevious:true}:f),absentRelations:reset.absentRelations.filter(([,to])=>to!==id)};
      for(const [p,row] of await draw(normal)){
        assert.throws(()=>eventModelVerdict(reset,row.geometry),/forbidden relation 00 -> (01|02)/,p);
        assert.ok(eventModelVerdict(normal,row.geometry).some(m=>m.kind==='event relation 00 -> '+id));
      }
    });
    await t.test('a reset header still draws an explicit relation',async()=>{
      const c=cases.get(A),fixture={...c,source:replace(c.source,'timeframe 03 command','resetframe 03 command'),
        eventFrames:c.eventFrames.map(f=>f.id==='03'?{...f,reset:true,inferredFromPrevious:false}:f)};
      for(const [,row] of await draw(fixture))assert.ok(eventModelVerdict(fixture,row.geometry).some(m=>m.kind==='event relation 02 -> 03'));
    });
    assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0,'No inline SVG remains in the test page');
  }finally{
    try{await browser?.close();}finally{await rm(profile,{recursive:true,force:true});}
  }
});
