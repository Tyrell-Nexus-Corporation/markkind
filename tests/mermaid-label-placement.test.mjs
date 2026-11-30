// Regression controls for local label-placement corrections. Not installed-browser acceptance.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mermaidPatches, compatibilityFixes, patchCompatibility } from '../scripts/mermaid-compat-patch.mjs';
import { safeSyntax } from './mermaid-qualification-cases.mjs';
import { upstreamVariants } from './mermaid-upstream-cases.mjs';
import { inspectDiagramSVG, semanticVerdict, sequenceLabelBacking } from './mermaid-semantics.mjs';

let browser, profile, page, patched, original;
before(async()=>{
  const compile=async plugins=>{
    const entry="import {renderMermaid} from './src/mermaid'; self.onmessage=async ({data})=>self.postMessage(await renderMermaid(data));";
    const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',plugins});
    return sources=>page.evaluate((code,input)=>new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      const worker=new Worker(url);
      const dispose=()=>{clearTimeout(deadline);worker.terminate();URL.revokeObjectURL(url);};
      const deadline=setTimeout(()=>{dispose();reject(new Error('Mermaid worker timed out'));},10000);
      worker.onmessage=({data})=>{dispose();resolve(data);};
      worker.onerror=event=>{dispose();reject(new Error(event.message));};
      worker.postMessage(input);
    }),bundle.outputFiles[0].text,sources);
  };
  [patched,original]=await Promise.all([compile(mermaidPatches),compile([])]);
  const sanitizer=await build({entryPoints:['src/svg.ts'],bundle:true,write:false,format:'iife',globalName:'sanitizer',platform:'browser'});
  profile=await mkdtemp(join(tmpdir(),'markkind-label-placement-'));
  browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
  page=await browser.newPage();
  await page.setOfflineMode(true);
  await page.addScriptTag({content:sanitizer.outputFiles[0].text});
});
after(async()=>{await browser?.close();if(profile)await rm(profile,{recursive:true,force:true});});
async function geometry(render,source,palette='light'){
  const [result]=await render([source]);assert.equal(result.kind,'svg',result.message);
  const svg=await page.evaluate(s=>decodeURIComponent(sanitizer.sanitizeDiagram(s).src.split(',')[1]),result[palette]);
  return page.evaluate(inspectDiagramSVG,svg);
}
function noOverlap(g,labels){
  const seen=g.texts.filter(t=>labels.some(name=>t.labelText===name||t.text.includes(name)||name.includes(t.text)));
  for(const name of labels)assert.ok(seen.some(t=>t.labelText===name||t.text.includes(name)),'Missing '+name);
  for(let i=0;i<seen.length;i++)for(let j=i+1;j<seen.length;j++){
    const a=seen[i].box,b=seen[j].box,area=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    assert.ok(area<Math.min(a.w*a.h,b.w*b.h)*.1,'Material overlap '+seen[i].text+' / '+seen[j].text);
  }
}
for(const id of ['venn-sets-unions-text','venn-quoted-ids','agentflow-structure-shapes-links'])test(id+' fails unchanged and passes bounded correction in both palettes',async()=>{
  const c=safeSyntax.find(c=>c.id===id);
  const old=await geometry(original,c.source);
  assert.throws(()=>semanticVerdict(c,old),/Material label overlap|connector crosses flow title/);
  for(const palette of ['light','dark'])assert.ok(semanticVerdict(c,await geometry(patched,c.source,palette)).length>0);
});

const narrowVenn={family:'venn',source:'venn-beta\nset Upper["Upper"]:10\nset Lower["Lower"]:30\nunion Upper,Lower["Bottom-clipped lens"]:3\ntext Upper,Lower t1["First node"]\ntext Upper,Lower t2["Second node"]',labels:['Upper','Lower','Bottom-clipped lens','First node','Second node'],sets:[['Upper','Upper',10],['Lower','Lower',30]],unions:[['Upper,Lower',['Upper','Lower'],'Bottom-clipped lens',3]],textNodes:[['t1',['Upper','Lower'],'First node'],['t2',['Upper','Lower'],'Second node']]};
test('Venn compact retry preserves authored breaks instead of forcing a fit',async()=>{
  const source=safeSyntax.find(c=>c.id==='venn-sets-unions-text').source.replace('Shared label','Shared<br>label');
  assert.equal((await original([source]))[0].kind,'svg','The authored break is accepted upstream');
  assert.equal((await patched([source]))[0].kind,'error','Unplaceable explicit lines must retain source');
});
test('Venn dense placement still returns a bounded failure',async()=>{
  const source='venn-beta\nset A:10\n'+Array.from({length:180},(_,i)=>`text A n${i}["X"]`).join('\n');
  assert.equal((await original([source]))[0].kind,'svg','The dense source reaches upstream drawing');
  assert.equal((await patched([source]))[0].kind,'error','The placement correction must not accept collisions');
});
const fanIn={family:'agentflow',source:'agentflow-beta\nglobal\noutside[Outside]\nbare[Bare]\nthird[Third]\nend\nflow work[Agent work]\ntask[Task]\nend\noutside --> task\nbare --> task\nthird --> task',labels:['Outside','Bare','Third','Agent work','Task'],flows:[{id:'work',title:'Agent work',members:['task'],effectiveDirection:'TB'}],agentNodes:[['outside','Outside'],['bare','Bare'],['third','Third'],['task','Task']].map(([id,label])=>({id,label,shape:'rounded'})),agentEdges:['outside','bare','third'].map(from=>({from,to:'task',semantic:'sequence'}))};
for(const [name,c] of [['Venn narrow lens',narrowVenn],['Agentflow three-way fan-in',fanIn]])test(name+' retains label ownership without collisions',async()=>{
  for(const palette of ['light','dark'])semanticVerdict(c,await geometry(patched,c.source,palette));
});
test('Wardley coincident labels avoid each other and adjacent node labels',async()=>{
  const c=safeSyntax.find(c=>c.id==='wardley-full-map'),old=await geometry(original,c.source);
  assert.throws(()=>noOverlap(old,c.labels),/Material overlap/);
  for(const palette of ['light','dark']){const g=await geometry(patched,c.source,palette);noOverlap(g,c.labels);assert.ok(semanticVerdict(c,g).length>0);}
  const source="wardley-beta\ncomponent Kettle [0.8,0.3]\ncomponent Cup [0.6,0.5]\ncomponent Tea [0.7,0.4]\nKettle -> Cup ; primary\nKettle +'secondary'> Cup\nKettle +'tertiary'< Cup";
  for(const palette of ['light','dark'])noOverlap(await geometry(patched,source,palette),['Kettle','Cup','Tea','primary','secondary','tertiary']);
});
test('each multi-edit correction rejects a missing anchor after the full-file hash check',async()=>{
  for(const fix of compatibilityFixes.filter(f=>f.edits)){
    const source=await readFile('node_modules/'+fix.path,'utf8');
    assert.throws(()=>patchCompatibility(source,{...fix,edits:[fix.edits[0],{before:'not an upstream anchor',after:''}]}),/Unreviewed compatibility patch anchor/);
    assert.equal(await readFile('node_modules/'+fix.path,'utf8'),source);
  }
});

async function messageInk(result,palette,text,background,hidden=false){
  assert.equal(result.kind,'svg',result.message);
  const safe=await page.evaluate(s=>sanitizer.sanitizeDiagram(s),result[palette]);
  const g=await page.evaluate(inspectDiagramSVG,decodeURIComponent(safe.src.split(',')[1]));
  const label=g.texts.find(t=>t.text===text);assert.ok(label,'Missing message text');
  return page.evaluate(async({src,viewBox,box,background,hidden,text,palette})=>{
    const [vx,vy,width,height]=viewBox,canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');
    const doc=new DOMParser().parseFromString(decodeURIComponent(src.split(',')[1]),'image/svg+xml');
    const labels=[...doc.querySelectorAll('text')].filter(n=>n.textContent===text);
    if(labels.length!==1)throw Error('Message pixel control must remove exactly one label');
    labels[0].remove();
    const empty='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(doc.documentElement));
    const raster=async uri=>{
      ctx.clearRect(0,0,width,height);ctx.fillStyle='rgb('+background.join(',')+')';ctx.fillRect(0,0,width,height);
      const image=new Image();image.src=uri;await image.decode();ctx.drawImage(image,0,0,width,height);
      return ctx.getImageData(Math.floor(box.x-vx),Math.floor(box.y-vy),Math.ceil(box.w),Math.ceil(box.h)).data;
    };
    const backdrop=await raster(empty),pixels=await raster(hidden?empty:src);
    const light=rgb=>rgb.map(n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((v,n,i)=>v+n*[.2126,.7152,.0722][i],0);
    let ink=0,max=1;
    for(let i=0;i<pixels.length;i+=4){const bg=light([...backdrop.slice(i,i+3)]),value=light([...pixels.slice(i,i+3)]),ratio=(Math.max(value,bg)+.05)/(Math.min(value,bg)+.05);max=Math.max(max,ratio);if(ratio>=4.5)ink++;}
    const paper=palette==='dark'?0:255;
    return {ink,max,clearBacking:backdrop.every((value,i)=>i%4===3||value===paper)};
  },{src:safe.src,viewBox:g.viewBox,box:label.glyphBox,background,hidden,text,palette});
}
test('Sequence default message ink stays readable over an authored pale highlight',async()=>{
  const c=safeSyntax.find(c=>c.id==='sequence-rect-title-accessibility'),background=[235,225,245];
  const [upstream]=await original([c.source]),[corrected]=await patched([c.source]);
  const before=await messageInk(upstream,'dark','Highlighted message',background);
  assert.equal(before.ink,0,'Unmodified engine must reproduce the contrast defect');
  for(const palette of ['light','dark']){
    const g=await geometry(patched,c.source,palette);semanticVerdict(c,g);
    assert.ok(g.shapes.some(s=>s.tag==='rect'&&s.fill==='rgb(235, 225, 245)'),'Authored background changed');
    const after=await messageInk(corrected,palette,'Highlighted message',background);
    assert.ok(after.ink>=12,'Readable message pixels missing: '+JSON.stringify(after));
    assert.equal((await messageInk(corrected,palette,'Highlighted message',background,true)).ink,0,'A backing without its message must fail');
  }
});
for(const c of upstreamVariants.filter(c=>c.id.startsWith('sequence-contrast-'))){
  test('Sequence background contrast keeps geometry and readable messages: '+c.id,async()=>{
    const [result]=await patched([c.source]);
    for(const palette of ['light','dark']){
      const g=await geometry(patched,c.source,palette);semanticVerdict(c,g);
      if(c.id==='sequence-contrast-base-arrows'){
        const shifted=structuredClone(g),label=shifted.texts.find(t=>t.text===c.messages[0][2]);
        assert.ok(label&&label.box.w>8);label.box.w-=8;
        assert.throws(()=>semanticVerdict(c,shifted),/Sequence label backing bounds do not match its text/);
      }
      for(const [, ,text] of c.messages){
        const label=g.texts.find(t=>t.text===text),backing=sequenceLabelBacking(g,label);
        assert.equal(backing.fill,palette==='dark'?'#000000':'#ffffff','The backing follows the requested palette');
        assert.equal(label.color,palette==='dark'?'#ffffff':'#000000','The exposed text contrasts with its backing');
        const ink=await messageInk(result,palette,text,[128,128,128]);
        assert.ok(ink.ink>=12,`${palette} ${text}: ${JSON.stringify(ink)}`);
        assert.equal((await messageInk(result,palette,text,[128,128,128],true)).ink,0,'A blank backing must not count as message ink');
      }
    }
  });
}
test('Sequence message backing clears a crossing lifeline without deleting its geometry',async()=>{
  const c=upstreamVariants.find(c=>c.id==='sequence-contrast-crossing-lifeline');
  const [result]=await patched([c.source]);
  for(const palette of ['light','dark']){
    const text='crossing message over B',g=await geometry(patched,c.source,palette);
    const originalGeometry=await geometry(original,c.source,palette);
    const x=g.texts.find(t=>t.text==='B').x;
    const wires=data=>data.shapes.filter(s=>s.tag==='line'&&s.points.every(p=>p[0]===x)&&s.stroke!=='#ffffff');
    const [wire]=wires(g),[originalWire]=wires(originalGeometry);
    assert.equal(wires(g).length,1,'The middle lifeline still has one complete core');
    assert.deepEqual(wire.points,originalWire.points,'The lifeline endpoints are unchanged');
    const label=g.texts.find(t=>t.text===text),backing=sequenceLabelBacking(g,label);
    assert.ok(wire.points[0][1]<backing.box.y&&wire.points[1][1]>backing.box.y+backing.box.h,'The lifeline extends above and below the label');
    assert.ok((await messageInk(result,palette,text,[128,128,128])).clearBacking,'A crossing lifeline remains visible through the message backing');
    assert.ok(wire.index<backing.index,'The message backing paints after the lifeline');
    semanticVerdict(c,g);
  }
});

test('Sequence contrast correction leaves diagrams without author backgrounds unchanged',async()=>{
  const source='sequenceDiagram\nAlice->>Bob: Plain message';
  const [a]=await original([source]),[b]=await patched([source]);
  assert.equal(a.kind,'svg');assert.equal(b.kind,'svg');
  for(const palette of ['light','dark'])assert.equal(b[palette],a[palette]);
});

test('Sequence title is outside an authored colored participant box',async()=>{
  const c=upstreamVariants.find(c=>c.id==='sequence-contrast-box-title');
  for(const palette of ['light','dark']){
    const g=await geometry(patched,c.source,palette),title=g.texts.find(t=>t.text==='Harbor title');
    const backgrounds=g.shapes.filter(s=>s.layer===g.layers[0]&&s.tag==='rect');
    assert.equal(backgrounds.length,1,'The fixture has one authored background box');
    assert.ok(title.box.y+title.box.h<=backgrounds[0].box.y,'The unbacked title overlaps the authored box');
    assert.equal(sequenceLabelBacking(g,title),undefined,'The separated diagram title uses the ordinary theme');
  }
});

test('Sequence decoration output growth retains source and permits the next diagram',async()=>{
  const source=n=>'sequenceDiagram\nrect rgb(128,128,128)\n'+Array(n).fill('A-xB: Message').join('\n')+'\nend';
  assert.ok(source(60).length<8192);
  const [before]=await original([source(60)]);assert.equal(before.kind,'svg');
  const [small,large,recovered]=await patched([source(50),source(60),source(1)]);
  assert.equal(small.kind,'svg');assert.ok(small.light.length>50000&&small.light.length<=65536);
  assert.equal(large.kind,'error');assert.match(large.message,/Source retained/);
  assert.equal(recovered.kind,'svg');assert.equal(Object.hasOwn(recovered,'naturalSize'),false);
  const bundle=await build({stdin:{contents:"export {createMermaid} from 'mermaid/slim'; export {sequence} from '@mermaid-js/diagram-sequence';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',plugins:mermaidPatches});
  const {createMermaid,sequence}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const engine=createMermaid({diagrams:[sequence]});
  engine.initialize({theme:'default',securityLevel:'strict',discovery:false,output:{cssVariables:false},themeVariables:{fontFamily:'system-ui, sans-serif',dropShadow:'none'},limits:{maxSourceLength:8192,maxNodes:256,maxEdges:256,maxDepth:16,maxOutputLength:65536,maxLayoutWork:100000}});
  await assert.rejects(engine.render('diagram',source(60)),error=>error.code==='LIMIT'&&/rendered SVG.*over the limit of 65536/.test(error.message));
});

test('Sequence decoration opacity is inherited through real sanitized groups',async()=>{
  const c=safeSyntax.find(c=>c.id==='sequence-rect-title-accessibility'),[result]=await patched([c.source]);
  assert.equal(result.kind,'svg');
  const svg=await page.evaluate(s=>decodeURIComponent(sanitizer.sanitizeDiagram(s).src.split(',')[1]),result.dark);
  semanticVerdict(c,await page.evaluate(inspectDiagramSVG,svg));
  for(const layer of [0,1,2,3]){
    const changed=await page.evaluate(({svg,layer})=>{
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),groups=[...doc.documentElement.children].filter(n=>n.localName==='g').slice(-4);
      if(groups.length!==4)throw Error('Expected the four Sequence paint layers');
      groups[layer].setAttribute('opacity','.5');
      return decodeURIComponent(sanitizer.sanitizeDiagram(new XMLSerializer().serializeToString(doc.documentElement)).src.split(',')[1]);
    },{svg,layer});
    const data=await page.evaluate(inspectDiagramSVG,changed);
    assert.ok([...data.shapes,...data.texts].some(n=>n.opacity===.5));
    assert.throws(()=>semanticVerdict(c,data),/Translucent Sequence/);
  }
});

test('Sequence contrast backing cannot split an earlier activation bar',async()=>{
  const source='sequenceDiagram\nparticipant A\nparticipant B\nparticipant C\nrect rgb(200, 200, 200)\nA->>+B: start\nA->>C: crossing message over B\nB-->>-A: done\nend';
  for(const palette of ['light','dark']){
    const g=await geometry(patched,source,palette),label=g.texts.find(t=>t.text==='crossing message over B');
    assert.ok(label,'The crossing message is present');
    const bars=g.shapes.filter(s=>s.tag==='rect'&&s.box.w===10&&s.box.h>50);
    assert.equal(bars.length,1,'The fixture has one independently specified activation');
    const bar=bars[0],backing=sequenceLabelBacking(g,label);
    assert.ok(backing,'The contrast backing is present');
    const a=bar.box,b=backing?.box;
    const covered=backing&&bar.index<backing.index?Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)):0;
    assert.equal(covered,0,'An opaque label backing paints over an earlier activation');
  }
});

test('Sequence contrast outlines cannot overpaint earlier strokes in a cross head',async()=>{
  const source='sequenceDiagram\nrect rgb(200, 200, 200)\nA-xB: Cross message\nend';
  for(const palette of ['light','dark']){
    const g=await geometry(patched,source,palette),label=g.texts.find(t=>t.text==='Cross message');
    assert.ok(label,'The cross message is present');
    const own=g.shapes.filter(s=>JSON.stringify(s.owner)===JSON.stringify(label.owner));
    const cores=own.filter(s=>s.stroke==='#000000'),halos=own.filter(s=>s.stroke==='#ffffff');
    assert.equal(cores.length,3,'The cross message has its stem and both cross strokes');
    if(halos.length)assert.ok(Math.max(...halos.map(s=>s.index))<Math.min(...cores.map(s=>s.index)),'A later halo paints over an earlier message stroke');
  }
});
