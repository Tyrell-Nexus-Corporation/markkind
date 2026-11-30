import assert from 'node:assert/strict';
import test from 'node:test';
import { diagramClip, diagramNeedsScroll, diagramViewport, labelOCRBox, labelOCRFilters, labelOCRRasterBox, labelOCRIndex, labelBackdropColor, iconRasterAssets, rasterizeIconAssets } from './visual-mermaid-qualification.mjs';
import { paintedVerdict, inspectDiagramSVG, isColorBlend, isBorderBlend, semanticVerdict, sequenceLabelBackgrounds } from './mermaid-semantics.mjs';
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { mermaidPatches } from '../scripts/mermaid-compat-patch.mjs';
import { syntax } from './mermaid-qualification-cases.mjs';

test('translucent border checks require stroke ink rather than fill/paper blends',()=>{
  const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
  const fg=rgb('#ffffff'),inner=rgb('#474949'),outer=rgb('#202123'),opacity=parseInt('40',16)/255;
  const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+t*(b[i]-v)));
  for(const coverage of [.3,.5,1])assert.equal(isBorderBlend(mix(inner,fg,opacity*coverage),fg,inner,outer,opacity),true);
  assert.equal(isBorderBlend(mix(outer,fg,opacity),fg,inner,outer,opacity),true);
  for(const coverage of [0,.25,.5,.75,1])assert.equal(isBorderBlend(mix(outer,inner,coverage),fg,inner,outer,opacity),false);
  assert.equal(isBorderBlend(inner,fg,inner,outer,0),false);
  assert.equal(isBorderBlend(rgb('#ff0000'),fg,inner,outer,opacity),false);
});

test('OCR chooses upright prose without dropping rotated labels from pixel coverage',()=>{
  const texts=[{text:'Departures',size:16,matrix:[0,-1,1,0,0,0]},{text:'Register',size:16,matrix:[1,0,0,1,0,0]},{text:'Visible title',size:20,matrix:[1,0,0,1,0,0]}],before=structuredClone(texts),data={texts};
  assert.equal(labelOCRIndex(data,[0,1]),1);
  assert.equal(labelOCRIndex(data,[0,1,2]),2);
  assert.equal(labelOCRIndex(data,[0,1,2],'Register'),1);
  assert.equal(labelOCRIndex(data,[0]),undefined);
  assert.deepEqual(data.texts,before);
});

test('explicit OCR targets survive diagram numbering and generated labels',()=>{
  const texts=['Alpha','Beta','1: calls','main'].map(text=>({text,size:16,matrix:[1,0,0,1,0,0]})),data={texts};
  assert.equal(labelOCRIndex(data,[0,1,2,3],'calls',['Alpha','Beta','calls']),2);
  assert.equal(labelOCRIndex(data,[0,1,2,3],'main',['first','next']),3);
  assert.equal(labelOCRIndex(data,[0,1],'calls',['Alpha','Beta','calls']),0,'A scrolled view must not select an invisible target');
});

test('OCR polarity uses the native local backdrop for medium-colored text',()=>{
  const reference=pixel=>({w:5,h:5,rgba:Array.from({length:25},()=>pixel).flat()});
  const light=labelBackdropColor(reference([0,0,0,0]),'#fcfbf8'),dark=labelBackdropColor(reference([0,0,0,0]),'#202123');
  assert.equal(light,'#fcfbf8');assert.equal(dark,'#202123');
  assert.equal(labelBackdropColor(reference([8,66,123,255]),'#fcfbf8'),'#08427b');
  assert.equal(labelBackdropColor(reference([255,255,255,128]),'#000000'),'#808080');
  assert.ok(!labelOCRFilters('#6a9955','light',false,light).includes('-negate'));
  assert.ok(labelOCRFilters('#6a9955','dark',false,dark).includes('-negate'));
  assert.ok(labelOCRFilters('#ffffff','light',false,'#08427b').includes('-negate'));
  assert.ok(!labelOCRFilters('#333333','dark',false,'#ffffff').includes('-negate'));
});

test('retained green italic TreeView text reads exactly with backdrop-aware polarity',async()=>{
  const file='tests/fixtures/mermaid-treeview-annotation.png',bytes=await readFile(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'badf8cd05a37dadbe6b99fcd1364fb00b7d9f212a3c0b904a1cb08995c06f22e');
  const words=(filters,blank=false)=>{
    const png=execFileSync('magick',[file,...(blank?['-fill','#fcfbf8','-draw','rectangle 10,8 130,30']:[]),'-crop','116x17+12+11','+repage',...filters,'-resize','200%','png:-']);
    return execFileSync('tesseract',['stdin','stdout','--psm','7'],{input:png,encoding:'utf8',stdio:['pipe','pipe','ignore']}).trim();
  };
  const filters=labelOCRFilters('#6a9955','light',false,'#fcfbf8');
  assert.match(words(filters),/Source directory/);
  assert.doesNotMatch(words(labelOCRFilters('#6a9955','light')),/Source directory/);
  assert.doesNotMatch(words(filters,true),/Source directory/);
});

test('native OCR foreground resolves CSS color forms without changing the backdrop',async()=>{
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true});
  try{
    const page=await browser.newPage(),box={x:.25,y:.75,w:120,h:60};
    const reference=async color=>{
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><rect width="120" height="60" fill="#202123"/><text x="20" y="30" fill="${color}">Both</text></svg>`;
      const data=await page.evaluate(inspectDiagramSVG,svg);assert.equal(data.texts[0].color,color);
      const [ref]=await page.evaluate(sequenceLabelBackgrounds,{svg,box,labels:data.texts});return ref;
    };
    for(const [color,expected,invert] of [
      ['rgb(0, 0, 0)','#000000',false],['rgba(0, 0, 0, 0.5)','#000000',false],
      ['#0008','#000000',false],['#00000080','#000000',false],['navy','#000080',false],
      ['aliceblue','#f0f8ff',true],['rgb(0, 255, 0)','#00ff00',true],['WHITE','#ffffff',true],
      ['#fff8','#ffffff',true],['#ffffff80','#ffffff',true],['rgba(255, 255, 255, 0.5)','#ffffff',true],
    ]){
      const ref=await reference(color);assert.equal(ref.foreground,expected,color);
      assert.deepEqual(ref.rgba.slice(0,4),[32,33,35,255],'Foreground sampling must not contaminate the backdrop');
      const background=labelBackdropColor(ref,'#fcfbf8');assert.equal(background,'#202123');
      for(const palette of ['light','dark'])assert.equal(labelOCRFilters(ref.foreground,palette,false,background).includes('-negate'),invert,color+' '+palette);
    }
    await assert.rejects(reference('notacolor'),/Invalid label foreground color/);
    await assert.rejects(reference('transparent'),/Invisible label foreground color/);
    assert.throws(()=>labelOCRFilters('rgb(0, 0, 0)','dark'),/native-normalized/,'Unresolved color must not silently fall back to the page palette');
  }finally{await browser.close();}
});

test('retained RGB Venn label rejects wrong polarity and blank text',async()=>{
  const file='tests/fixtures/mermaid-venn-rgb-label.png',bytes=await readFile(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'2dbaecc907f010343cf04fe02f448a16201928dd5d930450210f7721ee5451a2');
  const background='#'+[64,20,135].map(v=>v.toString(16).padStart(2,'0')).join('');
  const words=(filters,blank=false)=>{
    const png=execFileSync('magick',[file,...(blank?['-fill',background,'-draw','rectangle 9,8 54,27']:[]),'-crop','43x17+10+9','+repage',...filters,'-resize','200%','png:-']);
    return execFileSync('tesseract',['stdin','stdout','--psm','7'],{input:png,encoding:'utf8',stdio:['pipe','pipe','ignore']}).trim();
  };
  const filters=labelOCRFilters('#000000','dark',false,background);
  assert.match(words(filters),/Both/);
  assert.doesNotMatch(words([...filters.slice(0,3),'-negate',...filters.slice(3)]),/Both/);
  assert.doesNotMatch(words(filters,true),/Both/);
});

test('SVG glyph bounds retain native baselines, overhangs and mixed styles',async()=>{
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true});
  try{
    const page=await browser.newPage();
    for(const baseline of ['auto','alphabetic','middle','central','hanging','text-before-edge','text-after-edge']){
      for(const body of ['Leaf',' Leaf ','<tspan font-style="italic">Leaf</tspan>','Le<tspan font-weight="bold">a</tspan>f']){
        const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="280" viewBox="0 0 400 280" font-family="system-ui, sans-serif"><g transform="translate(.4375 .28125)"><text x="200" y="110" font-size="38" text-anchor="middle" dominant-baseline="${baseline}" xml:space="preserve">${body}</text></g></svg>`;
        const data=await page.evaluate(inspectDiagramSVG,svg),text=data.texts[0],image={x:0,y:0,w:400,h:280};
        assert.ok(Math.abs(text.box.w-text.w)<.01,'Layout bounds retain spaces and advance width');
        if(body==='Leaf')assert.ok(text.glyphBox.x>text.box.x&&text.glyphBox.x+text.glyphBox.w>text.box.x+text.box.w,'Ink excludes the leading bearing and includes the final f overhang');
        if(body===' Leaf ')assert.ok(text.box.w>text.glyphBox.w,'Whitespace has advance but no ink');
        assert.throws(()=>labelOCRBox(data,{...text,glyphBox:undefined},image),/Missing measured glyph bounds/);
        const region=await page.evaluate(labelOCRRasterBox,{data,text,image,svg,core:labelOCRBox(data,text,image)});
        const pixels=await page.evaluate(async({svg,region,old})=>{
          const image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(svg);await image.decode();
          const canvas=document.createElement('canvas');canvas.width=400;canvas.height=280;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
          const rgba=ctx.getImageData(0,0,400,280).data;let ink=0,outside=0,outsideOld=0;
          for(let y=0;y<280;y++)for(let x=0;x<400;x++)if(rgba[(y*400+x)*4+3]){
            ink++;if(x<region.x||y<region.y||x>=region.x+region.w||y>=region.y+region.h)outside++;
            if(x<old.x||y<old.y||x>=old.x+old.w||y>=old.y+old.h)outsideOld++;
          }
          return {ink,outside,outsideOld};
        },{svg,region,old:{x:Math.floor(text.x-text.w/2)-1,y:Math.floor(text.y-text.h/2)-1,w:Math.ceil(text.w)+3,h:Math.ceil(text.h)+3}});
        assert.ok(pixels.ink>0);assert.equal(pixels.outside,0,baseline+' '+body+' '+JSON.stringify({region,pixels}));
        if(baseline==='middle'&&body==='Leaf')assert.ok(pixels.outsideOld>0,'The old glyph-center approximation must lose real ink');
      }
    }
  }finally{await browser.close();}
});

test('retained Firefox treemap crop preserves the complete final f',async()=>{
  const file='tests/fixtures/mermaid-treemap-glyph-crop.png',bytes=await readFile(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'a47fb08faaa755cc04b90a9e52d27758ae8f7ab98cfb4e950e480c7c3c483aa6');
  const filters=labelOCRFilters('#000000','light'),background='#'+[166,166,253].map(v=>v.toString(16).padStart(2,'0')).join('');
  const words=(region,blank=false)=>{
    const png=execFileSync('magick',[file,...(blank?['-fill',background,'-draw','rectangle 4,5 84,39']:[]),'-crop',region,'+repage',...filters,'-resize','200%','png:-']);
    return execFileSync('tesseract',['stdin','stdout','--psm','7'],{input:png,encoding:'utf8',stdio:['pipe','pipe','ignore']}).trim();
  };
  assert.match(words('79x35+4+5'),/Leaf/);
  assert.doesNotMatch(words('79x33+2+10'),/Leaf/);
  assert.doesNotMatch(words('79x35+4+5',true),/Leaf/);
});

test('diagram scrolling includes the actual display position, not only image height', () => {
  const viewport = { x: 0, y: 139.1, w: 1400, h: 1060.9 };
  assert.equal(diagramNeedsScroll({ y: 193.1, h: 1017 }, viewport), true);
  assert.equal(diagramNeedsScroll({ y: 193.1, h: 900 }, viewport), false);
  assert.equal(diagramNeedsScroll({ y: 120, h: 100 }, viewport), true);
  assert.equal(diagramNeedsScroll({ y: 200, h: 1891 }, viewport), true);
  assert.equal(diagramNeedsScroll({ y: 200, h: 400 }, { y: 100, h: 450 }), true);
});

test('label OCR normalizes local text polarity without scaling a second time', () => {
  const base = ['-colorspace', 'gray', '-auto-level'];
  const padding = ['-bordercolor', 'white', '-border', '12'];
  for (const color of ['#fff', '#FFFFFF', 'white']) {
    assert.deepEqual(labelOCRFilters(color, 'light'), [...base, '-negate', ...padding]);
  }
  for (const color of ['#333', '#2c2c2c', 'black']) {
    assert.deepEqual(labelOCRFilters(color, 'dark'), [...base, ...padding]);
  }
  assert.deepEqual(labelOCRFilters(undefined, 'dark'), [...base, '-negate', ...padding]);
  assert.deepEqual(labelOCRFilters('#fff', 'dark', true), [...base, '-negate', '-evaluate', 'Pow', '0.5', ...padding]);
  assert.deepEqual(labelOCRFilters('#000', 'light', true), [...base, '-evaluate', 'Pow', '0.5', ...padding]);
});

test('wide diagram capture excludes scrolled-off columns and the sticky outline', () => {
  const viewport={x:0,y:100,w:1400,h:1100},port={x:375,y:120,w:650,h:600};
  assert.deepEqual(diagramClip({x:375,y:120,w:1800,h:600},viewport,port),{x:375,y:120,w:650,h:600});
  assert.deepEqual(diagramClip({x:-225,y:40,w:1800,h:600},viewport,port),{x:375,y:120,w:650,h:520});
  assert.deepEqual(diagramClip({x:375,y:-1000,w:1800,h:600},viewport,port),{x:375,y:120,w:650,h:0});
});

test('scrolled image pixel checks require the real capture clip and preserve its RGB stride',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-negative-image-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png');
  execFileSync('magick',['-size','100x60','xc:white','-fill','black','-draw','rectangle 21,26 24,34',painted]);
  execFileSync('magick',['-size','100x60','xc:white',blank]);
  const c={family:'flowchart',labels:['Visible']},data={viewBox:[0,0,200,60],texts:[{text:'Visible',box:{x:100,y:24,w:40,h:12},glyphBox:{x:100,y:24,w:40,h:12}}],shapes:[]};
  const image={x:-80,y:0,w:200,h:60},clip=diagramClip(image,{x:0,y:0,w:100,h:60});
  assert.throws(()=>paintedVerdict(c,data,painted,image),/Pixel crop must fit the capture/);
  assert.deepEqual(paintedVerdict(c,data,painted,image,clip).labelIndexes,[0]);
  assert.throws(()=>paintedVerdict(c,data,blank,image,clip),/Unpainted label Visible/);
  const missing=structuredClone(data);delete missing.texts[0].glyphBox;
  assert.throws(()=>paintedVerdict(c,missing,painted,image,clip),/Missing measured glyph bounds/);
});

test('diagram coverage excludes the sticky outline and the display edge', () => {
  const frame = { x: 10, y: 100, w: 650, h: 300 };
  const visible = diagramViewport(frame, 40);
  assert.deepEqual(visible, { x: 10, y: 140, w: 650, h: 260 });
  assert.equal(diagramNeedsScroll({ y: 120, h: 100 }, visible), true);
  assert.equal(diagramNeedsScroll({ y: 150, h: 100 }, visible), false);
  assert.deepEqual(diagramViewport(frame, -20), frame);
  assert.deepEqual(diagramViewport({ ...frame, y: 1000 }, 40), { x: 10, y: 1040, w: 650, h: 160 });
});

test('visible label ink does not require its sampling padding to fit the viewport', async t => {
  const dir=await mkdtemp(join(tmpdir(),'markkind-label-clip-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png'),outside=join(dir,'outside.png');
  execFileSync('magick',['-size','100x50','xc:white','-fill','black','-draw','rectangle 21,28 24,38',painted]);
  execFileSync('magick',['-size','100x50','xc:white',blank]);
  execFileSync('magick',['-size','100x50','xc:white','-fill','black','-draw','rectangle 21,40 24,44',outside]);
  const c={family:'flowchart',labels:['Boundary']};
  const data={viewBox:[0,0,100,50],texts:[{text:'Boundary',box:{x:20,y:27.5,w:40,h:12},glyphBox:{x:20,y:27.5,w:40,h:12}}],shapes:[]};
  const image={x:.5,y:.5,w:100,h:50},clip={x:0,y:0,w:100,h:40};
  assert.deepEqual(paintedVerdict(c,data,painted,image,clip).labelIndexes,[0]);
  assert.throws(()=>paintedVerdict(c,data,blank,image,clip),/Unpainted label Boundary/);
  assert.throws(()=>paintedVerdict(c,data,outside,image,clip),/Unpainted label Boundary/);
  const cut=paintedVerdict(c,data,painted,image,{...clip,h:39});
  assert.deepEqual(cut.labelIndexes,[]);
  assert.deepEqual(cut.requiredLabels,[0]);
});

test('fractional image edges retain fully visible bottom glyphs without an artificial inset', async t => {
  const dir=await mkdtemp(join(tmpdir(),'markkind-fractional-clip-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png');
  execFileSync('magick',['-size','100x70','xc:white','-fill','black','-draw','rectangle 21,47 24,59',painted]);
  execFileSync('magick',['-size','100x70','xc:white',blank]);
  const c={family:'flowchart',labels:['Boundary']};
  const data={viewBox:[0,0,100,50],texts:[{text:'Boundary',box:{x:20,y:36,w:40,h:13},glyphBox:{x:20,y:36,w:40,h:13}}],shapes:[]};
  const image={x:.5,y:10.546875,w:100,h:50},viewport={x:0,y:0,w:100,h:70};
  const clip=diagramClip(image,viewport);
  assert.deepEqual(paintedVerdict(c,data,painted,image,clip).labelIndexes,[0]);
  assert.throws(()=>paintedVerdict(c,data,blank,image,clip),/Unpainted label Boundary/);
  assert.deepEqual(paintedVerdict(c,data,painted,image,diagramClip(image,{...viewport,h:59})).labelIndexes,[]);
});

test('fractional scrollport boundaries do not discard visible Railroad rule names',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-rule-edge-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png');
  execFileSync('magick',['-size','140x90','xc:white','-fill','black','-draw','rectangle 11,31 14,39',painted]);
  execFileSync('magick',['-size','140x90','xc:white',blank]);
  const c={family:'flowchart',labels:['rule =']},data={viewBox:[0,0,100,50],texts:[{text:'rule =',box:{x:0,y:20,w:40,h:10},glyphBox:{x:0,y:20,w:40,h:10}}],shapes:[]};
  const image={x:10.4375,y:10.5,w:100,h:50},viewport={x:0,y:0,w:140,h:90},clip=diagramClip(image,viewport);
  assert.deepEqual(paintedVerdict(c,data,painted,image,clip).labelIndexes,[0]);
  assert.throws(()=>paintedVerdict(c,data,blank,image,clip),/Unpainted label rule/);
  const cut=paintedVerdict(c,data,painted,image,diagramClip(image,viewport,{x:12,y:0,w:100,h:90}));
  assert.deepEqual(cut.labelIndexes,[]);assert.deepEqual(cut.requiredLabels,[0]);
});

test('SVG pixel projection respects centered meet scaling after dimension rounding',()=>{
  const text={glyphBox:{x:0,y:44,w:20,h:6}},data={viewBox:[0,0,99,50]},image={x:10,y:10,w:100,h:50};
  assert.deepEqual(labelOCRBox(data,text,image),{x:10,y:54,w:21,h:6});
});

test('opaque stroke quantization retains the existing three-channel residual bound',()=>{
  assert.equal(isColorBlend([46,46,46],[47,47,47],[71,73,73]),true);
  assert.equal(isColorBlend([43,43,43],[47,47,47],[71,73,73]),false);
  assert.equal(isColorBlend([71,73,73],[47,47,47],[71,73,73]),false);
  assert.equal(isColorBlend([0,255,0],[47,47,47],[71,73,73]),false);
});

test('thin colored outlines require stroke coverage between the fill and outside paper',()=>{
  const ink=[255,255,255],fill=[0,0,255],paper=[36,37,37];
  const blended=ink.map((v,i)=>Math.round(v*.5+fill[i]*.25+paper[i]*.25));
  assert.equal(isColorBlend(blended,ink,fill),false);
  assert.equal(isColorBlend(blended,ink,paper),false);
  assert.equal(isBorderBlend(blended,ink,fill,paper),true);
  for(const p of [fill,paper,fill.map((v,i)=>Math.round(v*.5+paper[i]*.5)),[0,255,0]])assert.equal(isBorderBlend(p,ink,fill,paper),false);
});

test('OCR uses every glyph pixel but no adjacent backing or connector pixels',()=>{
  const text={index:2,group:1,glyphBox:{x:219,y:773,w:116.5,h:16}};
  const shape={index:1,group:1,tag:'rect',fill:'#555555',box:{x:215,y:768,w:124.5,h:22}};
  const data={viewBox:[0,0,576,824],texts:[text],shapes:[shape]},image={x:412,y:-409.8,w:576,h:824};
  const box=labelOCRBox(data,text,image);
  assert.deepEqual(box,{x:631,y:363,w:117,h:17});
  for(const change of [{group:3},{fill:'none'},{opacity:0},{fillOpacity:0},{index:4},{box:{...shape.box,h:20}}]){
    const other={...data,shapes:[{...shape,...change}]};
    assert.deepEqual(labelOCRBox(other,text,image),box);
  }
  const database={glyphBox:{x:1247.243930053711,y:61.5,w:70.91213989257812,h:12}};
  const diagram={viewBox:[-50,-10,1858,229],texts:[database],shapes:[]};
  const screen={x:-455.0625,y:384.546875,w:1858,h:229};
  const glyph=labelOCRBox(diagram,database,screen);
  assert.deepEqual(glyph,{x:842,y:456,w:72,h:13});
  // The lifeline starts at SVG y=75, below the letters. It is not a b descender.
  assert.ok(glyph.y+glyph.h<screen.y+75-diagram.viewBox[1]);
});

test('packet geometry is reachable when its left border touches the scrollport',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-packet-edge-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png');
  execFileSync('magick',['-size','200x60','xc:white','-fill','white','-stroke','black','-draw','rectangle 0,20 80,50','-stroke','none','-fill','black','-draw','rectangle 24,31 27,39',painted]);
  execFileSync('magick',[painted,'-fill','white','-draw','rectangle 0,31 4,39',blank]);
  const c={family:'packet',labels:['Header'],packetFields:[['Header',0,7]]};
  const data={viewBox:[0,0,200,60],texts:[{text:'Header',x:40,y:40,box:{x:20,y:30,w:40,h:10},glyphBox:{x:20,y:30,w:40,h:10}},{text:'0',x:0,y:15},{text:'7',x:80,y:15}],shapes:[{tag:'rect',box:{x:0,y:20,w:80,h:30}}]};
  const box={x:0,y:0,w:200,h:60},clip={x:0,y:0,w:100,h:60};
  const result=paintedVerdict(c,data,painted,box,clip);
  assert.deepEqual(result.markIndexes,[0]);assert.deepEqual(result.requiredMarks,[0]);
  assert.throws(()=>paintedVerdict(c,data,blank,box,clip),/Unpainted packet field/);
  const outside=paintedVerdict(c,data,painted,box,{...clip,x:1,w:99});
  assert.deepEqual(outside.markIndexes,[]);assert.deepEqual(outside.requiredMarks,[0]);
});

test('timeline periods use their visible baseline rather than a low-contrast fill edge',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-timeline-baseline-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const painted=join(dir,'painted.png'),blank=join(dir,'blank.png');
  execFileSync('magick',['-size','100x100','xc:#1f2020','-stroke','white','-strokewidth','3','-draw','line 20,45 80,45','-stroke','none','-fill','white','-draw','rectangle 44,21 47,29 rectangle 44,66 47,74',painted]);
  execFileSync('magick',[painted,'-fill','#1f2020','-draw','rectangle 18,43 82,47',blank]);
  const c={family:'timeline',labels:['2024','Start'],periods:[{label:'2024',events:['Start']}]};
  const data={viewBox:[0,0,100,100],texts:[{text:'2024',x:50,y:30,group:1,box:{x:40,y:20,w:20,h:10},glyphBox:{x:40,y:20,w:20,h:10}},{text:'Start',x:50,y:75,group:2,box:{x:40,y:65,w:20,h:10},glyphBox:{x:40,y:65,w:20,h:10}}],shapes:[{tag:'rect',group:1,box:{x:20,y:15,w:60,h:30}},{tag:'line',group:1,points:[[20,45],[80,45]],stroke:'white',strokeWidth:3}]};
  const box={x:0,y:0,w:100,h:100};
  assert.equal(paintedVerdict(c,data,painted,box).semanticMarks,1);
  assert.throws(()=>paintedVerdict(c,data,blank,box),/Unpainted timeline period/);
});

test('OCR retains a real compositor row without admitting neighboring geometry',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-native-ocr-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true});
  try{
    const page=await browser.newPage();
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="46" height="31" viewBox="0 0 46 31" font-family="system-ui, sans-serif"><rect width="46" height="31" fill="white"/><text x="10" y="20.5" font-size="12" fill="#333333">boat</text><circle cx="23" cy="15" r="60" fill="none" stroke="black"/></svg>';
    const image={x:0,y:0,w:46,h:31},data=await page.evaluate(inspectDiagramSVG,svg),text=data.texts[0],core=labelOCRBox(data,text,image);
    assert.deepEqual(core,{x:11,y:10,w:26,h:11});
    const region=await page.evaluate(labelOCRRasterBox,{data,text,image,svg,core});
    assert.deepEqual(region,{x:10,y:9,w:28,h:13},'A distant curve must not block a clear band inside its bounding box');
    const positive=fileURLToPath(new URL('./fixtures/mermaid-radar-label-crop.png',import.meta.url)),negative=join(dir,'blank-label.png');
    assert.equal(createHash('sha256').update(await readFile(positive)).digest('hex'),'edbb21bdbdd1f8ee195ed0183257c5d5058dc88338e5bd8029a4623f8ef3c0e0');
    const words=(file,r)=>{const png=execFileSync('magick',[file,'-crop',`${r.w}x${r.h}+${r.x}+${r.y}`,'+repage',...labelOCRFilters('#333333','light'),'-resize','200%','png:-']);return execFileSync('tesseract',['stdin','stdout','--psm','7'],{input:png,encoding:'utf8',stdio:['pipe','pipe','ignore']});};
    assert.doesNotMatch(words(positive,core),/boat/i);assert.match(words(positive,region),/boat/i);
    execFileSync('magick',[positive,'-fill','white','-stroke','none','-draw','rectangle 9,9 37,22',negative]);
    assert.doesNotMatch(words(negative,region),/boat/i);
    for(const geometry of ['<path d="M0 22H46" fill="none" stroke="black"/>','<g transform="translate(0,11) scale(0.5)"><path d="M0 22H92" fill="none" stroke="black"/></g>']){
      const source=svg.replace('</svg>',geometry+'</svg>'),d=await page.evaluate(inspectDiagramSVG,source);
      const guarded=await page.evaluate(labelOCRRasterBox,{data:d,text:d.texts[0],image,svg:source,core});
      assert.equal(guarded.y+guarded.h,core.y+core.h,'Do not grow the crop into a connector');
    }
    const clipped=await page.evaluate(labelOCRRasterBox,{data,text,image,svg,core,viewport:{...image,h:21}});
    assert.equal(clipped.y+clipped.h,core.y+core.h);
    const neighboring=svg.replace('</svg>','<text x="36.5" y="20.5" font-size="12">boat</text></svg>'),d=await page.evaluate(inspectDiagramSVG,neighboring);
    const guarded=await page.evaluate(labelOCRRasterBox,{data:d,text:d.texts[0],image,svg:neighboring,core});
    assert.equal(guarded.x+guarded.w,core.x+core.w,'Do not admit a neighboring label');
    assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0,'Native measuring nodes are removed');
  }finally{await browser.close();}
});

test('OCR does not extend a label crop beyond its own backing',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-backed-ocr-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true});
  try{
    const page=await browser.newPage();
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="140" height="40" viewBox="0 0 140 40" font-family="system-ui, sans-serif"><g><rect x="7" y="8.2" width="124.57" height="22" rx="3" fill="#555555"/><text x="69.28" y="25.2" font-size="16" fill="#cccccc" text-anchor="middle">Adjacent id text</text></g></svg>';
    const data=await page.evaluate(inspectDiagramSVG,svg),text=data.texts[0],image={x:0,y:0,w:140,h:40};
    // Retained Firefox metrics and pixels straddle the backing's fractional bottom edge.
    text.glyphBox={x:10.99666717529297,y:13.199996948242188,w:116.56666564941406,h:16};
    const core=labelOCRBox(data,text,image),region=await page.evaluate(labelOCRRasterBox,{data,text,image,svg,core});
    assert.deepEqual(core,{x:10,y:13,w:118,h:17});
    assert.ok(region.y+region.h<=30,'Optional OCR padding must remain on the label backing');
    assert.ok(region.x<=core.x&&region.y<=core.y&&region.x+region.w>=core.x+core.w&&region.y+region.h>=core.y+core.h,'Preserve every glyph pixel');
    const positive=fileURLToPath(new URL('./fixtures/mermaid-flow-label-crop.png',import.meta.url)),blank=join(dir,'blank.png');
    assert.equal(createHash('sha256').update(await readFile(positive)).digest('hex'),'378b500fc37d8eaab325d827a2119479027bb801d11f813f9ec167fddd87573a');
    const words=(file,r)=>{const png=execFileSync('magick',[file,'-crop',`${r.w}x${r.h}+${r.x}+${r.y}`,'+repage',...labelOCRFilters('#cccccc','dark'),'-resize','200%','png:-']);return execFileSync('tesseract',['stdin','stdout','--psm','7'],{input:png,encoding:'utf8',stdio:['pipe','pipe','ignore']});};
    assert.doesNotMatch(words(positive,{x:9,y:12,w:120,h:19}),/Adjacent id text/i);
    assert.match(words(positive,region),/Adjacent id text/i);
    execFileSync('magick',[positive,'-fill','#555555','-stroke','none','-draw','rectangle 9,12 129,29',blank]);
    assert.doesNotMatch(words(blank,region),/Adjacent id text/i);
  }finally{await browser.close();}
});

test('filled points, translucent frames and fractional chevrons retain effective pixel negatives',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-mark-pixels-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const worker=await build({stdin:{contents:"import {renderMermaid} from './src/mermaid';self.onmessage=async({data})=>self.postMessage(await renderMermaid([data]));",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser',plugins:mermaidPatches});
  const sanitizer=await build({entryPoints:['src/svg.ts'],bundle:true,write:false,format:'iife',globalName:'sanitizer',platform:'browser'});
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true});
  try{
    const page=await browser.newPage();await page.setViewport({width:3000,height:900,deviceScaleFactor:1});await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    for(const [id,palette,kind] of [['quadrant-full-fixed-styles','light','quadrant'],['quadrant-full-fixed-styles','dark','quadrant-outline'],['class-namespaces-notes-accessibility','dark','class'],['class-namespaces-notes-accessibility','dark','class-note'],['requirement-kinds-fields-relations','light','requirement'],['architecture-groups-edges-alignment','light','architecture']])await t.test(id+':'+kind,async()=>{
      const c=syntax.find(c=>c.id===id);
      const safe=await page.evaluate(async(code,source,palette)=>{
        const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=new Worker(url);
        try{const [r]=await new Promise((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=e=>reject(Error(e.message));w.postMessage(source);});if(r.kind!=='svg')throw Error(r.message);return sanitizer.sanitizeDiagram(r[palette]);}
        finally{w.terminate();URL.revokeObjectURL(url);}
      },worker.outputFiles[0].text,c.source,palette);
      const svg=decodeURIComponent(safe.src.split(',')[1]),data=await page.evaluate(inspectDiagramSVG,svg);
      const box={x:20.4375,y:20.25,w:safe.width,h:safe.height};
      const marks=semanticVerdict(c,data);
      if(kind==='architecture')data.iconRasters=await page.evaluate(rasterizeIconAssets,iconRasterAssets(data,marks,box));
      const paint=async(source,name)=>{
        await page.evaluate(async({source,box,palette})=>{
          document.body.replaceChildren();document.body.style.background=palette==='dark'?'#202123':'#fcfbf8';
          const image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(source);image.style.cssText=`position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;max-width:none`;document.body.append(image);await image.decode();
        },{source,box,palette});
        const file=join(dir,id+'-'+name+'.png');await page.screenshot({path:file});return file;
      };
      const original=await paint(svg,'original');assert.ok(paintedVerdict(c,data,original,box).semanticMarks>0);
      if(kind==='architecture'){
        const i=marks.findIndex(m=>m.asset),cut={x:0,y:0,w:box.x+marks[i].point[0]+1,h:900};
        assert.ok(!paintedVerdict(c,data,original,box,cut).markIndexes.includes(i),'A visible center is not a fully visible icon');
        const before=structuredClone(data.iconRasters);box.x+=31;box.y+=19;
        const moved=await paint(svg,'scrolled');
        assert.throws(()=>paintedVerdict(c,data,moved,box),/Icon background|Pinned icon/,'Stale screen coordinates must not verify scrolled icons');
        data.iconRasters=await page.evaluate(rasterizeIconAssets,iconRasterAssets(data,marks,box));
        assert.notDeepEqual(data.iconRasters,before);
        assert.ok(paintedVerdict(c,data,moved,box).semanticMarks>0);
      }
      for(const change of ['missing','shifted','recolored']){
        const altered=await page.evaluate(({svg,kind,change})=>{
          const doc=new DOMParser().parseFromString(svg,'image/svg+xml');let nodes;
          if(kind==='quadrant')nodes=[...doc.querySelectorAll('circle')].filter(n=>n.getAttribute('fill')==='#ff0000');
          else if(kind==='quadrant-outline')nodes=[...doc.querySelectorAll('circle')].filter(n=>n.getAttribute('stroke')==='#ffffff');
          else if(kind==='class')nodes=[...doc.querySelectorAll('rect')].filter(n=>n.getAttribute('stroke')==='#ffffff40');
          else if(kind==='class-note')nodes=[...doc.querySelectorAll('rect')].filter(n=>n.getAttribute('stroke')==='#2f2f2f');
          else if(kind==='architecture')nodes=[...doc.querySelectorAll('path,circle,rect,ellipse,polygon,line')].filter(n=>['#fff','#ffffff','white'].includes(n.getAttribute('fill'))||['#fff','#ffffff','white'].includes(n.getAttribute('stroke')));
          else nodes=[...doc.querySelectorAll('path')].filter(n=>(n.getAttribute('d').match(/M/g)??[]).length===2&&n.getAttribute('fill')==='none'&&n.parentElement.parentElement===doc.documentElement);
          if(!nodes.length)throw Error('Pixel mutation did not select geometry');
          for(const n of nodes){
            if(kind==='quadrant-outline'){
              if(change==='missing')n.setAttribute('stroke','none');
              else if(change==='recolored')n.setAttribute('stroke','#00ff00');
              else {const outline=n.cloneNode();outline.setAttribute('fill','none');outline.setAttribute('transform','translate(12 0)');n.setAttribute('stroke','none');n.after(outline);}
            }else if(change==='missing'){if(kind.startsWith('class'))n.setAttribute('stroke','none');else n.remove();}else if(change==='shifted')n.setAttribute('transform','translate(12 0)');else if(kind==='architecture'){for(const a of ['fill','stroke'])if(['#fff','#ffffff','white'].includes(n.getAttribute(a)))n.setAttribute(a,'#00ff00');}else n.setAttribute(kind==='quadrant'?'fill':'stroke','#00ff00');
          }
          return new XMLSerializer().serializeToString(doc);
        },{svg,kind,change});
        const changed=await paint(altered,change);
        assert.throws(()=>paintedVerdict(c,data,changed,box),kind==='quadrant-outline'?/Unpainted quadrant point outline/:/quadrant|class namespace|class note|requirement open chevron|Pinned icon|Icon background/i,change+' pixels must fail against original geometry');
      }
    });
  }finally{await browser.close();}
});
