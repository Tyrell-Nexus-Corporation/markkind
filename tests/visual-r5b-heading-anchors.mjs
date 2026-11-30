// Follow fragments in the installed reader. Never scroll a destination into place for its photo.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, screenBox } from './r5a-display.mjs';

const fixture = file => readFile(new URL('./fixtures/'+file, import.meta.url), 'utf8');
const source = await fixture('r5b-heading-anchors.md');
const reference = JSON.parse(await fixture('upstream/r5b-github-heading-anchors.json'));
const headings = reference.headings;
const bodies = ['Choose a berth from the harbor index.', 'The ovens open at sunrise.',
  'A copper lantern marks the west pier.', 'A silver whistle marks the east pier.', 'A blue pennant marks the north quay.'];
const compact = ['#a-heading-with-spaces', headings[1].href, headings[2].href, headings[3].href, '#this-is-a-duplicate-2'];
const link = ref => `#document a[data-link="${ref}"]`;
// English OCR can omit the French accents. The DOM comparison keeps every code point and source space.
const printed = s => s.normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').trim().toLowerCase();

export async function headingAnchorsVisual({name,s,f,report}, ui) {
  const {capture,check,click,key,words,text} = ui;
  f.setContent(() => source);
  report.fixture = {url:f.base+'/doc.md', sha256:createHash('sha256').update(source).digest('hex')};
  report.fixtureRequests = f.requests;
  report.headingIDs = {}; report.jumps = [];
  const tab = await s.browser.newPage(); await tab.goto(f.base+'/login'); await tab.goto(report.fixture.url);
  async function front(p) {
    if (name === 'chrome') await p.bringToFront(); else await p.focus();
    await preparePermission(s,name);
  }
  const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered'); await front(page);
  const frame = await page.renderer();
  const tabs = () => page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
  const originalTabs = await tabs();
  const show = sel => page.evaluate(s => document.querySelector(s).scrollIntoView({block:'nearest',behavior:'instant'}),sel);
  const press = async sel => { await show(sel); center(await screenBox(page,sel),click); };

  // Use the frame only to locate an already visible control. Check the point hits that control.
  async function frameClick(selector) {
    const point = await frame.evaluate(sel => {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect(), x = r.x+r.width/2, y = r.y+r.height/2;
        if (el.contains(document.elementFromPoint(x,y))) return {x,y};
      }
      throw Error('No visible click target: '+sel);
    },selector);
    const area = await screenBox(page,'#renderer'); click(area.x+point.x,area.y+point.y);
  }
  // Select by geometry, not expected ID. Logbooks keep all competing headings off-screen.
  async function visible() {
    return frame.evaluate(() => [...document.querySelectorAll('#document :is(h1,h2,h3,h4,h5,h6)')].flatMap(el => {
      const r = el.getBoundingClientRect(), body = el.nextElementSibling, b = body.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight ? [{heading:el.textContent,body:body.textContent,top:r.top,bottom:b.bottom}] : [];
    }));
  }
  async function reading(label, n) {
    const shot = await capture(label), actual = await visible(), area = await screenBox(page,'#renderer');
    // Read the top of the passage below the sticky contents control, not its labels.
    const top = await frame.evaluate(() => document.querySelector('[id="reader:contents"]')?.getBoundingClientRect().bottom ?? 0);
    const region = crop({...area,y:area.y+top,h:Math.min(area.h-top,160)}), seen = printed(words(shot,region));
    const row = actual[0];
    check(label+' lands on the painted heading and its own paragraph', actual.length === 1 && row.heading === headings[n].text &&
      row.body === bodies[n] && row.top >= top-1 && row.bottom <= top+160 &&
      seen.includes(printed(headings[n].text)) && seen.includes(printed(bodies[n])), {actual,region,seen});
  }
  async function local(label, activate, inspect) {
    const from = f.requests.length;
    await activate(); await inspect();
    const requests = f.requests.slice(from), afterTabs = await tabs();
    const promptHidden = await page.evaluate(() => document.querySelector('#navigation').hidden);
    const jump = {label,from,to:f.requests.length,requests,promptHidden,tabs:afterTabs}; report.jumps.push(jump);
    assert.deepEqual(afterTabs,originalTabs); check(label+' stays in the document without a prompt or fixture request',promptHidden && !requests.length,jump);
  }
  const returnHome = async () => {
    key('ctrl+Home'); await frame.waitForFunction(() => scrollY === 0, {timeout:3000});
  };

  for (const profile of ['commonmark','github']) {
    await show('#profile'); await chooseProfile(page,profile,ui); await show('#renderer');
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent),source);
    const github = profile === 'github', hrefs = github ? headings.map(h => h.href) : compact;
    report.headingIDs[profile] = await frame.evaluate(() => [...document.querySelectorAll('#document :is(h1,h2,h3,h4,h5,h6)')].map(h => [h.textContent,h.id]));
    const controls = await frame.evaluate(() => {
      const root = document.querySelector('#document'), img = root.querySelector('img');
      return {literal:root.textContent.includes('The <span id="painted-only">bronze dial</span> is an inscription.'),
        authoredID:!!document.getElementById('painted-only'),image:[img.alt,img.hasAttribute('src')],note:!!root.querySelector('sup a[data-footnote]')};
    });
    assert.deepEqual(controls,{literal:true,authoredID:false,image:['Harbor gauge',false],note:github});
    await reading(profile+'-index',0);
    for (const [label,n,ref] of [['west',2,hrefs[2]],['east',3,hrefs[3]],['north',4,hrefs[4]],
      ['bakery',1,hrefs[1]],['encoded-bakery',1,'#'+encodeURIComponent(hrefs[1].slice(1))]]) {
      const selector = link(ref), keyboard = label === 'west';
      assert.deepEqual((await visible()).map(r => r.body),[bodies[0]]);
      await local(`${profile}-${label}`,async () => {
        if (!keyboard) return frameClick(selector);
        await frameClick('#document > p:first-of-type'); key('Tab');
        await frame.waitForFunction(sel => document.hasFocus() && document.activeElement.matches(sel),{},selector); key('Return');
      },() => reading(`${profile}-${label}`,n));
      if (label === 'encoded-bakery') {
        await local(profile+'-back-to-index',() => frameClick(link(hrefs[0])),() => reading(profile+'-back-to-index',0));
      } else await returnHome();
    }
    assert.deepEqual(report.headingIDs[profile],headings.map((h,i) => [h.text,hrefs[i].slice(1)]));
    for (const [label,ref] of [['other-profile',github ? compact[4] : headings[4].href],['literal-id','#painted-only'],['malformed','#bad%ZZ']]) {
      const y = await frame.evaluate(() => scrollY);
      await local(profile+'-'+label,() => frameClick(link(ref)),async () => {
        await reading(profile+'-'+label,0); assert.equal(await frame.evaluate(() => scrollY),y);
      });
    }
    if (github) {
      const call = 'sup > a[data-footnote]', note = 'li[data-footnote]', back = 'a[aria-label="Back to reference 1"]';
      await local('footnote',() => frameClick(call),async () => {
        await frame.waitForFunction(sel => document.activeElement.matches(sel),{},note);
        text(await capture('footnote'),/Two bells mark the change of watch/i,crop(await screenBox(page,'#renderer')));
      });
      await local('backlink',() => frameClick(back),async () => {
        await frame.waitForFunction(sel => document.activeElement === document.querySelector(sel),{},call);
        text(await capture('footnote-return'),/is filed at the back/i,crop(await screenBox(page,'#renderer')));
      });
      await returnHome();
    }
    await frameClick(link('/tide-table')); await page.waitForFunction(() => !document.querySelector('#navigation').hidden);
    await show('#navigation');
    assert.equal(await page.evaluate(() => document.querySelector('#confirm-link').href),f.base+'/tide-table');
    text(await capture(profile+'-external-confirmation'),/Open only if you trust it.*tide-table/i,crop(await screenBox(page,'#link-target')),7);
    await press('#dismiss-link'); await page.waitForFunction(() => document.querySelector('#navigation').hidden);
    await press('#resource-panel > summary');
    const offer = '#resources button[data-url]'; await show(offer);
    assert.deepEqual(await page.evaluate(sel => [[...document.querySelectorAll(sel)].map(b => b.dataset.url),
      JSON.parse(document.querySelector('#diagnostics').textContent).grants],offer),[[f.base+'/gauge.png'],[]]);
    text(await capture(profile+'-resource-offer'),/Approve exact resource/i,crop(await screenBox(page,offer)),7);
    await press('#resource-panel > summary'); assert.deepEqual(await tabs(),originalTabs);
  }
  check('one source GET; no request for the ordinary link or the gauge',f.requests.filter(r => r.path==='/doc.md').length===1 &&
    f.requests.every(r => r.method==='GET' && ['/login','/doc.md','/favicon.ico'].includes(r.path)),f.requests);
}
