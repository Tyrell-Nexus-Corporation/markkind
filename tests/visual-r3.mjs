// Whole-display evidence from disposable profiles only. Never send input on a host display.
import assert from 'node:assert/strict';
import { execFileSync as exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join } from 'node:path';
import { launch } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { fixtures } from './fixtures.mjs';
import { screenBox, crop, center } from './r5a-display.mjs';
import { ocr, firstReading } from './ocr.mjs';
assert.equal(process.env.MARKKIND_VIRTUAL_DISPLAY,'1');
assert.match(exec('xdpyinfo',{encoding:'utf8'}),/dimensions:\s+1400x1200 pixels/);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const input = (...args) => exec('xdotool',args.map(String));
const key = k => input('key',k);
const click = (x,y) => input('mousemove',Math.round(x),Math.round(y),'click',1,'mousemove',1380,1180);
const names = process.argv.slice(2);
const r1 = names[0] === 'r1', r2 = names[0] === 'r2';
const readerFlows = names[0] === 'reader', live = names[0] === 'public';
const r4 = names[0] === 'r4-xy';
const r5a = names[0] === 'r5a';
const footnote = names[0] === 'r5b-footnote';
const alerts = names[0] === 'r5b-alerts';
const anchors = names[0] === 'r5b-heading-anchors';
const relative = names[0] === 'r5b-relative-links-assets';
const admonitions = ['r5c-admonitions','r5c-admonitions-candidate'].includes(names[0]);
const admonitionCandidate = names[0] === 'r5c-admonitions-candidate';
const compatibility = ['r5c-definition-compatibility','r5c-definition-compatibility-candidate'].includes(names[0]);
const definitions = compatibility || ['r5c-definition-lists','r5c-definition-lists-candidate'].includes(names[0]);
const definitionCandidate = ['r5c-definition-lists-candidate','r5c-definition-compatibility-candidate'].includes(names[0]);
const frontMatter = ['r5c-front-matter-baseline','r5c-front-matter','r5c-front-matter-candidate'].includes(names[0]);
const frontMatterBaseline = names[0] === 'r5c-front-matter-baseline';
const frontMatterCandidate = names[0] === 'r5c-front-matter-candidate';
const highlighting = names[0] === 'r5c-syntax-highlighting';
const contents = names[0] === 'r5c-table-of-contents';
const geojson = names[0] === 'r5d-geojson';
const topojson = names[0] === 'r5d-topojson';
const stl = names[0] === 'r5e-ascii-stl';
const d2 = names[0] === 'd2';
const mermaidQualification = names[0] === 'mermaid-qualification';
let resultRoot='test-results/visual';
if (r4) {
  names.shift();
  const {buildStableXYCandidate}=await import('./r4-xy-candidate.mjs');
  resultRoot=await buildStableXYCandidate(names.shift());
  process.chdir(resultRoot); // launch() installs this run's candidate, never the regular dist/.
}
if (admonitionCandidate || definitionCandidate || frontMatterCandidate) {
  const {buildAdmonitionsCandidate}=await import('./r5c-admonitions-candidate.mjs');
  resultRoot=await buildAdmonitionsCandidate(frontMatterCandidate ? 'front-matter' : definitionCandidate ? 'definition-lists' : 'admonitions');
  process.chdir(resultRoot);
}
if (r1 || r2) {
  assert.ok(process.env.MARKKIND_PICKER_HOME && process.env.HOME === process.env.MARKKIND_PICKER_HOME,'Use the private chooser runner');
}
if (r1 || r2 || readerFlows || live || r5a || footnote || alerts || anchors || relative || admonitions || definitions || frontMatter || highlighting || contents || geojson || topojson || stl || d2 || mermaidQualification) names.shift();
await mkdir(resultRoot,{recursive:true});
for (const name of names.length ? names : ['chrome','firefox']) {
  assert.ok(['chrome','firefox'].includes(name));
  const definitionSuite = compatibility ? 'R5c-definition-compatibility' : 'R5c-definition-lists';
  const suite = d2 ? 'D2' : mermaidQualification ? 'Mermaid-qualification' : stl ? 'R5e-ascii-stl' : topojson ? 'R5d-topojson' : geojson ? 'R5d-geojson' : contents ? 'R5c-table-of-contents' : highlighting ? 'R5c-syntax-highlighting' : frontMatter ? 'R5c-front-matter'+(frontMatterBaseline ? '-baseline' : frontMatterCandidate ? '-candidate' : '') : definitions ? definitionSuite+(definitionCandidate ? '-candidate' : '') : admonitions ? (admonitionCandidate ? 'R5c-admonitions-candidate' : 'R5c-admonitions') : r4 ? 'R4-XY' : relative ? 'R5b-relative-links-assets' : anchors ? 'R5b-heading-anchors' : alerts ? 'R5b-alerts' : footnote ? 'R5b-footnote' : r5a ? 'R5a' : r1 ? 'R1' : r2 ? 'R2' : readerFlows ? 'reader' : live ? 'public' : 'R3';
  const dir = await mkdtemp(`${resultRoot}/${suite==='R3'||r4?'':suite.toLowerCase()+'-'}${name}-`), f = await fixtures({
    secure: readerFlows || relative || admonitions || definitions || frontMatter || anchors || alerts || footnote,
    ...(readerFlows || relative || admonitions || definitions || frontMatter ? {imageWidth:64,imageHeight:32} : {})
  });
  const report = {name,suite,captures:[],assertions:[]}; let s;
  function check(label, pass, detail) { report.assertions.push({label,pass,detail}); assert.ok(pass,label+' '+JSON.stringify(detail)); }
  async function capture(label) {
    await delay(350); const file=`${label}.png`, path=`${dir}/${file}`;
    assert.ok(!report.captures.some(c=>c.file===file),'Capture label must be unique: '+file);
    exec('import',['-window','root','png:'+path]);
    const bytes=await readFile(path);
    assert.ok(bytes.subarray(0,8).equals(Buffer.from('\x89PNG\r\n\x1a\n','latin1')),'Capture is not PNG');
    assert.equal(bytes.readUInt32BE(16),1400);assert.equal(bytes.readUInt32BE(20),1200);
    report.captures.push({file,sha256:sha(bytes)}); return path;
  }
  // Wait for text to reach the display. The caller's capture and check still decide.
  async function painted(re, timeout=8000) {
    const file=join(dir,'waiting.png'), end=Date.now()+timeout;
    do { exec('import',['-window','root','png:'+file]); if(re.test(words(file)))break; await delay(150); } while(Date.now()<end);
    await rm(file,{force:true});
  }
  function words(path, crop='1280x400+0+88', psm=6, filters=[], scale) { return ocr(path,crop,{psm,filters,scale}).replace(/\s+/g,' ').trim(); }
  function text(path,re,crop,psm,filters=[]) {
    const r=firstReading(scale=>words(path,crop,psm,filters,scale),seen=>re.test(seen));
    check(`${path.split('/').pop()} shows ${re}`,r.pass,r.readings.length===1?r.seen:r.readings);
  }
  function wordBox(path,re,w=1280,h=400,x=0,y=88,psm=6) {
    const find=rows=>rows.find(r=>re.test((r[11]??'').trim()));
    const r=firstReading(scale=>ocr(path,`${w}x${h}+${x}+${y}`,{psm,scale,tsv:true}).split('\n').map(l=>l.split('\t')),find);
    assert.ok(r.pass,`Missing ${re} in ${r.seen.map(r=>r[11]).join(' ')}`);
    const b=find(r.seen),k=r.scale/100; return {x:x+b[6]/k,y:y+b[7]/k,width:b[8]/k,height:b[9]/k};
  }
  function point(...args) { const b=wordBox(...args); return [b.x+b.width/2,b.y+b.height/2]; }
  function hit(...args) { click(...point(...args)); }
  try {
    const identity=JSON.parse(await readFile(`dist/${name}-identity.json`)); report.packageSHA256=sha(await readFile(identity.archive)); assert.equal(report.packageSHA256,identity.sha256);
    for (const [file,hash] of Object.entries(identity.files)) assert.equal(sha(await readFile(`dist/${name}/${file}`)),hash);
    const downloadDir = r2 ? join(dirname(f.file),'downloads') : undefined;
    if (downloadDir) await mkdir(downloadDir);
    s=await launch(name,{downloadDir,nativeViewport:true,fixtureHome:f.home}); report.version=await s.browser.version();
    if (d2) {
      report.identity=identity;
      const {d2Visual}=await import('./visual-d2.mjs');
      await d2Visual({name,s,f,report},{capture,check,click,key,text,hit});
      report.passed=true; continue;
    }
    if (mermaidQualification) {
      report.identity=identity;
      const {mermaidQualificationVisual}=await import('./visual-mermaid-qualification.mjs');
      await mermaidQualificationVisual({name,s,f,report},{capture,check,click,key,text,words,input});
      report.passed=true; continue;
    }
    if (stl) {
      report.identity=identity;
      const {stlVisual}=await import('./visual-r5e-ascii-stl.mjs');
      await stlVisual({name,s,f,report},{capture,check,click,key,text,input});
      report.passed=true; continue;
    }
    if (topojson) {
      report.identity=identity;
      const {topoJSONVisual}=await import('./visual-r5d-topojson.mjs');
      await topoJSONVisual({name,s,f,report},{capture,check,click,key,text,input});
      report.passed=true; continue;
    }
    if (geojson) {
      report.identity=identity;
      const {geoJSONVisual}=await import('./visual-r5d-geojson.mjs');
      await geoJSONVisual({name,s,f,report},{capture,check,click,key,text,input});
      report.passed=true; continue;
    }
    if (contents) {
      report.identity=identity;
      const {tableOfContentsVisual}=await import('./visual-r5c-table-of-contents.mjs');
      await tableOfContentsVisual({name,s,f,report},{capture,check,click,key,text,input});
      report.passed=true; continue;
    }
    if (highlighting) {
      report.identity=identity;
      const {highlightingVisual}=await import('./visual-r5c-syntax-highlighting.mjs');
      await highlightingVisual({name,s,f,report},{capture,check,click,key,text,input});
      report.passed=true; continue;
    }
    if (frontMatter) {
      report.identity=identity;
      const {frontMatterVisual}=await import('./visual-r5c-front-matter.mjs');
      await frontMatterVisual({name,s,f,report,baseline:frontMatterBaseline,candidate:frontMatterCandidate},{capture,check,click,key,text,wordBox,input});
      report.passed=true; continue;
    }
    if (definitions) {
      report.identity=identity;
      const run = compatibility ? (await import('./visual-r5c-definition-compatibility.mjs')).definitionCompatibilityVisual :
        (await import('./visual-r5c-definition-lists.mjs')).definitionListsVisual;
      await run({name,s,f,report,candidate:definitionCandidate},{capture,check,click,key,text,wordBox});
      report.passed=true; continue;
    }
    if (admonitions) {
      report.identity=identity;
      const {admonitionsVisual}=await import('./visual-r5c-admonitions.mjs');
      await admonitionsVisual({name,s,f,report,candidate:admonitionCandidate},{capture,check,click,key,text});
      report.passed=true; continue;
    }
    if (relative) {
      report.identity=identity;
      const {relativeLinksAssetsVisual}=await import('./visual-r5b-relative-links-assets.mjs');
      await relativeLinksAssetsVisual({name,s,f,report},{capture,check,click,key,text,words});
      report.passed=true; continue;
    }
    if (anchors) {
      report.identity=identity;
      const {headingAnchorsVisual}=await import('./visual-r5b-heading-anchors.mjs');
      await headingAnchorsVisual({name,s,f,report},{capture,check,click,key,words,text});
      report.passed=true; continue;
    }
    if (alerts) {
      report.identity=identity;
      const {alertsVisual}=await import('./visual-r5b-alerts.mjs');
      await alertsVisual({name,s,f,report},{capture,check,click,key,text,words,wordBox});
      report.passed=true; continue;
    }
    if (footnote) {
      report.identity=identity;
      const {footnoteVisual}=await import('./visual-r5b-footnote.mjs');
      await footnoteVisual({name,s,f,report},{capture,check,text,click,key});
      report.passed=true; continue;
    }
    if (r5a) {
      const {profileVisual}=await import('./visual-r5a.mjs');
      await profileVisual({name,s,f,report},{capture,check,text,wordBox,click,key});
      const {linkVisual}=await import('./visual-r5a-links.mjs');
      const {differenceVisual}=await import('./visual-r5a-differences.mjs');
      const errors=[];
      for(const test of [linkVisual,differenceVisual]) {
        try { await test({name,s,f,report},{capture,check,text,click,key}); }
        catch(error) { errors.push(String(error)); }
      }
      if(errors.length) throw Error(errors.join('\n'));
      report.passed=true; continue;
    }
    if (r4) {
      const {stableXYVisual}=await import('./visual-r4-xy.mjs');
      await stableXYVisual({name,s,f,report},{capture,check,text,click,key});
      report.passed=false; process.exitCode ||= 2; // Reproduced dependency blocker, not a chart pass or harness failure.
      continue;
    }
    if (readerFlows || live) {
      const { readerVisual } = await import('./visual-reader.mjs');
      await readerVisual({name,s,f,report,live}, {capture,check,text,words,hit,input,key,click});
      report.passed=true;
      continue;
    }
    if (r1) {
      const { readingVisual } = await import('./visual-r1.mjs');
      await readingVisual({name,s,report}, {capture,check,text,words,hit,input,key,click});
      report.passed=true;
      continue;
    }
    if (r2) {
      const { localVisual } = await import('./visual-r2.mjs');
      await localVisual({name,s,f,downloadDir,report}, {capture,check,text,words,wordBox,point,hit,input,key,click});
      report.passed=true;
      continue;
    }
    const page=await s.browser.newPage();
    const rawButton = async shot => {
      const box=await screenBox(page,'#markkind-preview > header > button');
      const lightInk=await page.evaluate(()=>getComputedStyle(document.querySelector('#markkind-preview > header > button')).color.match(/\d+/g).slice(0,3).map(Number).reduce((a,b)=>a+b,0)>384);
      text(shot,/Show raw file/i,crop(box),7,lightInk?['-negate']:[]);
      return box;
    };
    const go=async url=>{await page.goto(url); if(name==='chrome') await page.bringToFront(); else await page.focus(); await preparePermission(s,name);};
    const tabIds=()=>s.page.evaluate(async()=>(await chrome.tabs.query({})).map(t=>t.id).sort());
    const tabs=await tabIds(); const url=f.base+'/raw/README'; await go(url); const raw=await page.evaluate(()=>document.body.textContent);
    const native=await capture('readme-native'); key('alt+shift+m'); await page.waitForFunction(()=>document.body.hidden,{timeout:10000,polling:50});
    const preview=await capture('readme-preview'); const body='1280x400+0+88'; text(preview,/Trail notes/i,body); const rawBox=await rawButton(preview);
    assert.deepEqual(await tabIds(),tabs); if(name==='firefox') await page.focus();
    for(const shot of [native,preview]) text(shot,new RegExp(new URL(url).host.replaceAll('.','\\.')+'/raw/README','i'),'1100x46+50+40');
    // OCR verifies the exact visible control before a native pointer click at its measured box.
    center(rawBox,click); await page.waitForFunction(()=>!document.body.hidden,{timeout:3000});
    const restored=await capture('readme-restored'); text(restored,/map\.png/i); check('complete raw snapshot restored at the same URL',await page.evaluate(()=>document.body.textContent)===raw && await page.evaluate(()=>location.href)===url);
    check('one source GET and no image request',f.requests.filter(r=>r.path==='/raw/README'&&r.method==='GET').length===1 && !f.requests.some(r=>r.path.endsWith('.png')));
    const pinned=()=>s.page.evaluate(async()=> (await chrome.action.getUserSettings()).isOnToolbar);
    report.initialPinned=await pinned(); await go(f.base+'/locked.md');
    const menu=()=>click(name==='chrome'?946:1217,name==='chrome'?70:66);
    const togglePin=async label=>{
      menu(); const shot=await capture(label+'-menu');
      if(name==='chrome'){text(shot,/Markkind/i,'320x220+640+92'); click(876,237); key('Escape');}
      else {text(shot,/Markkind/i,'390x150+845+90'); click(1205,161); const sub=await capture(label+'-options'); hit(sub,/^Pin$/i,550,400,735,80);}
      await delay(300); key('Escape');
    };
    if(report.initialPinned) await togglePin('unpin');
    check('unpinned toolbar',await pinned()===false); await go(f.base+'/locked.md');
    await capture('unpinned-before'); key('alt+shift+m');
    await page.waitForFunction(()=>document.querySelector('#markkind-fallback-hint'),{timeout:9000});
    const failed=await capture('unpinned-offer'); text(failed,/separate reader/i,body); text(failed,/Raw text/i);
    await togglePin('pin'); check('pinned toolbar',await pinned()===true); await go(f.base+'/locked.md');
    const baseline=await capture('pinned-clear'); key('alt+shift+m'); await delay(5600); const badge=await capture('pinned-offer');
    const chrome=name==='chrome'; const icon=()=>click(chrome?910:1217,chrome?70:66);
    key('ctrl+r'); await delay(750); const cleared=await capture('pinned-reloaded');
    // At this fixed display scale the glyph is a contrasting stem, gap and dot.
    const glyph=shot=>exec('magick',[shot,'-crop',chrome?'1x9+917+75':'32x24+1204+47','+repage','-depth','8','rgb:-']);
    const ink=shot=>Array.from(glyph(shot)).filter((_,i)=>i%3===1);
    const firefoxStem=shot=>{
      const pixels=glyph(shot),green=(x,y)=>pixels[(y*32+x)*3+1];
      for(let y=0;y<17;y++)for(let x=2;x<30;x++){
        const bar=Array.from({length:8},(_,i)=>green(x,y+i));
        const redSide=[x-2,x+2].every(xx=>pixels[(y*32+xx)*3]>100&&green(xx,y)<60);
        if(redSide&&bar[0]>170&&bar[4]>145&&bar[6]<110&&bar[7]>170)return {x:1204+x,y:47+y,bar};
      }return null;
    };
    const chromeStem=bar=>(bar[1]<60&&bar[4]<60&&bar[6]>120&&bar[8]<80)||(bar[1]>170&&bar[4]>145&&bar[6]<120&&bar[8]>170);
    const bar=chrome?ink(badge):firefoxStem(badge); check('pinned ! stem, gap and dot',chrome ? chromeStem(bar) : !!bar,bar);
    check('unbadged controls cannot satisfy the exclamation pixel test',chrome?!chromeStem(ink(baseline))&&!chromeStem(ink(cleared)):!firefoxStem(baseline)&&!firefoxStem(cleared));
    check('reload restores unbadged icon',glyph(cleared).equals(glyph(baseline))&&!glyph(cleared).equals(glyph(badge))); text(cleared,/Raw text/i);
    key('alt+shift+m'); await delay(5600); icon(); const popup=await capture('fallback-popup'); text(popup,/preview unavailable/i,chrome?body:'360x150+870+85');
    if(chrome) hit(popup,/^Open$/i,330,88,590,145); else hit(popup,/^Open$/i,360,150,870,85);
    await painted(/Rendered/i); const reader=await capture('fallback-reader'); text(reader,/Restricted/i,chrome?'950x250+24+475':'950x340+24+335'); text(reader,/Rendered/i); key('ctrl+w');
    const settings=s.page;
    async function front(tab){if(chrome) await tab.bringToFront(); else await tab.focus(); await preparePermission(s,name);}
    await front(settings); let shot=await capture('settings-before'); hit(shot,/^Web$/i); shot=await capture('settings-open'); text(shot,/Site origin/i,'1000x550+10+200');
    // Content origins in these two fixed X11 test windows, including browser chrome.
    const control=async selector=>{
      const r=await settings.evaluate(sel=>{const r=document.querySelector(sel).getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2];},selector);
      click(r[0]+(chrome?10:0),r[1]+(chrome?148:85));
    };
    await control('#preview-site'); input('type',f.base);
    const settingsCrop='1000x660+15+180';
    async function request(selector,label,allow){
      await control(selector); const prompt=await capture(label+'-prompt');
      if(chrome) {text(prompt,label.startsWith('all')?/all websites/i:/127\.0\.0\.1/,'420x190+317+100'); if(allow) key('Tab');key('Return');}
      else {text(prompt,/New permissions/i,'470x230+760+83'); const driver=settings.driver; await driver.setContext('chrome');
        try { const point=await driver.executeScript(`const b=document.querySelector('#addon-webext-permissions-notification .popup-notification-${allow?'primary':'secondary'}-button'); const r=b.getBoundingClientRect(); return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`); click(...point); } finally {await driver.setContext('content');}}
      shot=await capture(label+'-result'); text(shot,allow?/Enabled\. Click Markkind/i:/denied/i,settingsCrop);
    }
    await request('#preview-add','site-deny',false); await request('#preview-add','site-allow',true);
    async function toolbarPreview(url,label,heading){await go(url); const raw=await capture(label+'-native'); check(label+' stays native on navigation',!words(raw).includes('Show raw file') && !await page.evaluate(()=>document.body.hidden)); icon(); await page.waitForFunction(()=>document.body.hidden); const painted=await capture(label+'-preview'); await rawButton(painted); text(painted,heading);}
    await toolbarPreview(f.base+'/latin.md','site-latin',/Café/u);
    await go(f.other+'/raw/README'); await capture('unrelated-before'); icon(); await painted(/Rendered/i); shot=await capture('unrelated-reader'); text(shot,/Rendered/i); text(shot,/Trail notes/i,chrome?'950x250+24+475':'950x340+24+335',11); key('ctrl+w');
    await toolbarPreview(f.base+'/latin.md','before-removal',/Café/u); await front(settings); await control('#preview-sites button'); shot=await capture('site-removed'); text(shot,/Site rule removed/i,settingsCrop); await front(page); await page.waitForFunction(()=>!document.body.hidden); text(await capture('removed-native'),/#\s*Caf/i);
    await front(settings); await request('#preview-all','all-deny',false); await request('#preview-all','all-allow',true);
    await toolbarPreview(f.other+'/raw/README','all-unrelated',/Trail notes/i); await go(f.base+'/login'); await toolbarPreview(f.base+'/doc.md','signed-in',/Authenticated synthetic document/i);
    await go(f.base+'/logout'); await capture('logout-before'); icon(); text(await capture('logout-after'),/Sign in again/i); await go(f.base+'/doc.md'); text(await capture('signed-out'),/No synthetic session/i);
    check('no authentication replay or image requests',JSON.stringify(f.requests.filter(r=>r.path==='/doc.md').map(r=>[r.method,r.cookie]))==='[["GET",true],["GET",false]]' && !f.requests.some(r=>r.path.includes('.png')));
    await toolbarPreview(f.other+'/latin.md','before-all-off',/Café/u); await front(settings); await control('#preview-all-off'); text(await capture('all-off'),/All-sites preview is off/i,settingsCrop); await front(page); await page.waitForFunction(()=>!document.body.hidden); text(await capture('all-off-native'),/#\s*Caf/i);
    await front(settings); await control('#preview-add'); if(!chrome){await delay(500); const again=await capture('site-restore'); if(/New permissions/i.test(words(again,'470x230+760+83'))) hit(again,/^Allow$/i,430,90,800,200);}
    await settings.waitForFunction(()=>!!document.querySelector('#preview-sites button'));
    await toolbarPreview(f.base+'/latin.md','before-browser-revoke',/Café/u);
    const manage=await s.browser.newPage(); await manage.goto(chrome?'chrome://extensions/?id='+s.id:'about:addons'); await front(manage);
    if(!chrome){await manage.click('#category-extension'); await manage.click(`addon-card[addon-id="${s.id}"] .addon-name-link`); await manage.click('#details-deck-button-permissions');}
    const access=await capture('browser-access-before');
    if(chrome){text(access,/On all sites/i,'250x65+780+705'); click(932,736);key('Home');key('Return');}
    else {text(access,/127\.0\.0\.1/,'430x40+315+419');click(344,440);}
    const revoked=await capture('browser-access-revoked'); if(chrome) text(revoked,/Automatically allow access on the following sites/i,'800x180+240+685');
    await front(settings); check('site rule forgotten on browser revocation',await settings.evaluate(()=>!document.querySelector('#preview-sites button')));
    await front(page); await page.waitForFunction(()=>!document.body.hidden); text(await capture('browser-revoked-native'),/#\s*Caf/i);
  } catch(e) {
    report.error=String(e); report.passed=false; process.exitCode=1; console.error(name,e);
    if (frontMatter && s) try { key('Escape'); } catch { /* Close a test-owned chooser before browser shutdown. */ }
    if(s) try { await capture('failure'); } catch(error) { report.failureCaptureError=String(error); }
  } finally {
    // Preserve the result even if native-dialog/browser shutdown stalls.
    await writeFile(`${dir}/report.json`,JSON.stringify(report,null,2)+'\n');
    // A lost display or driver must not discard captures already made or the original failure.
    for(const close of [()=>s?.browser.close(),()=>f.close()]) try { await close(); } catch(error) {
      (report.cleanupErrors??=[]).push(String(error)); report.error??=String(error); report.passed=false; process.exitCode=1;
    }
    await writeFile(`${dir}/report.json`,JSON.stringify(report,null,2)+'\n'); console.log(dir,report.error??report.chartGate??'passed');
  }
}
