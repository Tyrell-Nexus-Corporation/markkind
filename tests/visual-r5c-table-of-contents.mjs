// Normal installed packages, real keyboard/pointer input and whole-display navigation evidence.
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';
import { contrast } from '../src/theme.ts';
const toc = '[id="reader:contents"]', summary = toc+' > summary', links = toc+' nav a';
const sha = text => createHash('sha256').update(text).digest('hex');

const label = (text,level,id,depth) => ({text,level,id,depth});
const base = [label('Harbor outline',3,'harbor-outline',0),label('Copper lantern and code',5,'copper-lantern-and-code',1),
  label('Pier',3,'pier',0),label('Pier',3,'pier-1',0),label('West   pier',2,'west---pier',0),
  label('Café 日本語',4,'café-日本語',1),label('שלום עולם',4,'שלום-עולם',1),
  label('Safe label & <b>literal</b>',2,'safe-label--bliteralb',0),
  label('<img src="/never.png" onerror="alert(1)"> Gate',2,'img-srcneverpng-onerroralert1-gate',0),
  label('reader:contents',2,'readercontents',0),label('',2,'heading',0),label('Main watch',1,'main-watch',0)];
const watches = Array.from({length:35},(_,i)=>label('Watch '+i,2,'watch-'+i,1));
const final = label('Final berth',2,'final-berth',1);

export async function tableOfContentsVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text,input}=ui;
  const fixture=await readFile(new URL('./fixtures/r5c-table-of-contents.md',import.meta.url),'utf8');
  const long=watches.map(h=>`## ${h.text}\n\nThe lantern at ${h.text.toLowerCase()} stays steady.\n\n`).join('');
  let source='\uFEFF'+fixture.replace('https://example.invalid/never',f.base+'/never').replace('(/never.png)',`(${f.base}/never.png)`)
    .replace('## Final berth',long+'## Final berth').replaceAll('\n','\r\n')+
    Array.from({length:18},()=> '\r\nThe log continues beyond this berth.\r\n').join('');
  await writeFile(f.file,source);
  report.fixture={path:'tests/fixtures/r5c-table-of-contents.md',sha256:sha(source),BOM:true,CRLF:true};
  report.fixtureRequests=f.requests; report.focusReadings={}; report.outlines={};
  await fileAccess(s,name,true);
  const front=async page=>{if(name==='chrome')await page.bringToFront();else await page.focus();await preparePermission(s,name);};
  const show=async(page,selector)=>page.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'nearest',behavior:'instant'}),selector);
  const press=async(page,selector)=>{await show(page,selector);center(await screenBox(page,selector),click);};
  const ready=page=>page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered');
  const facts=page=>page.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
  const local=await s.browser.newPage();await local.goto(f.fileURL);await local.waitForFunction(()=>document.body.hidden);await front(local);
  async function previewFrame() {
    if(name==='chrome') {
      const fr=await local.waitForFrame(fr=>fr.url().includes('/renderer.html#'));
      return {evaluate:fr.evaluate.bind(fr),waitForFunction:(fn,options,...args)=>fr.waitForFunction(fn,{polling:50,...options},...args)};
    }
    const fr={evaluate:async(fn,...args)=>{
      await local.focus();await local.driver.switchTo().frame(0);
      try{return await local.driver.executeScript(`return (${fn.toString()})(...arguments)`,...args);}finally{await local.driver.switchTo().defaultContent();}
    }};
    fr.waitForFunction=(fn,options={},...args)=>local.driver.wait(()=>fr.evaluate(fn,...args),options.timeout??10000,fn.toString());return fr;
  }
  let frame=await previewFrame(),page=local;
  const area=()=>screenBox(page,'iframe');
  async function box(selector) {
    const b=await frame.evaluate(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};
    },selector),outer=await area();return {...b,x:b.x+outer.x,y:b.y+outer.y};
  }
  async function frameClick(selector) {
    await show(page,'iframe');
    const p=await frame.evaluate(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Click target is not visible: '+sel);
      return {x,y};
    },selector),outer=await area();click(outer.x+p.x,outer.y+p.y);
  }
  async function mode(value) {
    await press(page,'#theme');key(value==='light'?'Home':'End');key('Return');
    await frame.waitForFunction(v=>document.documentElement.dataset.theme===v,{},value);await show(page,'iframe');
  }
  async function focusPaint(label,selector) {
    const state=await frame.evaluate(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect(),c=getComputedStyle(el);
      return {focused:document.hasFocus()&&document.activeElement===el,x:r.x,y:r.y,w:r.width,h:r.height,
        outline:c.outlineColor,width:parseFloat(c.outlineWidth),paper:getComputedStyle(document.body).backgroundColor};
    },selector);
    const outer=await area(),rect={x:outer.x+state.x-6,y:outer.y+state.y-6,w:state.w+12,h:state.h+12};
    check(label+' focus is on the visible target',state.focused && state.width>=2 && rect.x>=0 && rect.y>=0 && rect.x+rect.w<1400 && rect.y+rect.h<1200,state);
    const shot=await capture(label),pixels=ink(shot,crop(rect)),rgb=state.outline.match(/\d+/g).map(Number);
    let ring=0;
    const width=Math.floor(rect.w),height=Math.floor(rect.h);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
      if(x>=6&&x<width-6&&y>=6&&y<height-6)continue;
      const i=(y*width+x)*3;if(rgb.every((v,j)=>Math.abs(pixels[i+j]-v)<=1))ring++;
    }
    const hex=c=>'#'+c.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    const ratio=contrast(hex(state.outline),hex(state.paper));
    check(label+' has a painted contrasting focus ring',ring>=20 && ratio>=3,{ring,contrast:ratio});
    report.focusReadings[label]={ring,contrast:ratio,file:shot.split('/').pop()};return shot;
  }
  async function keyboardOpen(label,empty=false) {
    await press(page,'#theme');key('Escape');
    let reached=false;
    for(let i=0;i<24;i++) {
      key('Tab');await delay(35);
      reached=await frame.evaluate(sel=>document.hasFocus() && document.activeElement===document.querySelector(sel),summary);
      if(reached)break;
    }
    check(label+' reaches the disclosure using Tab',reached);
    const before=await frame.evaluate(()=>scrollY);
    await focusPaint(label+'-summary-focus',summary);key('Return');
    await frame.waitForFunction(sel=>document.querySelector(sel).open,{},toc);
    check(label+' opening does not move the passage',Math.abs(before-await frame.evaluate(()=>scrollY))<1);
    const shot=await capture(label+'-outline');
    text(shot,/Table of contents/i,crop(await box(summary)));
    text(shot,empty?/No headings in this document/i:/Harbor outline.*Copper lantern and code/i,crop(await box(toc+' nav')));
    if(empty)return;
    const layout=await frame.evaluate(()=>{
      const nodes=[...document.querySelectorAll('[id="reader:contents"] nav a')];
      const bounds=(node,start,end)=>{const r=document.createRange();r.setStart(node,start);r.setEnd(node,end);const b=r.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
      return {indents:nodes.slice(0,3).map(a=>bounds(a.firstChild,0,1).x),
        rtl:[bounds(nodes[6].firstChild,0,1),bounds(nodes[6].firstChild,nodes[6].textContent.length-1,nodes[6].textContent.length)],
        paper:getComputedStyle(document.body).backgroundColor};
    });
    check(label+' visibly indents the skipped level and returns to its parent level',layout.indents[1]-layout.indents[0]>=16&&layout.indents[2]===layout.indents[0],layout.indents);
    const outer=await area(),ground='#'+layout.paper.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    const strokes=layout.rtl.map(b=>{const pixels=ink(shot,crop({...b,x:b.x+outer.x,y:b.y+outer.y}));let count=0;
      for(let i=0;i<pixels.length;i+=3)if(contrast('#'+pixels.subarray(i,i+3).toString('hex'),ground)>=2)count++;return count;});
    check(label+' paints the Unicode label right-to-left',layout.rtl[0].x>layout.rtl[1].x&&strokes.every(n=>n>=2),{letters:layout.rtl,strokes});
  }
  const entry=id=>links+'[href="#'+encodeURIComponent(id)+'"]';
  async function tabTo(selector,backward=false) {
    // Firefox includes the scrollable nav itself in its native tab order.
    for(let i=0;i<60;i++) {
      key(backward?'shift+Tab':'Tab');await delay(20);
      if(await frame.evaluate(sel=>document.hasFocus()&&document.activeElement===document.querySelector(sel),selector))return;
    }
    throw Error('Native Tab did not reach '+selector);
  }
  async function jump(label,id,body,keyboard=false) {
    if(!await frame.evaluate(sel=>document.querySelector(sel).open,toc))await frameClick(summary);
    if(keyboard) {
      // Native Tab traversal scrolls the bounded outline, not the document underneath it.
      await tabTo(entry(id));
      await focusPaint(label+'-entry-focus',entry(id));key('Return');
    } else await frameClick(entry(id));
    await frame.waitForFunction(id=>document.activeElement===document.getElementById(id),{},id);
    const destination=await frame.evaluate(id=>{
      const el=document.getElementById(id),r=el.getBoundingClientRect(),bar=document.querySelector('[id="reader:contents"]');
      return {text:el.textContent,body:el.nextElementSibling.textContent,top:r.top,bottom:r.bottom,bar:bar.getBoundingClientRect().bottom,open:bar.open,y:scrollY};
    },id);
    check(label+' focuses the existing heading below the closed disclosure',!destination.open && destination.top>=destination.bar && destination.bottom<(await area()).h,destination);
    const shot=await focusPaint(label+'-heading-focus','#document [id="'+id+'"]');
    const region=await box('#document [id="'+id+'"]');region.h+=100;
    text(shot,new RegExp(body,'i'),crop(region));
    if(page!==local)check(label+' never opens the external confirmation',await page.evaluate(()=>document.querySelector('#navigation').hidden));
  }
  async function outline(label,profile) {
    const expected=[...base,...watches,final].map(h=>({...h,id:profile==='commonmark'&&h.id==='west---pier'?'west-pier':profile==='commonmark'&&h.id==='safe-label--bliteralb'?'safe-label-bliteralb':h.id}));
    const actual=await frame.evaluate(()=>{
      const headings=[...document.querySelectorAll('#document :is(h1,h2,h3,h4,h5,h6)')];
      return [...document.querySelectorAll('[id="reader:contents"] nav a')].map((a,i)=>{
        let depth=-1;for(let p=a.parentElement;p&&p.tagName!=='NAV';p=p.parentElement)if(p.tagName==='OL')depth++;
        return {text:headings[i]?.textContent,level:Number(headings[i]?.tagName[1]),id:decodeURIComponent(a.getAttribute('href').slice(1)),depth,label:a.textContent,children:a.childElementCount};
      });
    });
    check(label+' keeps heading order, skipped levels, duplicate targets and plain labels',isDeepStrictEqual(actual,expected.map(h=>({...h,label:h.text.trim()||'Untitled heading',children:0}))),{actual,expected});
    check(label+' adds only local links, no copied markup or resources',await frame.evaluate(()=>
      !document.querySelector('[id="reader:contents"] :is(img,script,style,svg,iframe,[data-resource],[onclick])') &&
      [...document.querySelectorAll('[id="reader:contents"] a')].every(a=>a.getAttribute('href').startsWith('#')) &&
      !document.querySelector('#document img[src]')));
    report.outlines[label]=actual;
  }
  for(const m of ['light','dark']) {
    await mode(m);await outline('preview-'+m,'github');await keyboardOpen('preview-'+m);
    await tabTo(entry('harbor-outline'));await focusPaint('preview-'+m+'-first-entry',entry('harbor-outline'));
    key('Tab');await tabTo(entry('harbor-outline'),true);await focusPaint('preview-'+m+'-reverse-tab',entry('harbor-outline'));
    key('Escape');await focusPaint('preview-'+m+'-escape',summary);
    check('Escape closes preview outline',!await frame.evaluate(sel=>document.querySelector(sel).open,toc));
    key('space');await jump('preview-'+m+'-skipped-level','copper-lantern-and-code','A copper lantern',true);
    await jump('preview-'+m+'-duplicate','pier-1','A blue pennant');
  }
  await frameClick(summary);await frameClick(entry('שלום-עולם'));
  check('preview Unicode target receives focus',await frame.evaluate(()=>document.activeElement.id)==='שלום-עולם');
  check('preview navigation preserves the source URL',await local.evaluate(()=>location.href)===f.fileURL);
  const nativeText=await local.evaluate(()=>document.body.textContent);
  await press(local,'#markkind-preview button');await local.waitForFunction(()=>!document.body.hidden);
  check('preview raw restores the exact displayed snapshot',await local.evaluate(()=>document.body.textContent)===nativeText);
  text(await capture('preview-raw'),/Harbor outline/i,'1200x240+0+90');
  page=await actionReader(s,name,local,undefined,async()=>{await front(local);key('alt+shift+k');});
  await ready(page);await front(page);frame=await page.renderer();await press(page,'#pause');
  const originalTabs=await page.evaluate(async()=>(await chrome.tabs.query({})).map(t=>t.id).sort());
  async function profile(value) {
    const before=(await facts(page)).stamp.job;
    if(await page.evaluate(()=>document.querySelector('#profile').value)===value)return;
    await press(page,'#profile');key(value==='technical'?'End':'Home');if(value==='commonmark')key('Down');key('Return');
    await page.waitForFunction((v,job)=>document.querySelector('#profile').value===v && document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},value,before);
  }
  async function refresh() {
    const before=(await facts(page)).stamp.job;await writeFile(f.file,source);await press(page,'#refresh');
    await page.waitForFunction(job=>document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},before);
    if(await page.evaluate(()=>document.querySelector('#pause').textContent.startsWith('Pause')))await press(page,'#pause');
  }
  for(const p of ['github','commonmark','technical']) {
    await profile(p);await outline(p,p);
    check(p+' preserves raw BOM/CRLF and highlighted exact text',await page.evaluate(()=>document.querySelector('#raw').textContent)===source &&
      await frame.evaluate(()=>document.querySelector('pre code').textContent==='const lantern = "Selection stays here";\nconst depth = 42;\n' && !!document.querySelector('pre .syntax-keyword')));
    for(const m of ['light','dark']) {
      await mode(m);await keyboardOpen(p+'-'+m);
      await tabTo(entry('harbor-outline'));await focusPaint(p+'-'+m+'-first-entry',entry('harbor-outline'));
      key('Tab');await tabTo(entry('harbor-outline'),true);await focusPaint(p+'-'+m+'-reverse-tab',entry('harbor-outline'));
      key('Escape');key('Return');
      await jump(p+'-'+m+'-duplicate','pier-1','A blue pennant',true);
      await jump(p+'-'+m+'-spaces',p==='commonmark'?'west-pier':'west---pier','A green bell');
      await jump(p+'-'+m+'-unicode','café-日本語','The bakery opens');
    }
  }
  await frameClick(summary);key('Escape');key('Return');
  await jump('long-outline','final-berth','Keep this passage',true);
  const position=await frame.evaluate(()=>({y:scrollY,top:document.getElementById('final-berth').getBoundingClientRect().top}));
  for(const p of ['commonmark','github','technical']) {
    await profile(p);
    check(p+' change preserves the long-document offset and trusted control focus',Math.abs(position.top-await frame.evaluate(()=>document.getElementById('final-berth').getBoundingClientRect().top))<2 && await page.evaluate(()=>document.activeElement.id)==='profile');
  }
  source=source.replace('### Harbor outline','### Updated harbor outline\r\n\r\nAdded text before the voyage.');await refresh();
  const after=await frame.evaluate(()=>({y:scrollY,top:document.getElementById('final-berth').getBoundingClientRect().top}));
  check('reload updates the outline and retains long-document position',position.y>1000 && Math.abs(position.top-after.top)<2 &&
    await frame.evaluate(()=>document.querySelector('[id="reader:contents"] a').textContent)==='Updated harbor outline',{position,after});
  text(await capture('reload-position'),/Keep this passage/i,crop({...await box('#final-berth'),h:130}));
  // A native selection holds both the outline and document until the existing Apply update action.
  await frame.evaluate(()=>document.querySelector('pre').scrollIntoView({block:'center'}));await show(page,'iframe');
  const ends=await frame.evaluate(()=>{
    const code=document.querySelector('pre code'),r=document.createRange();r.selectNodeContents(code);const rects=[...r.getClientRects()],a=rects[0],b=rects.at(-1);
    return {x1:a.x,y1:a.y+a.height/2,x2:b.right-2,y2:b.y+b.height/2};
  }),outer=await area();
  input('mousemove',Math.round(outer.x+ends.x1),Math.round(outer.y+ends.y1),'mousedown','1','mousemove','--sync',Math.round(outer.x+ends.x2),Math.round(outer.y+ends.y2),'mouseup','1');
  const selection=await frame.evaluate(()=>getSelection().toString());check('native drag selects highlighted source',selection.includes('Selection stays here'),selection);
  const job=(await facts(page)).stamp.job;await mode('light');
  check('theme preserves selection without a new job',selection===await frame.evaluate(()=>getSelection().toString())&&job===(await facts(page)).stamp.job);
  source=source.replace('### Updated harbor outline','### Latest harbor outline').replace('depth = 42','depth = 43');await refresh();
  check('selected presentation retains its matching outline',selection===await frame.evaluate(()=>getSelection().toString()) &&
    await frame.evaluate(()=>document.querySelector('[id="reader:contents"] a').textContent)==='Updated harbor outline');
  await press(page,'#apply-update');await frame.waitForFunction(()=>document.querySelector('[id="reader:contents"] a').textContent==='Latest harbor outline');
  check('Apply replaces document and outline together',await frame.evaluate(()=>!getSelection().toString()&&document.querySelector('pre code').textContent.includes('depth = 43')));
  await press(page,'#raw-toggle');check('raw view retains exact latest bytes',await page.evaluate(()=>document.querySelector('#raw').textContent)===source);
  text(await capture('reader-raw'),/Latest harbor outline/i,crop({...await screenBox(page,'#raw'),h:220}));await press(page,'#raw-toggle');
  // Live refresh while keyboard focus is in the outline must retain it and its scroll position.
  await frameClick(summary);await tabTo(links);
  const focused=await frame.evaluate(()=>document.activeElement.getAttribute('href'));
  await press(page,'#pause'); // resume, then return to the outline with real input
  await frameClick(summary);key('Return');await tabTo(links);
  check('live reload setup has no text selection',await frame.evaluate(()=>!getSelection().toString()));
  source=source.replace('The log continues beyond this berth.','The live log continues beyond this berth.');await writeFile(f.file,source);
  await frame.waitForFunction(()=>document.querySelector('#document').textContent.includes('The live log continues'));
  check('live reload preserves focused outline entry and Technical profile',await frame.evaluate(href=>document.hasFocus()&&document.activeElement.getAttribute('href')===href,focused) && await page.evaluate(()=>document.querySelector('#profile').value)==='technical');
  await focusPaint('live-outline-focus',links);
  source=source.replace('### Latest harbor outline','### Renamed harbor outline');await writeFile(f.file,source);
  await frame.waitForFunction(()=>document.querySelector('[id="reader:contents"] a').textContent==='Renamed harbor outline');
  await focusPaint('removed-entry-summary-focus',summary);key('Escape');await press(page,'#pause');
  // No headings is explicit, not a stale outline; fences are not headings.
  source='Plain harbor text.\n\n- The berth has no heading.\n\n```md\n# This is code, not a heading\n```\n';await refresh();
  await frameClick(summary);const empty=await capture('no-headings');text(empty,/No headings in this document/i,crop(await box(toc+' nav')));
  check('heading-free document removes every old destination',await frame.evaluate(()=>!document.querySelector('[id="reader:contents"] a')));
  key('Escape');await press(page,'#close');
  check('Close clears the outline and its retained labels',await frame.evaluate(()=>document.querySelector('[id="reader:contents"]').hidden&&!document.querySelector('[id="reader:contents"] nav').textContent));
  check('TOC never creates a tab or a resource grant',JSON.stringify(await page.evaluate(async()=>(await chrome.tabs.query({})).map(t=>t.id).sort()))===JSON.stringify(originalTabs) && (await facts(page)).grants.length===0);
  page=local;await front(local);key('ctrl+r');await local.waitForFunction(()=>document.body.hidden);frame=await previewFrame();
  await keyboardOpen('preview-no-headings',true);
  check('heading-free preview has no stale entries',await frame.evaluate(()=>!document.querySelector('[id="reader:contents"] a')));
  check('local TOC suite makes no fixture network requests',f.requests.length===0,f.requests);
}
