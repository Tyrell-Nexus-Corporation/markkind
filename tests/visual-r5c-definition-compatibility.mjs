// Installed continuation syntax with identical-source controls and real exact-resource consent.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual as equal } from 'node:util';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const source = await readFile(new URL('./fixtures/r5c-definition-compatibility.md',import.meta.url),'utf8');
const terms = ['Harbor','Sounding','Mooring','Signal','Watch','Sheltered berth','Fender','Interval [0, 1)','Pennant'];
export async function definitionCompatibilityVisual({name,s,f,report,candidate},ui) {
  const {capture,check,click,key,text,wordBox} = ui;
  report.packageRole = candidate ? 'local definition compatibility candidate' : 'normal reader';
  report.fixture = {path:'tests/fixtures/r5c-definition-compatibility.md',sha256:createHash('sha256').update(source).digest('hex')};
  report.fixtureRequests = f.requests;
  f.setContent(() => source);
  const tab = await s.browser.newPage();
  await tab.goto(f.base+'/login'); await tab.goto(f.base+'/doc.md');
  const front = async page => { if (name === 'chrome') await page.bringToFront(); else await page.focus(); await preparePermission(s,name); };
  const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
  await front(page);
  const frame = await page.renderer();
  const options = await page.evaluate(() => [...document.querySelector('#profile').options].map(o => ({label:o.label,value:o.value,disabled:o.disabled})));
  check('trusted Technical admission matches the installed package role',options.length === 3 && !options[2].disabled && options[2].value === 'technical' &&
    (candidate ? /definition lists candidate/i.test(options[2].label) : options[2].label === 'Technical (partial)'),options);
  center(await screenBox(page,'#profile'),click); text(await capture('profile-menu'),candidate ? /Technical.*definition lists candidate/i : /Technical.*partial/i); key('Escape');
  async function select(profile) {
    await page.evaluate(() => document.querySelector('#profile').scrollIntoView({block:'center',behavior:'instant'}));
    if (profile !== 'technical') { await chooseProfile(page,profile,ui); return; }
    const job = await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job);
    center(await screenBox(page,'#profile'),click); key('End'); key('Return');
    await page.waitForFunction(job => document.querySelector('#profile').value === 'technical' && document.querySelector('#status').textContent === 'Rendered' &&
      JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job > job,{},job);
  }
  async function painted(label, selector, index, pattern) {
    await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
    const box = await frame.evaluate((sel,i) => {
      const matches = [...document.querySelectorAll('#document '+sel)];
      const el = typeof i === 'string' ? matches.find(e=>e.textContent.includes(i)) : matches[i];
      if (!el) throw Error('Missing '+sel+' '+i);
      el.scrollIntoView({block:'center',behavior:'instant'}); const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
    },selector,index);
    const outer=await screenBox(page,'#renderer'), screen={...box,x:outer.x+box.x,y:outer.y+box.y}, path=await capture(label);
    text(path,pattern,crop(screen)); return {path,screen};
  }
  for (const profile of candidate ? ['github','technical','commonmark'] : ['github','commonmark']) {
    await select(profile);
    const technical = profile === 'technical';
    check(profile+' retains the complete acquired bytes',await page.evaluate(() => document.querySelector('#raw').textContent) === source);
    const state=await frame.evaluate(() => {
      const root=document.querySelector('#document'), compact=e=>e.textContent.replace(/\s+/g,' ').trim();
      return {terms:[...root.querySelectorAll('dt')].map(compact), descriptions:[...root.querySelectorAll('dd')].map(compact),
        strong:[...root.querySelectorAll('strong')].map(compact), code:[...root.querySelectorAll('code')].map(compact),
        links:[...root.querySelectorAll('a[data-link]')].map(a=>[compact(a),a.dataset.link]),
        note:root.querySelector('.markdown-alert dl')?.textContent, tip:root.querySelector('.admonition dl')?.textContent,
        listInDefinition:[...root.querySelectorAll('dd li')].map(compact), rawList:[...root.querySelectorAll('main > ul li')].map(compact),
        images:[...root.querySelectorAll('img')].map(e=>[e.alt,e.getAttribute('src')]), active:root.querySelectorAll('b,script,[onerror],img[src]').length,
        htmlText:root.textContent.includes('title="inert">red</b>') && root.textContent.includes('<img src="extended-html-leak.png" onerror="alert(1)">'),
        pennantImage:!!root.querySelector('dd img'), breakInDefinition:root.querySelectorAll('dd br').length};
    });
    check(profile+' has the correct semantic terms and definitions',equal(state.terms,technical ? terms : []) && state.descriptions.length === (technical ? terms.length+1 : 0),state);
    check(profile+' keeps authored HTML inert and images on their profile-appropriate path',state.active === 0 && state.htmlText && equal(state.images,technical ? [['Harbor pennant',null]] : []),state.images);
    check(profile+' preserves fenced and multiline inline code and the ordinary list',state.code.includes('False term : Only sample code.') && state.code.includes('sample : not a definition') &&
      equal(state.rawList,['Term : definition']),state);
    check(profile+' requests no continuation image or authored HTML URL before consent',!f.requests.some(r=>/\.png|leak/.test(r.path)),{throughRequest:f.requests.length});
    const resources=await page.evaluate(()=>({grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants,
      urls:[...document.querySelectorAll('#resources button[data-url]')].map(b=>b.dataset.url)}));
    check(profile+' offers only parsed continuation images with no grant',equal(resources.grants,[]) && equal(resources.urls,technical ? [f.base+'/flags/definition-extended.png'] : []),resources);
    if (technical) {
      check('multiline inline formatting, links, nested paragraphs and lists stay inside definitions',
        state.strong.includes('depth before docking') && state.code.includes('brass bell') && state.links.some(l=>equal(l,['the west entrance','guide/entrance'])) &&
        state.links.some(l=>equal(l,['guide','guide/tides'])) && equal(state.listInDefinition,['Inspect the cleat.','Keep hands clear.']) && state.pennantImage && state.breakInDefinition === 1,state);
      check('alerts and admonitions own their nested lists',/Sheltered berth/.test(state.note) && /Fender/.test(state.tip),state);
      for (const [i,pattern] of [/Harbor.*A sheltered stretch of water/i,/Sounding.*Check the depth.*before docking.*Keep the line clear/i,
        /Mooring.*Hold the first rope.*Check the second rope.*Inspect the cleat.*Keep hands clear/i,/Signal.*brass bell.*west entrance.*red.*as text/i,
        /Watch.*Stand by.*Hold the rope/i,/Sheltered berth.*safe place.*Read the tide/i,/Fender.*Keep the hull clear.*Check the knot/i,/Interval.*Complement of/i].entries()) {
        const shot=await painted(profile+'-definition-'+i,'dl',i,pattern);
        if (i === 4) {
          const b=shot.screen, bounds=[Math.ceil(b.w),Math.ceil(b.h),Math.floor(b.x),Math.floor(b.y)];
          const first=wordBox(shot.path,/^Stand$/i,...bounds), next=wordBox(shot.path,/^Hold$/i,...bounds);
          check('the hard break paints separate body lines in one definition',next.y > first.y+first.height,{first,next});
        }
      }
    } else {
      await painted(profile+'-separated-term','h2',0,/Separated definition/i);
      await painted(profile+'-plain-definition','p',1,/A sheltered stretch of water/i);
      // The continuation block is code in both normal profiles, not a definition body.
      await painted(profile+'-normal-continuation','pre',0,/Check the second rope.*Inspect the cleat.*Keep hands clear/i);
    }
    if (technical) await painted(profile+'-blocked-image','.blocked-image',0,/Image blocked.*Harbor pennant/i);
    else await painted(profile+'-literal-image','pre','![Harbor pennant]',/Harbor pennant.*definition-extended\.png/i);
  }
  if (candidate) {
    await select('technical');
    const press=async selector=>{await page.evaluate(sel=>document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector); center(await screenBox(page,selector),click);};
    await press('#resource-panel > summary'); await press('#resources button[data-url]');
    text(await capture('native-asset-permission'),/127\.0\.0\.1/,name === 'chrome' ? '475x250+293+90' : '510x250+735+82',11);
    check('native permission is required after exact-resource approval',!f.requests.some(r=>r.path.endsWith('.png')));
    if (name === 'chrome') { key('Tab'); key('Return'); }
    else {
      await page.driver.setContext('chrome');
      try {
        const point=await page.driver.executeScript(`const panel=document.querySelector('#addon-webext-permissions-notification');
          const r=panel.querySelector('.popup-notification-primary-button').getBoundingClientRect();
          if (panel.getAttribute('buttonlabel') !== 'Allow' || !r.width || !r.height) throw Error('No visible Allow button');
          return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`);
        click(...point);
      } finally { await page.driver.setContext('content'); }
    }
    await frame.waitForFunction(()=>document.querySelector('dd img')?.naturalWidth === 64);
    await press('#resource-panel > summary'); await page.evaluate(()=>document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
    const box=await frame.evaluate(()=>{const el=document.querySelector('dd img'); el.scrollIntoView({block:'center',behavior:'instant'}); const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};});
    const outer=await screenBox(page,'#renderer'), shot=await capture('approved-continuation-image');
    const pixels=ink(shot,crop({x:outer.x+box.x+2,y:outer.y+box.y+2,w:box.w-4,h:box.h-4}));
    check('the approved image paints inside the continuation definition',box.w === 64 && box.h === 32 && pixels.length === 60*28*3 && pixels.every((v,i)=>v === [0,150,220][i%3]),box);
  }
  const requests=f.requests.filter(r=>r.path !== '/favicon.ico');
  check('request log contains only source reads and explicit image consent',equal(requests.map(r=>r.path),['/login','/doc.md',...(candidate ? ['/flags/definition-extended.png'] : [])]) && requests.every(r=>r.method === 'GET'),requests);
  if (candidate) check('the continuation image request was anonymous',!requests.at(-1).cookie && !requests.at(-1).authorization && requests.at(-1).referer === null,requests.at(-1));
  await page.close(); await tab.close();
}
