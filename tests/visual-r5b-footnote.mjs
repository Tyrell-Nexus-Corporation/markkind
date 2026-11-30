// Exercise both fragment jumps on the installed reader with X11 keys, never DOM activation.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const source = await readFile(new URL('./fixtures/r5b-footnote.md', import.meta.url), 'utf8');
const call = '#document > ul > li:nth-child(2) > sup > a';
const note = '#document > section[aria-label="Footnotes"] > ol > li';
const back = `${note} a[aria-label="Back to reference 1"]`;
const tideTable = '#document a[data-link="tide-table"]';

export async function footnoteVisual({name,s,f,report}, ui) {
  const {capture,check,click,key,text} = ui;
  f.setContent(() => source);
  report.fixture = {url: f.base+'/doc.md', sha256: createHash('sha256').update(source).digest('hex')};
  report.fixtureRequests = f.requests; // Include the setup traffic and any late requests, even on failure.
  report.jumps = [];
  const tab = await s.browser.newPage();
  await tab.goto(f.base+'/login'); await tab.goto(report.fixture.url);
  const page = await actionReader(s,name,tab,undefined,async () => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s,name); key('alt+shift+k');
  });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
  if (name === 'chrome') await page.bringToFront(); else await page.focus();
  await preparePermission(s,name);
  const frame = await page.renderer();
  const tabs = () => page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
  const initialTabs = await tabs();
  const focused = selector => frame.waitForFunction(sel => document.hasFocus() && document.activeElement.matches(sel), {timeout:4000}, selector);
  const paper = async () => crop(await screenBox(page,'#renderer'));
  const controlState = async profile => {
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), source);
    const body = await frame.evaluate(() => {
      const root = document.querySelector('#document'), img = root.querySelector('img'), link = root.querySelector('a[data-link="tide-table"]');
      return {literal:root.textContent.includes('The <b>bell</b> marks high water.'), boldTags:root.querySelectorAll('b').length,
        external:link?.getAttribute('href'), alt:img?.alt, hasSource:img?.hasAttribute('src'), images:root.querySelectorAll('img').length};
    });
    assert.deepEqual(body, {literal:true,boldTags:0,external:'#',alt:'Gauge',hasSource:false,images:1});
    const resource = await page.evaluate(() => ({grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants,
      offers:[...document.querySelectorAll('#resources button[data-url]')].map(b => [b.textContent,b.dataset.url])}));
    check(profile+' keeps HTML literal and the exact image unapproved', resource.grants.length === 0 && resource.offers.length === 1 &&
      resource.offers[0][0] === 'Approve exact resource' && resource.offers[0][1] === f.base+'/gauge.png', {body,resource});
  };
  await chooseProfile(page,'commonmark',ui);
  await frame.waitForFunction(() => document.querySelector('#document > p')?.textContent.startsWith('[^tide]: The tide turns at noon.'));
  check('CommonMark keeps the list marker and ordinary definition, with no note links', await frame.evaluate(() =>
    document.querySelector('#document > ul > li:nth-child(2)').textContent === 'Check the harbor[^tide].' &&
    !document.querySelector('#document sup,#document section,#document ol') && document.querySelectorAll('#document a').length === 1));
  await controlState('CommonMark');
  const plain = await capture('commonmark-control'); text(plain,/Check the harbor/i,await paper());
  await chooseProfile(page,'github',ui);
  await frame.waitForFunction(sel => !!document.querySelector(sel),{},back);
  await controlState('GitHub-style');
  // Read the list before its superscript is outlined. The ring touches the last glyph in OCR.
  text(await capture('github-list'),/Check the harbor/i,await paper());

  // Click ordinary text above the reference. Only Tab and Enter may move focus from here through the return.
  const area = await screenBox(page,'#renderer');
  const first = await frame.evaluate(() => { const r=document.querySelector('#document > ul > li').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; });
  center({...first,x:first.x+area.x,y:first.y+area.y},click); key('Tab'); await focused(call);
  report.pair = await frame.evaluate((c,n,b) => {
    const original = document.activeElement, target = document.querySelector(n), backlink = document.querySelector(b);
    if (original !== document.querySelector(c) || original.textContent !== '1' || backlink.textContent !== '↩' ||
        !target.textContent.startsWith('The tide turns at noon.') || !target.id || !original.id ||
        document.getElementById(original.getAttribute('href').slice(1)) !== target ||
        document.getElementById(backlink.getAttribute('href').slice(1)) !== original) throw Error('Wrong reference, note or backlink');
    // Compare object identity after the real backlink activation, not an ID or a scroll coordinate.
    backlink.addEventListener('click', e => queueMicrotask(() => {
      backlink.dataset.r5bReturned = String(e.isTrusted && document.activeElement === original);
    }), {once:true});
    for (const link of [original,backlink]) link.addEventListener('keydown', e => {
      if (e.key === 'Enter') link.dataset.r5bEnter = String(e.isTrusted && e.target === link && document.activeElement === link);
    });
    return {referenceID:original.id,referenceHref:original.getAttribute('href'),noteID:target.id,backlinkHref:backlink.getAttribute('href')};
  },call,note,back);

  // Check real paint outside the focused element, not just the CSS rule that requests an outline.
  async function focusShot(label,selector) {
    await focused(selector);
    const path = await capture(label), frameBox = await screenBox(page,'#renderer');
    const a = await frame.evaluate(() => {
      const el=document.activeElement, r=el.getBoundingClientRect(), cs=getComputedStyle(el);
      return {x:r.x,y:r.y,w:r.width,color:cs.outlineColor,visible:el.matches(':focus-visible'),width:parseFloat(cs.outlineWidth),offset:parseFloat(cs.outlineOffset)};
    });
    assert.ok(a.visible && a.width >= 2 && a.offset >= 0);
    const sample = {x:frameBox.x+a.x+a.w/4,y:frameBox.y+a.y-a.offset-a.width-1,w:Math.max(2,a.w/2),h:a.width+2};
    const pixels=ink(path,crop(sample)), rgb=a.color.match(/\d+/g).map(Number);
    let painted=0;
    for (let i=0;i<pixels.length;i+=3) if (rgb.every((v,k) => Math.abs(pixels[i+k]-v)<=2)) painted++;
    check(label+' paints the keyboard focus outline',painted >= Math.floor(sample.w),{color:a.color,region:crop(sample),painted});
    return path;
  }
  await focusShot('reference-focused',call);
  async function jump(label, destination, shotLabel) {
    const from = f.requests.length;
    key('Return'); await focused(destination);
    const shot = await focusShot(shotLabel,destination);
    assert.ok(await page.evaluate(() => document.querySelector('#navigation').hidden && document.activeElement === document.querySelector('#renderer')));
    assert.deepEqual(await tabs(),initialTabs);
    const window = {label,from,to:f.requests.length,requests:f.requests.slice(from)};
    report.jumps.push(window); check(label+' made no fixture request',window.requests.length===0,window);
    return shot;
  }
  const atNote = await jump('reference to note',note,'note-focused');
  text(atNote,/The tide turns at noon/i,await paper());
  key('Tab'); await focused(tideTable); key('Tab'); await focused(back);
  await focusShot('backlink-focused',back);
  await jump('backlink to reference',call,'reference-returned');
  const proof = await frame.evaluate((c,b) => ({sameOriginalNode:document.querySelector(b).dataset.r5bReturned === 'true',
    referenceEnter:document.querySelector(c).dataset.r5bEnter === 'true',backlinkEnter:document.querySelector(b).dataset.r5bEnter === 'true'}),call,back);
  check('both Enter events were trusted and the original reference node regained focus',Object.values(proof).every(Boolean),proof);

  key('Tab'); await focused(tideTable); key('Return');
  await page.waitForFunction(() => !document.querySelector('#navigation').hidden);
  const prompt = await capture('external-link-confirmation'); text(prompt,/Open only if you trust it/i,crop(await screenBox(page,'#link-target')));
  check('the ordinary link still requires confirmation of its exact destination',await page.evaluate(url =>
    document.querySelector('#confirm-link').href === url && document.querySelector('#link-target').textContent.endsWith(': '+url), f.base+'/tide-table'));
  center(await screenBox(page,'#dismiss-link'),click);
  await page.waitForFunction(() => document.querySelector('#navigation').hidden);
  assert.deepEqual(await tabs(),initialTabs);
  check('only setup traffic was seen; neither the link destination nor the gauge was requested',
    f.requests.filter(r => r.method==='GET' && r.path==='/doc.md').length===1 && f.requests.every(r=>['/doc.md','/login','/favicon.ico'].includes(r.path)));
}
