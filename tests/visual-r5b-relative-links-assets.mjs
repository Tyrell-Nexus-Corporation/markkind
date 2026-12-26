// Resolve against the acquired document, then compare real input and painted output with the fixture's GETs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { actionReader } from './launch.mjs';
import { fixtures } from './fixtures.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, crop, ink, screenBox } from './r5a-display.mjs';

const source = await readFile(new URL('./fixtures/r5b-relative-links-assets.md', import.meta.url), 'utf8');
const docPath = '/harbor/log/entry.md', guidePath = '/harbor/guide.md';
const east = '/harbor/log/signals/flag.png?side=east', west = '/harbor/log/signals/flag.png?side=west';

export async function relativeLinksAssetsVisual(context, ui) {
  const http = await fixtures({imageWidth:64,imageHeight:32});
  try {
    const control = {};
    context.report.http = control;
    await exercise({...context, f:http, report:control}, {...ui,capture:id=>ui.capture('http-'+id)},false);
  } finally { await http.close(); }
  await exercise(context,ui,true);
}

async function exercise({name,s,f,report}, {capture,check,click,key,text,words}, secure) {
  const chromeBrowser = name === 'chrome', url = f.base+docPath, destination = f.base+guidePath+'#landing';
  const host = new URL(f.base).host, originPattern = `${new URL(f.base).protocol}//${new URL(f.base).hostname}/*`;
  const setup = ['/login',docPath];
  f.setContent(() => source);
  report.fixture = {url,sha256:createHash('sha256').update(source).digest('hex')};
  report.expected = {destination,guideRequest:guidePath,blocked:f.base+east,approved:f.base+west};
  report.fixtureRequests = f.requests;
  function traffic(label, expected) {
    const rows = f.requests.filter(r => r.path !== '/favicon.ico');
    assert.deepEqual(rows.map(r => r.path),expected,label);
    check(label,rows.every(r => r.method === 'GET' && r.host === host),{throughRequest:f.requests.length,paths:expected});
    return rows;
  }
  async function front(tab) {
    if (chromeBrowser) await tab.bringToFront(); else await tab.focus();
    await preparePermission(s,name);
  }
  const tab = await s.browser.newPage(); await tab.goto(f.base+'/login'); await tab.goto(url);
  const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered'); await front(page);
  const frame = await page.renderer();
  const facts = () => page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent));
  const tabs = () => page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
  const readerURL = await page.evaluate(() => location.href), initialTabs = await tabs();
  const hasHost = () => page.evaluate(p => chrome.permissions.contains({origins:[p]}),originPattern);
  const state = await facts();
  check('the separate reader acquired the complete signed-in nested source',state.source.url === url && state.source.contentType === 'text/plain' &&
    await page.evaluate(() => document.querySelector('#raw').textContent) === source && f.requests.find(r => r.path === docPath)?.cookie === true,state.source);
  assert.deepEqual(state.grants,[]);
  const reveal = (selector, block='nearest') => page.evaluate((s,b) => document.querySelector(s).scrollIntoView({block:b,behavior:'instant'}),selector,block);
  const press = async selector => { await reveal(selector); center(await screenBox(page,selector),click); };
  const paper = async () => crop(await screenBox(page,'#renderer'));
  async function frameClick(ref) {
    const point = await frame.evaluate(ref => {
      const a = [...document.querySelectorAll('#document a')].find(el => el.dataset.link === ref);
      const r = a.getBoundingClientRect(), x = r.x+r.width/2, y = r.y+r.height/2;
      if (!a.contains(document.elementFromPoint(x,y))) throw Error('Link is not visible: '+ref);
      return {x,y};
    },ref);
    const b = await screenBox(page,'#renderer'); click(b.x+point.x,b.y+point.y);
  }
  async function imageProof(label, approved) {
    await reveal('#renderer','start');
    const shot = await capture(label), region = await paper(), pixels = ink(shot,region);
    let marker = 0;
    for (let i=0;i<pixels.length;i+=3) if (pixels[i]===0 && pixels[i+1]===150 && pixels[i+2]===220) marker++;
    const images = await frame.evaluate(() => [...document.querySelectorAll('#document img')].map(img =>
      [img.alt,img.hasAttribute('src'),img.naturalWidth,img.naturalHeight]));
    assert.deepEqual(images,[['East flag',false,0,0],['West flag',approved,approved?64:0,approved?32:0]]);
    check(label+' paints only the expected PNG pixels',marker === (approved?64*32:0),{marker,images,region});
    text(shot,/Image blocked: East flag/i,region);
    if (!approved) text(shot,/Image blocked: West flag/i,region);
  }
  async function prompt(label) {
    await reveal('#renderer','start'); await frameClick('../guide.md#landing');
    await page.waitForFunction(() => !document.querySelector('#navigation').hidden); await reveal('#navigation');
    const actual = await page.evaluate(() => ({message:document.querySelector('#link-target').innerText,
      href:document.querySelector('#confirm-link').href}));
    check(label+' offers the resolved URL including its fragment',actual.href === destination && actual.message.endsWith(': '+destination),actual);
    text(await capture(label),new RegExp(RegExp.escape(destination)),crop(await screenBox(page,'#link-target')),7);
  }

  await imageProof('before-consent',false);
  await prompt('before-dismiss'); await press('#dismiss-link');
  await page.waitForFunction(() => document.querySelector('#navigation').hidden);
  await imageProof('after-dismiss',false);
  assert.deepEqual(await tabs(),initialTabs);
  check('Dismiss left the reader and its source in place',await page.evaluate(() => location.href) === readerURL && (await facts()).source.url === url);
  traffic('no destination or asset request before consent',setup);

  await press('#resource-panel > summary'); await reveal('#resources');
  const offers = await page.evaluate(() => [...document.querySelectorAll('#resources button[data-url]')].map(b =>
    ({url:b.dataset.url,label:b.parentElement.firstChild.textContent.trim(),button:b.textContent})));
  if (!secure) {
    assert.deepEqual(offers,[]);
    const blocked = await page.evaluate(()=>document.querySelector('#resources').innerText);
    check('HTTP images have no approval control or grant',blocked.includes('Remote PNGs require HTTPS') && !(await facts()).grants.length,blocked);
    text(await capture('blocked-http'),/Remote PNGs require HTTPS/i,crop(await screenBox(page,'#resources')),6);
    await press('#resource-panel > summary');
    await confirmGuide(setup);
    assert.deepEqual((await facts()).grants, []);
    await page.close(); await tab.close();
    return;
  }
  assert.deepEqual(offers.map(o => o.url),[f.base+east,f.base+west]);
  check('each approval row names its exact URL and starts unapproved',offers.every(o => o.label.endsWith(': '+o.url) && o.button === 'Approve exact resource') && !(await facts()).grants.length,offers);
  const offered = await capture('exact-offers');
  for (const path of [east,west]) {
    // The disclosure can wrap at '?' in Firefox. Check the exact DOM string above
    // and every visible character, ignoring only line breaks introduced by OCR.
    const region = crop(await screenBox(page,`#resources p:has(button[data-url=${JSON.stringify(f.base+path)}])`));
    const visible = words(offered,region,6);
    check('approval shows the entire URL including query',visible.replace(/\s/g,'').includes(f.base+path),visible);
  }
  assert.equal(await hasHost(),false);
  await press(`#resources button[data-url=${JSON.stringify(f.base+west)}]`);
  const permission = await capture('native-asset-permission');
  text(permission,/permissions.*127\.0\.0\.1/i,chromeBrowser?'475x220+293+90':'510x230+735+82',11);
  traffic('even the chosen PNG waits for browser permission',setup);
  if (chromeBrowser) { key('Tab'); key('Return'); }
  else {
    // Firefox's notification is browser chrome. Locate its actual Allow button, then send an X11 click.
    const driver = page.driver; await driver.setContext('chrome');
    try {
      const point = await driver.executeScript(`const panel=document.querySelector('#addon-webext-permissions-notification');
        const r=panel.querySelector('.popup-notification-primary-button').getBoundingClientRect();
        if (panel.getAttribute('buttonlabel')!=='Allow' || !r.width || !r.height) throw Error('No visible Allow button');
        return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`);
      click(...point);
    } finally { await driver.setContext('content'); }
  }
  await frame.waitForFunction(() => document.querySelector('img[alt="West flag"]')?.naturalWidth === 64);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
  assert.deepEqual((await facts()).grants,[f.base+west]); assert.equal(await hasHost(),true);
  await press('#resource-panel > summary'); await imageProof('west-approved',true);
  const approvedPaths = [...setup,west];
  const imageGet = traffic('only the chosen query reached the fixture',approvedPaths).at(-1);
  check('west PNG GET omitted cookies, authorization and referrer',!imageGet.cookie && !imageGet.authorization && imageGet.referer === null,imageGet);

  const wasBelow = await frame.evaluate(() => document.querySelector('#signal-notes').getBoundingClientRect().top >= innerHeight);
  assert.equal(wasBelow,true); await frameClick('#signal-notes');
  await frame.waitForFunction(() => { const r=document.querySelector('#signal-notes').getBoundingClientRect(); return r.top>=0 && r.bottom<=innerHeight; });
  text(await capture('in-document-notes'),/The west flag marks the ferry berth/i,await paper());
  assert.deepEqual(await tabs(),initialTabs); assert.deepEqual((await facts()).grants,[f.base+west]);
  check('the heading link stayed in this reader without confirmation',await page.evaluate(() => document.querySelector('#navigation').hidden && location.href) === readerURL);
  traffic('the heading jump made no fixture request',approvedPaths);
  await frameClick('#harbor-log'); await frame.waitForFunction(() => document.querySelector('h1').getBoundingClientRect().bottom > 0);

  await confirmGuide(approvedPaths);
  async function confirmGuide(approvedPaths) {
    await prompt('before-open'); assert.deepEqual(await tabs(),initialTabs);
    traffic('showing confirmation again still did not request the guide',approvedPaths);
    const handles = chromeBrowser ? s.browser.targets() : await page.driver.getAllWindowHandles();
    await press('#confirm-link');
    if (chromeBrowser) {
      const target = await s.browser.waitForTarget(t => !handles.includes(t) && t.type()==='page' && t.url()===destination,{timeout:5000});
      const opened = await target.page(); await opened.waitForFunction(() => document.body?.innerText.includes('stone steps'));
      report.openedURL = opened.url();
    } else {
      const driver = page.driver, next = await driver.wait(async () => (await driver.getAllWindowHandles()).find(h => !handles.includes(h)),5000);
      await driver.switchTo().window(next); await driver.wait(async () => await driver.getCurrentUrl() === destination,5000);
      report.openedURL = await driver.getCurrentUrl();
    }
    const landed = await capture('opened-guide');
    text(landed,new RegExp(RegExp.escape(host+guidePath+'#landing')),'900x48+65+40',11,['-colorspace','Gray','-auto-level','-negate']);
    text(landed,/Tie up at the stone steps/i,'900x200+0+85',6);
    const afterTabs = await tabs();
    check('explicit Open added one tab at the exact confirmed browser URL',report.openedURL === destination && afterTabs.length === initialTabs.length+1 && initialTabs.every(t => afterTabs.includes(t)),{before:initialTabs,after:afterTabs,url:report.openedURL});
    const guideGet = traffic('the guide GET did not contain the fragment; east was never requested',[...approvedPaths,guidePath]).at(-1);
    assert.equal(guideGet.referer,null);
  }
}
