// Click the corpus links, then compare the trusted prompt with a known-URL control.
import assert from 'node:assert/strict';
import { cm, gfm, sha } from './fixtures/spec-examples.mjs';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, maxChannelDelta, screenBox } from './r5a-display.mjs';

export async function linkVisual({name,s,f,report},ui) {
  const {capture,check,click,key,text}=ui;
  const cases=[[32,328],[33,329],[503,511],[502,510]].map(([c,g])=>{
    const a=cm[c-1], b=gfm[g-1];
    assert.equal(a.markdown,b.markdown); assert.equal(a.html,b.html);
    const [,path,label]=a.html.match(/^<p><a href="([^"]+)"(?: title="[^"]*")?>([^<]+)<\/a><\/p>\n$/);
    return {commonmark:c,github:g,markdown:a.markdown,path,label};
  });
  const paths=[...new Set(cases.map(row=>row.path))];
  const doc='# Link destinations\n\n'+[...cases.map(row=>row.markdown),...paths.map(path=>`[Reference](${path})\n`),
    '[Mail](mailto&colon;reader@example.org)\n','![Unrequested](map-&ouml;.png)\n'].join('\n');
  f.setContent(()=>doc);
  const source=await s.browser.newPage(), base=f.base+'/doc.md';
  await source.goto(f.base+'/login'); await source.goto(base);
  const page=await actionReader(s,name,source,undefined,async()=>{
    if(name==='chrome') await source.bringToFront(); else await source.focus();
    await preparePermission(s,name); key('alt+shift+k');
  });
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
  assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),doc);
  if(name==='chrome') await page.bringToFront(); else await page.focus();
  await preparePermission(s,name);
  const frame=await page.renderer(), tabs=()=>page.evaluate(async()=>(await chrome.tabs.query({})).map(t=>t.id).sort());
  const beforeTabs=await tabs();
  report.linkPrompts=[]; report.linkSource={base,sha256:sha(doc)};
  async function prompt(index,label,dismiss=true) {
    assert.ok(await page.evaluate(()=>document.querySelector('#navigation').hidden));
    const area=await screenBox(page,'#renderer');
    const rect=await frame.evaluate(i=>{
      const a=document.querySelectorAll('#document a')[i], r=a.getBoundingClientRect();
      if (a.getAttribute('href')!=='#' || document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)!==a) throw Error('Not an unobstructed link intent');
      return {x:r.x,y:r.y,w:r.width,h:r.height,text:a.textContent};
    },index);
    center({...rect,x:area.x+rect.x,y:area.y+rect.y},click);
    await page.waitForFunction(()=>!document.querySelector('#navigation').hidden);
    const shot=await capture(label), box=await screenBox(page,'#link-target');
    const observed=await page.evaluate(()=>({message:document.querySelector('#link-target').innerText,
      href:document.querySelector('#confirm-link').href,rel:document.querySelector('#confirm-link').rel,target:document.querySelector('#confirm-link').target}));
    if(dismiss) {
      center(await screenBox(page,'#dismiss-link'),click);
      await page.waitForFunction(()=>document.querySelector('#navigation').hidden);
    }
    return {label:rect.text,...observed,pixels:sha(ink(shot,crop(box))),shot,region:crop(box)};
  }
  for (const profile of ['commonmark','github']) {
    await chooseProfile(page,profile,ui);
    const shot=await capture(profile+'-link-labels');
    const labels=await frame.evaluate(()=>[...document.querySelectorAll('#document a')].map(a=>a.textContent));
    assert.deepEqual(labels,[...cases.map(c=>c.label),...paths.map(()=> 'Reference'),'Mail']);
    const area=await screenBox(page,'#renderer');
    text(shot,/foo\s+foo\s+link/i,crop({...area,h:Math.min(350,area.h)}),11);
    const refs=new Map();
    for (const [i,path] of paths.entries()) {
      const expected=new URL(path,base).href, ref=await prompt(cases.length+i,`${profile}-reference-${i}`);
      assert.equal(ref.href,expected); assert.ok(ref.message.endsWith(': '+expected));
      text(ref.shot,/Open only if you trust it/i,ref.region,7);
      refs.set(path,ref);
    }
    const [first,second]=refs.values();
    check(profile+' reference URLs are visibly different',maxChannelDelta(ink(first.shot,first.region),ink(second.shot,second.region))>40);
    for (const [i,row] of cases.entries()) {
      const id=row[profile], expected=new URL(row.path,base).href;
      const ref=refs.get(row.path), seen=await prompt(i,`${profile}-${id}-prompt`);
      const delta=maxChannelDelta(ink(seen.shot,seen.region),ink(ref.shot,ref.region));
      const pass=seen.message===ref.message && seen.href===expected && delta<=1 && seen.label===row.label;
      assert.equal(seen.target,'_blank'); assert.deepEqual(seen.rel.split(' ').sort(),['noopener','noreferrer']);
      report.linkPrompts.push({profile,example:id,expected,seen,reference:ref.shot,referencePixels:ref.pixels,maxChannelDelta:delta,pass});
    }
  }
  assert.deepEqual(await tabs(),beforeTabs);
  const requests=()=>f.requests.filter(r=>r.path!=='/favicon.ico');
  report.requestsBeforeOpen=requests();
  check('document clicks and Dismiss opened no tab and requested no destination',requests().every(r=>['/doc.md','/login'].includes(r.path)) && requests().filter(r=>r.path==='/doc.md').length===1);
  check('each trusted prompt paints the upstream destination and offers exactly that URL',report.linkPrompts.every(r=>r.pass),report.linkPrompts.filter(r=>!r.pass).map(r=>[r.profile,r.example,r.seen.href,r.expected]));
  check('decoded mailto is not actionable and the image has no source',await frame.evaluate(()=>{
    const mail=[...document.querySelectorAll('#document a')].at(-1), img=document.querySelector('#document img');
    return mail?.textContent==='Mail' && !mail.hasAttribute('href') && !mail.hasAttribute('data-link') && !!img && !img.hasAttribute('src');
  }));
  const resource=await page.evaluate(()=>({targets:[...document.querySelectorAll('#resources button[data-url]')].map(b=>b.dataset.url),
    grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants}));
  check('the image is listed by its decoded exact URL with no resource grant',resource.grants.length===0 && resource.targets.length===1 && resource.targets[0]===f.base+'/map-%C3%B6.png',resource);
  for (const id of [503,502]) { // One entity and one literal backslash must survive an actual GET.
    const index=cases.findIndex(row=>row.commonmark===id), expected=new URL(cases[index].path,base).href;
    const count=(await tabs()).length, previous=requests().length;
    const selected=await prompt(index,`before-trusted-open-${id}`,false); assert.equal(selected.href,expected);
    const handles=name==='firefox'?await page.driver.getAllWindowHandles():[];
    center(await screenBox(page,'#confirm-link'),click);
    if (name==='chrome') await s.browser.waitForTarget(t=>t.type()==='page' && t.url()===expected,{timeout:5000});
    else {
      const driver=page.driver, next=await driver.wait(async()=>(await driver.getAllWindowHandles()).find(h=>!handles.includes(h)),5000);
      await driver.switchTo().window(next);
      await driver.wait(async()=>await driver.getCurrentUrl()===expected,5000);
    }
    const opened=requests().slice(previous);
    check(`trusted Open for ${cases[index].path} creates one tab and one GET of the displayed URL without a referrer`,
      (await tabs()).length===count+1 && opened.length===1 && opened[0].path===new URL(expected).pathname && opened[0].referer===null && opened[0].method==='GET',opened);
    if(name==='chrome') await page.bringToFront(); else await page.focus();
    center(await screenBox(page,'#dismiss-link'),click);
    await page.waitForFunction(()=>document.querySelector('#navigation').hidden);
  }
  report.requestsAfterOpen=requests();
}
