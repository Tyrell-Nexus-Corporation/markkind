// Fresh sanitized worker output and Gantt counterexamples; installed suites own release paint acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ganttVerdict, ganttTickLabels } from './mermaid-gantt-semantics.mjs';

import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {mermaidPatches} from '../scripts/mermaid-compat-patch.mjs';
import {inventory,representatives,safeSyntax} from './mermaid-qualification-cases.mjs';
import {upstreamCases,upstreamVariants} from './mermaid-upstream-cases.mjs';
import {inspectDiagramSVG,isColorBlend,isBorderBlend} from './mermaid-semantics.mjs';
import {parseGantt} from '@mermaid-js/diagram-gantt';
const repository=fileURLToPath(new URL('../',import.meta.url));
function one(items,fn) {const matches=items.filter(fn);assert.equal(matches.length,1,'Need one Gantt mutation target');return matches[0];}
const text=(d,name)=>one(d.texts,t=>t.text===name);
const bar=(d,name)=>{const t=text(d,name);return one(d.shapes,s=>s.group===t.group&&Math.abs(s.box.y+s.box.h/2-(t.y-3.5))<.1);};
const marker=d=>one(d.shapes,s=>s.tag==='rect'&&s.box.h>150&&s.box.w<4);
const shades=d=>d.shapes.filter(s=>s.tag==='rect'&&s.stroke==='none'&&s.fill==='#eeeeee');
const remove=(arr,item)=>{assert.ok(arr.includes(item));arr.splice(arr.indexOf(item),1);};
const move=(object,dx,dy)=>{
  if(object.box){object.box.x+=dx;object.box.y+=dy;}
  if(object.paintBounds&&object.paintBounds!==object.box){object.paintBounds.x+=dx;object.paintBounds.y+=dy;}
  if(object.points)object.points=object.points.map(([x,y])=>[x+dx,y+dy]);
  if(object.x!==undefined){object.x+=dx;object.y+=dy;}
};
const drop=(source,token,replacement='')=>{assert.ok(source.includes(token),'Missing source mutation token '+token);return source.replace(token,replacement);};
const palettes=['light','dark'];
const keys={settings:'gantt-tasks-settings',inclusive:'gantt-inclusive-end-accessibility',saturday:'gantt-weekend-saturday-includes',
  friday:'gantt-weekend-friday-includes',excludes:'gantt-excludes-weekday-date',empty:'gantt-6270-excludes',visible:'gantt-6270-visible-schedule'};

// Ablate the matching ink class, preserving native layering and the CSS image backing.
// A nearby mark of a different kind cannot impersonate the witness at these pixels.
async function paint(page,{svg,data},marks,palette,label){
  const samples=await page.evaluate(async({svg,viewBox,marks,texts,paper})=>{
    const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=doc.documentElement;
    const [vx,vy,w,h]=viewBox;
    const raster=async remove=>{
      const copy=root.cloneNode(true);
      if(remove==='grid')for(const n of copy.querySelectorAll('line'))n.remove();
      if(remove==='task')for(const n of copy.querySelectorAll('rect[stroke]:not([stroke="none"])'))n.remove();
      if(remove==='exclusion')for(const n of copy.querySelectorAll('rect[fill="#eeeeee"][stroke="none"],rect[fill="#eeeeee"]:not([stroke])'))n.remove();
      if(remove==='text')for(const n of copy.querySelectorAll('text'))n.remove();
      const image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(copy));await image.decode();
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');ctx.fillStyle=paper;ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
      return ctx.getImageData(0,0,w,h).data;
    };
    const original=await raster();
    const masks=new Map(await Promise.all(['grid','task','exclusion','text'].map(async kind=>[kind,await raster(kind)])));
    const pixels=(box,kind)=>{
      const pairs=[],back=masks.get(kind);
      for(let y=Math.max(0,Math.floor(box.y-vy));y<Math.min(h,Math.ceil(box.y-vy+box.h));y++)for(let x=Math.max(0,Math.floor(box.x-vx));x<Math.min(w,Math.ceil(box.x-vx+box.w));x++){
        const at=(y*w+x)*4,here=[...original.slice(at,at+3)],b=[...back.slice(at,at+3)];
        if(here.some((v,i)=>Math.abs(v-b[i])>=3))pairs.push(here);
      }
      return pairs;
    };
    return {marks:marks.map(m=>m.strokePoints?m.strokePoints.map(([x,y])=>pixels({x:x-1,y:y-1,w:3,h:3},m.kind.includes(' tick ')?'grid':'task')):
      [pixels({x:m.point[0]-2,y:m.point[1]-2,w:4,h:4},'exclusion')]),
      labels:texts.map(t=>pixels(t.box,'text').length)};
  },{svg,viewBox:data.viewBox,marks,texts:data.texts,paper:palette==='light'?'#fcfbf8':'#202123'});
  const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  for(const [i,m] of marks.entries()){
    assert.ok(m.point.length===2&&m.point.every(Number.isFinite),'Invalid Gantt display point');
    if(m.strokePoints){
      const fg=rgb(m.color),bg=rgb(m.background),outer=m.outerBackground&&rgb(m.outerBackground);
      const hits=samples.marks[i].filter(pixels=>pixels.some(p=>outer?isBorderBlend(p,fg,bg,outer):isColorBlend(p,fg,bg)));
      assert.ok(hits.length>=2,`${label} ${palette}: no uncovered stroke at ${m.kind} ${JSON.stringify(m.strokePoints)}`);
    }else{
      const fg=rgb(m.exactColor);
      assert.ok(samples.marks[i][0].filter(p=>p.every((v,j)=>Math.abs(v-fg[j])<=3)).length>4,`${label} ${palette}: no uncovered fill at ${m.kind}`);
    }
  }
  for(const [i,count] of samples.labels.entries())assert.ok(count>=3,`${label} ${palette}: no glyph paint at ${data.texts[i].text}`);
}
function excludesVerdict(c,source){
  const parsed=parseGantt(source);
  assert.deepEqual(parsed.diagnostics,[]);
  assert.equal(parsed.model.dateFormat,c.dateFormat);
  assert.deepEqual(parsed.model.excludes,c.excludes,'Gantt exclusions lost or reordered');
  assert.equal(parsed.model.tasks.length,c.tasks.length);
}
function altVerdict(c,scene){
  assert.equal(scene.description,[c.accessibility.title,c.accessibility.description].filter(Boolean).join('. '),'Wrong Gantt accessibility metadata');
}

test('Gantt authored calendar, row ownership and visible SVG witnesses',{timeout:180000},async t=>{
  const from=(list,id)=>({...one(list,c=>c.id===id)});
  const safe=safeSyntax.filter(c=>c.family==='gantt'&&c.expected==='rendered'&&!c.markerStyle);
  assert.equal(safe.length,12);
  const cases=new Map(safe.map(c=>[c.id,from(safe,c.id)]));
  for(const c of cases.values())assert.ok(Array.isArray(c.tasks)&&Object.hasOwn(c,'todayMarker')&&c.dateFormat,'Gantt corpus row missing fixture metadata '+c.id);
  cases.set('inventory',from(inventory,'gantt'));
  cases.set('representative',from(representatives,'gantt'));
  cases.set(keys.empty,from(upstreamCases,keys.empty));
  cases.set(keys.visible,from(upstreamVariants,keys.visible));
  assert.equal(cases.size,16);
  const forward=structuredClone(cases.get(keys.settings));
  const w=forward.tasks.find(t=>t.id==='window');
  w.start='2026-01-02';w.until=['launch','build'];
  forward.source=drop(forward.source,'Window :window, 2026-01-06, until launch','Window :window, 2026-01-02, until launch build');
  cases.set('forward until',forward);

  const buildOne=(contents,options)=>build({stdin:{contents,resolveDir:repository},write:false,bundle:true,platform:'browser',...options});
  const [worker,sanitizer]=await Promise.all([
    buildOne("import {renderMermaid} from './src/mermaid';self.onmessage=async({data:{source,now}})=>{const BaseDate=Date;globalThis.Date=class extends BaseDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};self.postMessage(await renderMermaid([source]));};",{format:'iife',plugins:mermaidPatches}),
    buildOne("export {sanitizeDiagram} from './src/svg';",{format:'iife',globalName:'MarkkindSVG'})
  ]);
  const profile=await mkdtemp(join(tmpdir(),'markkind-gantt-'));
  let browser;
  try{
    // A short relative temp path keeps Chromium's Unix singleton socket within its path limit.
    browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN??'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile,
      env:{...process.env,TMPDIR:relative(process.cwd(),profile),XDG_CACHE_HOME:profile,XDG_CONFIG_HOME:profile,XDG_DATA_HOME:profile}});
    const page=await browser.newPage();
    await page.setOfflineMode(true);
    await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    const render=async source=>{
      const [result]=await page.evaluate((code,source,now)=>new Promise((resolve,reject)=>{
        const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=new Worker(url);
        const dispose=()=>{clearTimeout(timer);w.terminate();URL.revokeObjectURL(url);};
        const timer=setTimeout(()=>{dispose();reject(Error('Native Gantt worker deadline'));},10000);
        w.onmessage=e=>{dispose();resolve(e.data);};w.onerror=e=>{dispose();reject(Error(e.message));};w.postMessage({source,now});
      }),worker.outputFiles[0].text,source,Date.now());
      assert.equal(result.kind,'svg',result.message);return result;
    };
    const inspect=async raw=>{
      const {svg,description}=await page.evaluate(raw=>{
        const {src,description}=MarkkindSVG.sanitizeDiagram(raw);return {svg:decodeURIComponent(src.slice(src.indexOf(',')+1)),description};
      },raw);
      return {svg,description,data:await page.evaluate(inspectDiagramSVG,svg)};
    };
    const checked=new Map();
    const setClock=(scope,st)=>st.mock.timers.enable({apis:['Date'],now:scope===keys.visible||scope===keys.empty?new Date(2025,1,7,12):new Date(2026,0,1,12)});
    for(const [scope,c] of cases)await t.test('fresh '+scope,async st=>{
      setClock(scope,st);
      const result=await render(c.originalSource??c.source),pair=new Map();checked.set(scope,pair);
      for(const palette of palettes){
        const scene=await inspect(result[palette]);pair.set(palette,scene);
        const marks=ganttVerdict(c,scene.data);
        assert.equal(marks.length===0, c.tasks.length===0);
        if(c.accessibility)altVerdict(c,scene);
        assert.ok(ganttTickLabels(c).every(s=>scene.data.texts.some(t=>t.text===s)));
        if(marks.length)await paint(page,scene,marks,palette,scope);
      }
    });
    await t.test('exact upstream settings-only excludes and its scheduled variant preserve all five tokens',()=>{
      for(const id of [keys.empty,keys.visible]){
        const c=cases.get(id),source=c.originalSource??c.source;
        excludesVerdict(c,source);
        assert.throws(()=>excludesVerdict(c,drop(source,'excludes 01-05-2025','')),/Gantt exclusions lost/);
        assert.throws(()=>excludesVerdict(c,drop(source,'11-02-2025 ','12-02-2025 ')),/Gantt exclusions lost/);
      }
    });

    const mutations=[
      ['task missing',keys.settings,/task shape count/,d=>remove(d.shapes,bar(d,'Design'))],
      ['task on wrong row',keys.settings,/displaced task geometry/,d=>move(bar(d,'Design'),0,24)],
      ['task label owned by another group',keys.settings,/misplaced task label/,d=>{text(d,'Design').group=text(d,'Explicit').group;}],
      ['task label detached horizontally',keys.settings,/label detached from its dates/,d=>move(text(d,'Design'),70,0)],
      ['paint hidden on an existing task',keys.settings,/hidden task paint/,d=>{bar(d,'Design').strokeOpacity=0;}],
      ['axis mark missing while its text stays',keys.settings,/extra grid line/,d=>remove(d.shapes,d.shapes.find(s=>s.tag==='line'))],
      ['top axis detached from its tick',keys.settings,/misowned grid line/,d=>{d.shapes.find(s=>s.tag==='line'&&s.points[0][1]===50).group=-1;}],
      ['top axis shifted',keys.settings,/grid line/,d=>{const s=d.shapes.find(s=>s.tag==='line'&&s.points[0][1]===50);move(s,5,0);} ],
      ['section header missing',keys.settings,/missing\/duplicate label Planned/,d=>remove(d.texts,text(d,'Planned'))],
      ['section header next to another section',keys.settings,/outside its rows/,d=>move(text(d,'Planned'),84,84)],
      ['section loses its band styling',keys.settings,/wrong section band/,d=>{d.shapes.find(s=>s.tag==='rect'&&s.box.x===0&&s.box.y===168).fill=d.shapes.find(s=>s.tag==='rect'&&s.box.x===0&&s.box.y===48).fill;}],
      ['title below the axis',keys.settings,/title not above/,d=>move(text(d,'Release plan'),0,227)],
      ['tick no longer centered on its line',keys.settings,/tick date\/format\/position/,d=>{d.texts.find(t=>t.text==='01-07'&&t.y===231).box.x+=10;}],
      ['milestone square instead of diamond',keys.settings,/unrotated milestone/,d=>{const s=bar(d,'Release'),b=s.box;s.points=[[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]];}],
      ['milestone at a different hour',keys.settings,/displaced or unrotated milestone/,d=>move(bar(d,'Release'),7,0)],
      ['vertical marker missing',keys.settings,/task shape count/,d=>remove(d.shapes,marker(d))],
      ['vertical marker on wrong date',keys.settings,/shifted vertical marker/,d=>move(marker(d),14,0)],
      ['vertical marker without ink',keys.settings,/vertical marker ink/,d=>{marker(d).strokeOpacity=0;}],
      ['excluded span missing',keys.excludes,/exclusion band/,d=>remove(d.shapes,shades(d)[0])],
      ['excluded span moved onto included day',keys.saturday,/wrong dates/,d=>move(shades(d)[0],210,0)],
      ['excluded span made wider',keys.visible,/extent\/ink/,d=>{shades(d)[0].box.w+=105;}],
      ['exclusion painted in settings-only source',keys.empty,/settings-only source/,d=>d.shapes.push({tag:'rect'})]
    ];
    for(const [name,id,message,change] of mutations)await t.test('rejects '+name,()=>{
      for(const palette of palettes){
        const data=structuredClone(checked.get(id).get(palette).data);
        change(data);assert.throws(()=>ganttVerdict(cases.get(id),data),message);
      }
    });

    const replacements=[
      [keys.settings,'Design :done','Design :active',/status paint/],
      [keys.settings,'Build :active','Build :done',/status paint/],
      [keys.settings,'Review :crit, ','Review :',/status paint/],
      [keys.settings,'after design, 24h','after design, 12h',/task label detached|task dates/],
      [keys.settings,'after build, 60m','after build, 120m',/task label detached|task dates/],
      [keys.settings,'after design build, 1d','after design, 1d',/task label detached|task dates/],
      [keys.settings,'2026-01-05, 2026-01-07','2026-01-05, 2026-01-08',/Gantt /],
      [keys.settings,'until launch','until design',/task label detached/],
      ['forward until','until launch build','until launch',/task label detached|task dates/],
      [keys.settings,'topAxis\n','',/grid line/],
      [keys.settings,'tickInterval 1day','tickInterval 2day',/grid line/],
      [keys.settings,'axisFormat %m-%d','axisFormat %d-%m',/tick date\/format/],
      [keys.inclusive,'inclusiveEndDates\n','',/grid line|tick date\/format/],
      [keys.saturday,'includes sunday\n','',/Gantt /],
      [keys.friday,'weekend friday','weekend saturday',/Gantt /],
      [keys.excludes,'excludes friday 2026-01-05','excludes friday 2026-01-04',/wrong dates/],
      [keys.visible,'07-02-2025','06-02-2025',/Gantt /],
      [keys.visible,'dateFormat DD-MM-YYYY','dateFormat MM-DD-YYYY',/Gantt /],
      [keys.visible,'10-02-2025 11-02-2025 12-02-2025','10-02-2025 12-02-2025',/Gantt /],
      ...['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map((day,i,days)=>[
        'gantt-weekday-'+day,'weekday '+day,'weekday '+days[(i+1)%days.length],/grid line|tick date\/format/
      ])
    ];
    for(const [id,token,replacement,message] of replacements)await t.test('rejects freshly rendered '+id+' changing '+token.trim(),async st=>{
      setClock(id,st);
      const c=cases.get(id),result=await render(drop(c.source,token,replacement));
      for(const palette of palettes){
        const {data}=await inspect(result[palette]);
        assert.throws(()=>ganttVerdict(c,data),message);
      }
    });
    await t.test('todayMarker off actually suppresses an in-domain marker',async st=>{
      setClock('inventory',st);
      const c=cases.get('inventory'),result=await render(drop(c.source,'todayMarker off\n'));
      for(const palette of palettes){
        const {data}=await inspect(result[palette]);
        const extra=one(data.shapes,s=>s.tag==='line'&&s.strokeWidth===2&&!data.texts.some(t=>t.group===s.group));
        assert.equal(extra.points[0][0],600,'Clock should be at the middle of the one-day chart');
        assert.throws(()=>ganttVerdict(c,data),/unexpected today marker/);
      }
    });
    await t.test('rejects missing accessibility title and modified multiline description',async st=>{
      setClock(keys.settings,st);
      for(const [id,token,substitute] of [[keys.settings,'accTitle: Gantt accessibility\n',''],[keys.inclusive,'Inclusive description','A wrong description']]){
        const c=cases.get(id),result=await render(drop(c.source,token,substitute));
        for(const palette of palettes){
          const scene=await inspect(result[palette]);
          assert.throws(()=>altVerdict(c,scene),/Wrong Gantt accessibility metadata/);
        }
      }
    });
    await t.test('paint witnesses reject hidden grid ink even with pristine geometry',async()=>{
      const c=cases.get('inventory');
      for(const palette of palettes){
        const scene=checked.get('inventory').get(palette),marks=ganttVerdict(c,scene.data);
        const svg=await page.evaluate(svg=>{
          const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
          const line=root.querySelector('line');if(!line)throw Error('Missing grid ablation target');
          line.setAttribute('stroke','none');return new XMLSerializer().serializeToString(root);
        },scene.svg);
        await assert.rejects(paint(page,{...scene,svg},marks,palette,'inventory'),/no uncovered stroke at Gantt bottom tick/);
      }
    });
    assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0);
  }finally{try{await browser?.close();}finally{await rm(profile,{recursive:true,force:true});}}
});
