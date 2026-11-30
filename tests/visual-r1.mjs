// R1: drive both installed reading views and measure the painted sample on the Xvfb root.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { contrast, defaults } from '../src/theme.ts';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';

const samplePath = 'docs/reading-sample.md';
// These swatches are also in GTK's standard palette. Dark's link is adjusted for contrast.
const customDark = {paper:'#613583', ink:'#e7e6e3', accent:'#a1ccee'};
const customLight = {...defaults.light, accent:'#1a5fb4'};
const hex = n => '#' + n.toString(16).padStart(6,'0');
const geometry = ({x,y,w,h}) => `${w}x${h}+${x}+${y}`;
const region = (x,y,w,h) => ({x:Math.round(x), y:Math.round(y), w:Math.round(w), h:Math.round(h)});
const part = (r,x,y,w,h) => region(r.x+x*r.w,r.y+y*r.h,w*r.w,h*r.h);

function screen(path) {
  const data = execFileSync('magick',[path,'-alpha','off','-depth','8','rgb:-'],{maxBuffer:6000000});
  assert.equal(data.length,1400*1200*3);
  function pixels(rect, visit) {
    const {x,y,w,h} = rect;
    assert.ok(w>0 && h>0 && x>=0 && y>=0 && x+w<=1400 && y+h<=1200,`Off-screen sample ${geometry(rect)}`);
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) visit(data.readUIntBE(((y+j)*1400+x+i)*3,3),i,j);
  }
  function sample(rect) {
    const counts = new Map(); pixels(rect, rgb => counts.set(rgb,(counts.get(rgb)??0)+1));
    const [[ground,count],...other] = [...counts].sort((a,b)=>b[1]-a[1]);
    const paper=hex(ground);
    // Ignore isolated antialiasing outliers. Both endpoints must actually occur in this crop.
    const [ink,inkPixels] = other.filter(([,n])=>n>=4).sort(([a],[b])=>contrast(hex(b),paper)-contrast(hex(a),paper))[0] ?? [ground,0];
    return {rect,paper,paperPixels:count,ink:hex(ink),inkPixels,contrast:+contrast(hex(ink),paper).toFixed(2)};
  }
  function strokes(rect, paper, threshold) {
    const cache=new Map(); let count=0, bands=0, left=rect.w, right=-1, top=rect.h, bottom=-2;
    pixels(rect,(rgb,x,y)=>{
      if (!cache.has(rgb)) cache.set(rgb,contrast(hex(rgb),paper)>=threshold);
      if (!cache.get(rgb)) return;
      if(y>bottom+1) bands++;
      count++; left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=y;
    });
    return {rect,pixels:count,bands,width:count?right-left+1:0,height:count?bottom-top+1:0,bottom:count?rect.y+bottom:null};
  }
  return {sample,strokes,pixels};
}

// Geometry locates ink; it never supplies an expected color or substitutes for a painted glyph.
async function documentBoxes() {
  const rect = node => { const r=node.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; };
  const doc=document.querySelector('#document'), img=doc.querySelector('.mermaid-image'); await img.decode();
  const prose=document.createRange(); prose.selectNodeContents(doc.querySelector('p').firstChild);
  return {heading:rect(doc.querySelector('h1')),prose:rect(prose),link:rect(doc.querySelector('a')),diagram:rect(img),
    formula:Array.from(doc.querySelectorAll('math :is(mi,mo,mn)'),el=>({symbol:el.textContent.normalize('NFKC'),rect:rect(el)}))};
}

export async function readingVisual({name,s,report}, {capture,check,text,words,hit,input,key,click}) {
  const chrome=name==='chrome', source=await readFile(samplePath,'utf8'), url=pathToFileURL(resolve(samplePath)).href;
  report.sample={path:samplePath,sha256:createHash('sha256').update(source).digest('hex')}; report.readings={};
  const front = async page => { if(chrome) await page.bringToFront(); else await page.focus(); await preparePermission(s,name); };
  const type = value => input('type','--clearmodifiers','--delay','16','--',value);
  async function navigate(page,destination) {
    await front(page); key('ctrl+l'); type(destination); key('Return');
    await page.waitForFunction(u=>location.href===u && document.readyState==='complete',{timeout:10000,polling:50},destination);
  }
  async function ready(page) {
    await page.waitForFunction(()=>document.querySelector('#theme:not(:disabled)') && (document.body.hidden || document.querySelector('#status')?.textContent==='Rendered'),{timeout:10000,polling:50});
    await front(page);
  }
  // These native windows have no emulated viewport. Account for browser chrome on every new tab.
  async function box(page, selector) {
    return page.evaluate(sel=>{
      const r=document.querySelector(sel).getBoundingClientRect();
      const x=window.mozInnerScreenX ?? screenX, y=window.mozInnerScreenY ?? screenY+outerHeight-innerHeight;
      return {x:x+r.x,y:y+r.y,w:r.width,h:r.height,viewBottom:y+innerHeight,scale:devicePixelRatio};
    },selector);
  }
  async function control(page,selector) {
    const b=await box(page,selector); assert.ok(b.w>0 && b.h>0 && b.y+b.h<=b.viewBottom,selector);
    click(b.x+b.w/2,b.y+b.h/2); return b;
  }
  async function mode(page,value) {
    await control(page,'#theme'); key(value==='light'?'Home':'End'); key('Return');
    await page.waitForFunction(m=>document.querySelector('#theme').value===m,{},value);
  }
  async function frameBoxes(page) {
    if (chrome) return (await page.waitForFrame(f=>f.url().includes('/renderer.html'))).evaluate(documentBoxes);
    await page.focus(); await page.driver.switchTo().frame(0);
    try {return await page.driver.executeScript(`return (${documentBoxes})()`);} finally {await page.driver.switchTo().defaultContent();}
  }
  async function inspect(page,label,expectedMode,palette) {
    await ready(page);
    const b=await box(page,'iframe'), nodes=await frameBoxes(page), place=([x,y,w,h])=>region(b.x+x,b.y+y,w,h);
    const path=await capture(label), image=screen(path), reading={file:basename(path),mode:expectedMode}; report.readings[label]=reading;
    const prose=place(nodes.prose), link=place(nodes.link);
    check(`${label}: prose and formula are on screen`,b.scale===1 && prose.y>=b.y && nodes.formula.every(m=>{const r=place(m.rect);return r.y>=b.y && r.y+r.h<=Math.min(b.viewBottom,b.y+b.h);}),{frame:b,prose});
    text(path,/One file, two reading views/i,geometry(place(nodes.heading)),7);
    const selector=await box(page,'#theme'), interior=region(selector.x+4,selector.y+3,selector.w-24,selector.h-6);
    // Give single-word OCR dark ink and a margin, not the native select's border or arrow.
    const seen=words(path,geometry(interior),7,['-colorspace','gray','-auto-level',...(expectedMode==='dark'?['-negate']:[]),'-bordercolor','white','-border','5']);
    check(`${label}: visible mode selector reads ${expectedMode}`,seen.toLowerCase()===expectedMode,{seen,rect:interior});
    reading.page=image.sample(region(b.x+12,prose.y,12,12)); reading.text=image.sample(prose); reading.link=image.sample(link);
    check(`${label}: page, prose and link paint the selected palette`,reading.page.paper===palette.paper && reading.page.paperPixels===144 &&
      [reading.text,reading.link].every(v=>v.paper===reading.page.paper && v.contrast>=4.5 && v.inkPixels>=8) && reading.text.ink===palette.ink && reading.link.ink===palette.accent,
      {page:reading.page.paper,text:reading.text,link:reading.link});
    reading.math=nodes.formula.map(({symbol,rect})=>({symbol,...image.strokes(place(rect),reading.page.paper,4.5)}));
    check(`${label}: visible A = πr² has two equals bars and a raised 2`,reading.math.map(m=>m.symbol).join('')==='A=πr2' && reading.math.every(m=>m.pixels>=5 && m.width>=2 && m.height>=2) && reading.math[1].bands===2 && reading.math[1].width>reading.math[1].height && reading.math[4].bottom<reading.math[3].bottom-2,reading.math);
    let graph=place(nodes.diagram), graphFrame=b, graphPath=path, graphImage=image;
    const wheel = button => input('mousemove',Math.round(b.x+8),Math.round(selector.y+5),'click',button,'mousemove',1380,1180);
    if (graph.y+graph.h>b.viewBottom) {
      // The reader header can leave the last node below the fold. Scroll the outer page, not the iframe.
      wheel(5); await page.waitForFunction(()=>scrollY>0,{timeout:2000});
      graphPath=await capture(label+'-diagram'); graphImage=screen(graphPath);
      graphFrame=await box(page,'iframe'); const [x,y,w,h]=(await frameBoxes(page)).diagram; graph=region(graphFrame.x+x,graphFrame.y+y,w,h);
    }
    reading.diagramFile=basename(graphPath); check(`${label}: whole diagram is on screen`,graph.x>=graphFrame.x && graph.x+graph.w<=graphFrame.x+graphFrame.w && graph.y>=Math.max(0,graphFrame.y) && graph.y+graph.h<=Math.min(graphFrame.viewBottom,graphFrame.y+graphFrame.h),graph);
    // Interior boxes of the three nodes in this particular left-to-right reading-sample chart.
    reading.nodes={};
    for (const [labelText,area,psm] of [['Markdown file',[.04,.43,.38,.18],7],['Same-tab preview',[.58,.08,.38,.30],6],['Toolbar reader',[.58,.72,.38,.20],7]]) {
      const r=part(graph,...area), seen=words(graphPath,geometry(r),psm), measured=graphImage.sample(r); reading.nodes[labelText]={seen,...measured};
      const lightInk=contrast(measured.ink,'#000000')>contrast(measured.paper,'#000000');
      check(`${label}: ${labelText} is legible inside the ${expectedMode} image`,seen.toLowerCase()===labelText.toLowerCase() && measured.contrast>=4.5 && measured.inkPixels>=8 && lightInk===(expectedMode==='dark'),reading.nodes[labelText]);
    }
    reading.branches=[part(graph,.45,.18,.10,.32),part(graph,.45,.52,.10,.35)].map(r=>{
      const ground=graphImage.sample(r).paper; return {ground,...graphImage.strokes(r,ground,3)};
    });
    check(`${label}: both branches have visible strokes in the gap between nodes`,reading.branches.every(v=>v.pixels>=16 && v.width>=v.rect.w*.6 && v.height>=v.rect.h*.4),reading.branches);
    if(graphPath!==path) { wheel(4); await page.waitForFunction(()=>scrollY===0,{timeout:2000}); }
  }
  async function edit(page,label,field,color) {
    await control(page,'.theme-controls summary'); const before=await capture(label+'-editor');
    const fields=await box(page,'.theme-fields'); text(before,/Reset to defaults/i,geometry(region(fields.x,fields.y,fields.w,fields.h)),11);
    const browserWindow=Number(input('getwindowfocus').toString().trim()), b=await control(page,`#theme-${field}`);
    const picker=await capture(label+'-picker');
    if (chrome) {
      // Chrome anchors its native RGB popup below the swatch at this 1:1 display scale.
      for(let i=0;i<3;i++) {
        click(b.x+50+i*58,b.y+b.h+215); key('ctrl+a'); type(String(parseInt(color.slice(1+i*2,3+i*2),16)));
      }
      await capture(label+'-picker-selected'); key('Return');
    } else {
      const dialog=input('search','--onlyvisible','--name','^Choose a color$').toString().trim(); assert.match(dialog,/^\d+$/);
      const props=execFileSync('xprop',['-id',dialog,'WM_TRANSIENT_FOR','_NET_WM_WINDOW_TYPE'],{encoding:'utf8'});
      check(`${label}: GTK color chooser belongs to the disposable browser`,props.includes('_NET_WM_WINDOW_TYPE_DIALOG') && Number(props.match(/window id # (0x[\da-f]+)/i)?.[1])===browserWindow);
      const g=Object.fromEntries(input('getwindowgeometry','--shell',dialog).toString().trim().split('\n').map(l=>l.split('=')));
      const r=region(+g.X,+g.Y,+g.WIDTH,+g.HEIGHT); input('windowfocus',dialog);
      const swatch=Number.parseInt(color.slice(1),16); let target;
      screen(picker).pixels(r,(rgb,x,y)=>{if(!target && rgb===swatch) target=[r.x+x+6,r.y+y+6];});
      assert.ok(target,`No ${color} swatch in GTK chooser`); click(...target);
      const selected=await capture(label+'-picker-selected'); hit(selected,/^Select$/i,r.w,52,r.x,r.y+r.h-52,11);
    }
    await page.waitForFunction((f,v)=>document.querySelector('#theme-'+f).value===v,{timeout:4000},field,color);
    await front(page); await control(page,'.theme-controls summary');
  }
  async function reset(page,label) {
    await control(page,'.theme-controls summary'); const shot=await capture(label+'-editor'); const r=await box(page,'.theme-fields button');
    text(shot,/Reset to defaults/i,geometry(region(r.x,r.y,r.w,r.h)),7); await control(page,'.theme-fields button'); await control(page,'.theme-controls summary');
  }
  await fileAccess(s,name,true); // File access is setup here; R2 exercises the native switches.
  const preview=await s.browser.newPage(); await front(preview); const win=input('getwindowfocus').toString().trim();
  input('windowsize','--sync',win,1280,1175); await navigate(preview,url); await ready(preview);
  async function openReader(label) {
    const reader=await actionReader(s,name,preview,undefined,async()=>{
      await front(preview); click(chrome?1176:1217,chrome?70:66); const menu=await capture(label+'-menu');
      hit(menu,/^Markkind$/i,...(chrome?[410,310,855,92]:[440,280,825,88]),11);
    });
    await ready(reader);
    check(`${label}: toolbar opened the reading sample in a new reader`,await reader.evaluate(()=>document.querySelector('#raw').textContent)===source && (await reader.evaluate(()=>location.href)).startsWith(s.url));
    return reader;
  }
  async function closeReader(reader) { await front(reader); key('ctrl+w'); await delay(220); await front(preview); }

  await mode(preview,'light'); await inspect(preview,'preview-light','light',defaults.light);
  await mode(preview,'dark'); await inspect(preview,'preview-dark','dark',defaults.dark);
  await edit(preview,'preview-dark-background','paper',customDark.paper); await inspect(preview,'preview-dark-edited','dark',customDark);
  const original=await preview.evaluate(()=>performance.timeOrigin); await navigate(preview,'about:blank'); await capture('preview-left-document');
  await navigate(preview,url); await ready(preview);
  check('reopen created a fresh file document at the same URL',await preview.evaluate(()=>performance.timeOrigin)!==original && await preview.evaluate(()=>location.href)===url);
  await inspect(preview,'preview-dark-reopened','dark',customDark);
  let reader=await openReader('open-reader'); await inspect(reader,'reader-dark-inherited','dark',customDark);
  await mode(reader,'light'); await inspect(reader,'reader-light','light',defaults.light);
  await edit(reader,'reader-light-links','accent',customLight.accent); await inspect(reader,'reader-light-edited','light',customLight);
  await closeReader(reader); reader=await openReader('reopen-reader'); await inspect(reader,'reader-light-reopened','light',customLight);
  await reset(reader,'reset-light'); await inspect(reader,'reader-light-reset','light',defaults.light);
  await mode(reader,'dark'); await inspect(reader,'reader-dark-after-light-reset','dark',customDark);
  await closeReader(reader); await reset(preview,'reset-dark'); await inspect(preview,'preview-dark-reset','dark',defaults.dark);
  reader=await openReader('reader-after-reset'); await inspect(reader,'reader-dark','dark',defaults.dark);
  for(const [view,mode,field,channel] of [['preview','dark','page','paper'],['reader','light','link','ink']]) {
    const sequence=['','-edited','-reopened','-reset'].map(suffix=>report.readings[`${view}-${mode}${suffix}`][field][channel]);
    check(`${view}: captured ${field} changes, survives a new document and returns to its original RGB`,sequence[0]!==sequence[1] && sequence[1]===sequence[2] && sequence[3]===sequence[0],sequence);
  }
}
