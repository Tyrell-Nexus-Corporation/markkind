// Section V.4: input on Xvfb, assertions on the painted reader and the bytes it acquired.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { actionReader, fileAccess } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { publicReadmeURL } from './fixtures.mjs';

const facts = page => page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent));
const raw = page => page.evaluate(() => document.querySelector('#raw').textContent);
const rendered = page => page.waitForFunction(() => document.querySelector('#status')?.textContent === 'Rendered');
const hasHost = (page,url) => page.evaluate(origin => chrome.permissions.contains({origins:[origin]}), `${url.protocol}//${url.hostname}/*`);
const hash = value => createHash('sha256').update(value).digest('hex');

// DOM geometry only locates the control or crops the root PNG. It never activates a control.
async function box(page, selector, reveal = false) {
  return page.evaluate((sel,reveal) => {
    const el = document.querySelector(sel); if (!el) throw new Error(`No ${sel}`);
    let r = el.getBoundingClientRect();
    if (reveal && (r.top < 0 || r.bottom > innerHeight)) {
      el.scrollIntoView({block:'center',behavior:'instant'}); r = el.getBoundingClientRect();
    }
    const dx = window.mozInnerScreenX ?? screenX, dy = window.mozInnerScreenY ?? screenY + outerHeight - innerHeight;
    const cx = r.x+r.width/2, cy = r.y+r.height/2;
    return {x:dx+r.x,y:dy+r.y,w:r.width,h:r.height,top:dy,bottom:dy+innerHeight,right:dx+innerWidth,
      target:el.contains(document.elementFromPoint(cx,cy)),scale:devicePixelRatio};
  },selector,reveal);
}
function crop(b, maxHeight = 1200) {
  const x=Math.max(0,Math.floor(b.x)), y=Math.max(0,b.top,Math.floor(b.y));
  const w=Math.min(1400,b.right,Math.ceil(b.x+b.w))-x, h=Math.min(1200,b.bottom,Math.ceil(b.y+b.h),y+maxHeight)-y;
  assert.ok(b.scale===1 && w>0 && h>0, `Not visible at 1:1: ${JSON.stringify(b)}`);
  return `${w}x${h}+${x}+${y}`;
}
function markerPixels(shot, region) {
  const pixels=execFileSync('magick',[shot,'-crop',region,'+repage','-alpha','off','-depth','8','rgb:-'],{maxBuffer:6000000});
  let n=0; for (let i=0;i<pixels.length;i+=3) if (pixels[i]===0 && pixels[i+1]===150 && pixels[i+2]===220) n++;
  return n;
}

export async function readerVisual({name,s,f,report,live}, {capture,check,text,hit,input,key,click}) {
  const chrome = name==='chrome', page=s.page;
  const url=new URL(live ? publicReadmeURL : f.base+'/doc.md');
  const source=await s.browser.newPage();
  const panel='#resource-panel > summary';
  const front=async tab => { if (chrome) await tab.bringToFront(); else await tab.focus(); await preparePermission(s,name); };
  const press=async (tab,selector) => {
    const b=await box(tab,selector,true); assert.ok(b.target && b.scale===1,`Cannot click ${selector}: ${JSON.stringify(b)}`);
    click(b.x+b.w/2,b.y+b.h/2);
  };
  const top=async tab => { key('ctrl+Home'); await tab.waitForFunction(()=>scrollY===0,{timeout:2200,polling:30}); };
  const see=async (shot,tab,selector,pattern,psm=11) => text(shot,pattern,crop(await box(tab,selector)),psm);
  const readScreen=async (tab,label,heading) => {
    await top(tab); const shot=await capture(label);
    await see(shot,tab,'#status',/^Rendered[.!]?$/i,7);
    const b=await box(tab,'#renderer'), frame=await tab.renderer();
    const title=await frame.evaluate(()=>{const node=document.querySelector('#document h1'); if (!node) return null; const r=node.getBoundingClientRect(); return {value:node.textContent,x:r.x,y:r.y,w:r.width,h:r.height};});
    check(label+' rendered heading',!!title && heading.test(title.value),title);
    text(shot,heading,crop({...b,x:b.x+title.x,y:b.y+title.y,w:title.w,h:title.h}),7); return shot;
  };
  async function prompt(tab,host,allow,label) {
    const shot=await capture(label+'-prompt');
    const region=chrome?'475x220+293+90':'510x230+735+82';
    text(shot,/permissions/i,region,11);
    text(shot,new RegExp(host.hostname.replaceAll('.','\\.'),'i'),region,11);
    if (chrome) { if(allow) key('Tab'); key('Return'); }
    else {
      const driver=tab.driver; await driver.setContext('chrome');
      try {
        const point=await driver.executeScript(`const el=document.querySelector('#addon-webext-permissions-notification .popup-notification-${allow?'primary':'secondary'}-button'); const r=el.getBoundingClientRect(); if (!r.width || !r.height) throw Error('No visible consent button'); return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`);
        click(...point);
      } finally { await driver.setContext('content'); }
    }
    await tab.waitForFunction((pattern,value)=>chrome.permissions.contains({origins:[pattern]}).then(granted=>granted===value),{},`${host.protocol}//${host.hostname}/*`,allow);
    check(label+' browser host permission',await hasHost(tab,host)===allow,{host:host.hostname,allowed:allow});
  }
  async function toolbar(tab,label) {
    const reader=await actionReader(s,name,tab,undefined,async()=>{
      await front(tab); click(chrome?946:1217,chrome?70:66);
      const menu=await capture(label+'-menu'); const area=chrome?[405,310,625,92]:[440,280,825,88];
      hit(menu,/^Markkind$/i,...area,11);
    });
    await rendered(reader); await front(reader); return reader;
  }
  async function refresh(tab,label,expected,heading) {
    const before=await facts(tab); await press(tab,'#refresh');
    await tab.waitForFunction(rev=>document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.revision>rev,{},before.stamp.revision);
    const after=await facts(tab);
    check(label+' recaptured the complete source in the same tab and document',await raw(tab)===expected && after.stamp.session===before.stamp.session && after.source.tabId===before.source.tabId && after.source.navigation===before.source.navigation && after.source.url===before.source.url && after.stamp.job>before.stamp.job,{before:before.stamp,after:after.stamp});
    return readScreen(tab,label,heading);
  }
  async function closeDocument(tab,label) {
    await press(tab,'#close'); await tab.waitForFunction(()=>document.querySelector('#status').textContent==='Document closed. Session grants cleared.');
    const frame=await tab.renderer(); await frame.waitForFunction(()=>!document.querySelector('#document img, #document h1') && document.querySelector('#document').textContent.includes('Document stopped'));
    const state=await facts(tab); check(label+' cleared source, text, resources and grants',!state.source && !state.grants.length && !await raw(tab) && await tab.evaluate(()=>!document.querySelector('#resources').childElementCount));
    await top(tab); const shot=await capture(label);
    await see(shot,tab,'#status',/Document closed\. Session grants cleared/i,7);
    await see(shot,tab,'#renderer',/Document stopped\. Resource handles removed/i);
  }

  const art='/signal.png?panel=east', otherArt='/signal.png?panel=west';
  if (!live) {
    report.requests=f.requests;
    f.setContent(()=>`# Harbor signals\n\n![East signal](${art})\n\n![West signal](${otherArt})\n\n![Offshore signal](${f.other}/cross.png)\n\n![Private signal](/denied.png)\n`);
    await source.goto(f.base+'/login');
  }
  await source.goto(url.href); await front(source);
  const original=await source.evaluate(()=>document.body.textContent);
  check('browser displayed the expected raw source at its exact URL',await source.evaluate(()=>location.href)===url.href && (live ? original.length>100 && /\bmarked\b/i.test(original) : original===f.content()));
  report.source={url:url.href,characters:original.length,sha256:hash(original)};
  const native=await capture('source-native');
  text(native,live?/marked/i:/#\s*Harbor signals/i,chrome?'1000x450+10+148':'1200x460+0+85',6);
  await front(page); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sandbox ready');
  await press(page,'#advanced > summary'); await press(page,'#source');
  input('type','--clearmodifiers','--delay','4','--',url.href);
  check('source host not pregranted',!await hasHost(page,url));
  const entry=await capture('before-host-consent'); await see(entry,page,'#open',/Open source tab/i,7);
  const heading=live?/\bMarked\b/i:/Harbor signals/i;
  if (!live) {
    await press(page,'#open'); await prompt(page,url,false,'source-deny');
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('No source acquired'));
    await top(page); const denied=await capture('source-denied');
    await see(denied,page,'#status',/permission denied\. No source acquired/i,7);
    const state=await facts(page); check('denied host acquired no text, grant or resource',!await raw(page) && !state.source && !state.grants.length && f.requests.filter(r=>r.path==='/doc.md').length===1 && !f.requests.some(r=>r.path.includes('.png')));
  }
  await press(page,'#open'); await prompt(page,url,true,'source-allow'); await rendered(page);
  await press(page,'#advanced > summary'); await top(page);
  const allowed=await readScreen(page,'source-allowed',heading);
  check('host Allow acquired exactly the browser-decoded text',await raw(page)===original && (await facts(page)).source.url===url.href);

  if (live) {
    const reader=await toolbar(source,'public-action');
    check('real toolbar action opened a second reader with the complete README',await raw(reader)===original && (await facts(reader)).source.url===url.href);
    await readScreen(reader,'public-toolbar-reader',heading); await refresh(reader,'public-refreshed',original,heading);
    const frame=await reader.renderer();
    check('public README is rendered with external images still blocked',await frame.evaluate(()=>document.querySelector('#document').textContent.length>100 && !!document.querySelector('.resource-note') && !document.querySelector('img[src]')));
    const remoteTimings=()=>performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).map(e=>e.name);
    const resourceTimings=[...await page.evaluate(remoteTimings),...await (await page.renderer()).evaluate(remoteTimings),...await reader.evaluate(remoteTimings),...await frame.evaluate(remoteTimings)];
    const nav=await source.evaluate(()=>performance.getEntriesByType('navigation').map(e=>({url:e.name,type:e.type,status:e.responseStatus})));
    check('source navigation and both readers’ resource timings',nav.length===1 && nav[0].url===url.href && nav[0].type==='navigate' && resourceTimings.length===0,{nav,readerHTTPResourceTimings:resourceTimings});
    await front(reader); await closeDocument(reader,'public-closed'); return;
  }

  const frame=await page.renderer(), assets=()=>f.requests.filter(r=>r.path.includes('.png'));
  const marker=async (shot,want) => { const region=crop(await box(page,'#renderer')); const painted=markerPixels(shot,region); check(shot.split('/').pop()+' painted marker pixel count',painted===want,{region,painted}); };
  const row=suffix=>`#resources button[data-url$=${JSON.stringify(suffix)}]`;
  const refs=await facts(page); check('browser host access is not a resource grant',!refs.grants.length && !assets().length);
  await see(allowed,page,'#renderer',/Image blocked: East signal/i); await marker(allowed,0);
  await press(page,panel); await box(page,row(art),true); const offers=await capture('resources-before');
  await see(offers,page,row(art),/Approve exact resource/i,7);
  await press(page,row('/cross.png')); await prompt(page,new URL(f.other),false,'resource-deny');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Resource remains blocked'));
  await top(page); const refused=await capture('resource-denied'); await see(refused,page,'#status',/permission denied\. Resource remains blocked/i,7);
  check('refusing the requested resource sent no PNG request and granted no URL',!assets().length && !(await facts(page)).grants.length && !await frame.evaluate(()=>!!document.querySelector('img[src]')));
  await press(page,row('/denied.png')); await page.waitForFunction(()=>/Error/.test(document.querySelector('#status').textContent));
  await top(page); const unauthorized=await capture('resource-server-refused');
  check('server refusal did not grant a resource or retry with credentials',assets().length===1 && assets()[0].path==='/denied.png' && !assets()[0].cookie && !assets()[0].authorization && !(await facts(page)).grants.length);
  const statusRegion=crop(await box(page,'#status'));
  const siblingRow=`#resources p:has(button[data-url$=${JSON.stringify(otherArt)}])`;
  await box(page,siblingRow,true); const beforeDecision=await capture('exact-deny-offer');
  await see(beforeDecision,page,siblingRow,/Keep blocked/i);
  const decline=`${siblingRow} button[data-deny-url]`; await press(page,decline);
  const declined=await capture('exact-denied'); await see(declined,page,decline,/Kept blocked/i,7);
  check('declining the west URL did not remove host access, grant a URL or send a request',await hasHost(page,url) && !(await facts(page)).grants.length && assets().length===1);
  text(unauthorized,/HTTP 401.*remains blocked/i,statusRegion,7);
  await press(page,row(art)); await frame.waitForFunction(()=>document.querySelector('img[src]')?.naturalWidth===64); await rendered(page);
  await box(page,row(art),true); const loaded=await capture('resource-loaded'); await see(loaded,page,row(art),/Loaded/i,7);
  await press(page,panel); const approved=await readScreen(page,'resource-approved',heading); await marker(approved,64*32);
  await see(approved,page,'#renderer',/Image blocked: West signal/i);
  const granted=await facts(page); check('only the exact east URL was granted and displayed',JSON.stringify(granted.grants)===JSON.stringify([f.base+art]) && await frame.evaluate(()=>document.querySelectorAll('img[src]').length)===1);
  const refreshed=await refresh(page,'web-refreshed',original,heading); await marker(refreshed,64*32);
  await press(page,panel); await box(page,decline,true); await see(await capture('exact-denied-after-refresh'),page,decline,/Kept blocked/i,7);
  await press(page,'#revoke'); await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Resources revoked'));
  await press(page,panel); await top(page); const revoked=await capture('resources-revoked');
  await see(revoked,page,'#status',/Resources revoked\. Previously saved copies cannot be recalled/i,7); await see(revoked,page,'#renderer',/Resource handles removed/i); await marker(revoked,0);
  const revokedState=await facts(page); check('revocation cleared every grant and displayed image',revokedState.stamp.generation>granted.stamp.generation && !revokedState.grants.length && !await frame.evaluate(()=>!!document.querySelector('img[src]')));
  const restored=await refresh(page,'refresh-after-revoke',original,heading); await marker(restored,0); await see(restored,page,'#renderer',/Image blocked: East signal/i);

  await frame.evaluate(()=>{
    const NativeWorker=Worker; window.visualTicks=0;
    window.Worker=class extends NativeWorker { constructor(...args) { super(...args); this.addEventListener('message',e=>{if(e.data.kind==='heartbeat') window.visualTicks++;}); } };
  });
  await page.evaluate(()=>document.querySelector('#cancel').addEventListener('click',e=>{window.visualCancel={trusted:e.isTrusted,status:document.querySelector('#status').textContent};},{capture:true,once:true}));
  await press(page,'#advanced > summary'); await press(page,'#debug > summary'); await box(page,'#stall',true);
  const job=await capture('before-long-job'); await see(job,page,'#stall',/Start pathological worker/i,7);
  await press(page,'#stall'); await frame.waitForFunction(()=>window.visualTicks>=3,{polling:25});
  await top(page); const running=await capture('worker-running'); const statusCrop=crop(await box(page,'#status'));
  await press(page,'#cancel'); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendering cancelled');
  await delay(120); const stopped=await frame.evaluate(()=>window.visualTicks); await delay(350); const later=await frame.evaluate(()=>window.visualTicks);
  const event=await page.evaluate(()=>window.visualCancel); check('trusted Cancel reached a running worker, then heartbeats stopped',event?.trusted && event.status==='Worker started' && stopped>=3 && stopped===later,{event,stopped,later,quietWindowMs:350});
  text(running,/Worker started/i,statusCrop,7); const cancelled=await capture('worker-cancelled'); await see(cancelled,page,'#status',/Rendering cancelled/i,7);
  await refresh(page,'worker-recovery',original,heading); await closeDocument(page,'web-closed');

  await fileAccess(s,name,true); // R2 exercises the browser switches. This scenario needs a live URL, not a picker.
  const local=await s.browser.newPage(); await local.goto(f.fileURL);
  await local.waitForFunction(()=>document.readyState==='complete' && document.body.hidden);
  const localReader=await toolbar(local,'local-action'); await readScreen(localReader,'local-before-save',/Local revision one/i);
  const old=await facts(localReader); check('bound to the actual local URL with live reload',old.source.url===f.fileURL && await raw(localReader)===f.localText);
  await press(localReader,'#pause');
  const paused=await capture('local-paused'); await see(paused,localReader,'#reload-status',/Live reload paused/i,7);
  const next=f.localText.replace('revision one','revision two'); await writeFile(f.file,next); await delay(1400);
  check('a save while paused did not advance the revision',await raw(localReader)===f.localText && (await facts(localReader)).stamp.revision===old.stamp.revision);
  await press(localReader,'#pause'); const localFrame=await localReader.renderer(); await localFrame.waitForFunction(()=>document.querySelector('h1')?.textContent==='Local revision two');
  const resumed=await readScreen(localReader,'local-resumed',/Local revision two/i); await see(resumed,localReader,'#reload-status',/Local live reload while visible/i,7);
  const latest=f.localText.replace('revision one','revision three'); await writeFile(f.file,latest);
  await localFrame.waitForFunction(()=>document.querySelector('h1')?.textContent==='Local revision three');
  await readScreen(localReader,'local-live-reloaded',/Local revision three/i);
  const updated=await facts(localReader); check('unprompted save updated this document without navigation or reselection',await raw(localReader)===latest && updated.source.tabId===old.source.tabId && updated.source.navigation===old.source.navigation && updated.stamp.session===old.stamp.session && updated.stamp.revision>old.stamp.revision && updated.sourceReadCount>old.sourceReadCount,{before:old.stamp,after:updated.stamp});
  await closeDocument(localReader,'local-closed'); await writeFile(f.file,f.localText); await delay(1400);
  check('a later save did not reopen the closed local document',!await raw(localReader) && !(await facts(localReader)).source && await localFrame.evaluate(()=>!document.querySelector('h1')));
  const gets=f.requests.filter(r=>r.path==='/doc.md'), imageRequests=assets();
  check('one signed-in source GET; exactly two anonymous PNG GETs, no other variant or denied host',gets.length===1 && gets[0].method==='GET' && gets[0].cookie && JSON.stringify(imageRequests.map(r=>r.path))===JSON.stringify(['/denied.png',art]) && imageRequests.every(r=>r.method==='GET' && r.host===url.host && !r.cookie && !r.authorization && r.referer===null),{sourceGets:gets.length,imageRequests});
}
