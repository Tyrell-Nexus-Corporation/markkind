// Exercise the same source through the installed reader. The candidate is selected in the trusted toolbar.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual as equal } from 'node:util';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const fixtures = path => readFile(new URL('./fixtures/'+path, import.meta.url), 'utf8');
const seed = JSON.parse(await fixtures('profiles.json')).find(f => f.input === ':::note\nText\n:::\n').input;
const field = await fixtures('r5c-admonitions.md');
const cases = [
  ['Note', 'Read the brass dial.'], ['Tip', 'Bring a dry coat.'], ['Important', 'Pack the map.'],
  ['Warning', 'Leave the west gate shut.'], ['Caution', 'Read the <b>red</b> flag.']
];

export async function admonitionsVisual({name, s, f, report, candidate}, ui) {
  const {capture, check, click, key, text} = ui;
  report.packageRole = candidate ? 'local admonitions candidate' : 'normal reader';
  report.fixtureRequests = f.requests;
  report.fixtures = {};
  const front = async tab => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s, name);
  };
  for (const [id, source] of [['original-note', seed], ['field-notices', field]]) {
    f.setContent(() => source);
    const url = f.base + '/doc.md';
    report.fixtures[id] = {url, sha256:createHash('sha256').update(source).digest('hex')};
    const tab = await s.browser.newPage();
    if (id === 'original-note') await tab.goto(f.base+'/login');
    await tab.goto(url);
    const page = await actionReader(s, name, tab, undefined, async () => { await front(tab); key('alt+shift+k'); });
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
    await front(page);
    const frame = await page.renderer();
    const option = await page.evaluate(() => [...document.querySelector('#profile').options].map(o => ({label:o.label, value:o.value, disabled:o.disabled})));
    check(id+' starts in GitHub-style; Technical availability matches the installed package',
      await page.evaluate(() => document.querySelector('#profile').value === 'github') && option.length === 3 &&
      !option[2].disabled && option[2].value === 'technical' && (candidate ? /candidate/i.test(option[2].label) : option[2].label === 'Technical (partial)'), option);
    if (id === 'original-note') {
      const box = await screenBox(page,'#profile'); center(box,click);
      const shot = await capture('profile-menu');
      text(shot,candidate ? /Technical.*candidate/i : /Technical\s*\(partial\)/i,
        crop({x:Math.max(0,box.x-15),y:box.y-8,w:box.w+60,h:180}));
      key('Escape');
    }
    for (const profile of candidate ? ['technical'] : ['github','commonmark']) {
      await page.evaluate(() => document.querySelector('#profile').scrollIntoView({block:'center',behavior:'instant'}));
      // Select the candidate through exactly the same native control as the normal profiles.
      if (profile === 'technical') {
        center(await screenBox(page,'#profile'),click); key('End'); key('Return');
        await page.waitForFunction(() => document.querySelector('#profile').value === 'technical' && document.querySelector('#status').textContent === 'Rendered');
        await frame.waitForFunction(() => !!document.querySelector('#document .admonition'));
      } else await chooseProfile(page,profile,ui);
      check(id+' '+profile+' retained the exact source bytes', await page.evaluate(() => document.querySelector('#raw').textContent) === source);
      const prefix = id+'-'+profile;
      // Scroll for capture only. Crop a known paragraph/block out of a retained, full-display PNG.
      async function painted(label, selector, prefixText, pattern) {
        await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
        const box = await frame.evaluate((sel, pre) => {
          const el = [...document.querySelectorAll('#document '+sel)].find(el => el.textContent.startsWith(pre));
          if (!el) throw Error('Missing '+sel+' starting with '+pre);
          el.scrollIntoView({block:'center',behavior:'instant'});
          const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
        },selector,prefixText);
        const outer = await screenBox(page,'#renderer');
        const path = await capture(prefix+'-'+label);
        text(path,pattern,crop({...box,x:outer.x+box.x,y:outer.y+box.y}));
      }
      if (id === 'original-note') {
        const rendered = await frame.evaluate(() => document.querySelector('#document').innerHTML.trim());
        if (!candidate) check(prefix+' is one ordinary paragraph',rendered === '<p>:::note\nText\n:::</p>',rendered);
        await painted('note',candidate ? '.admonition' : 'p',candidate ? 'Note' : ':::note',/note\s+Text/i);
        continue;
      }
      const state = await frame.evaluate(() => {
        const root = document.querySelector('#document');
        return { labels:[...root.querySelectorAll('.admonition > :first-child')].map(e => e.textContent),
          paragraphs:[...root.querySelectorAll('p')].map(e => e.textContent), bold:[...root.querySelectorAll('strong')].map(e => e.textContent),
          list:[...root.querySelectorAll('li')].map(e => e.textContent), span:root.querySelector('p code')?.textContent,
          fence:root.querySelector('pre code')?.textContent, liveBold:root.querySelectorAll('b').length,
          nested:root.querySelector('.admonition .admonition > :first-child')?.textContent ?? null,
          images:[...root.querySelectorAll('img')].map(e => [e.alt,e.getAttribute('src')]) };
      });
      check(prefix+' has only the expected admonitions',equal(state.labels,candidate ? ['Note','Tip','Important','Warning','Tip','Caution'] : []) && state.nested === (candidate ? 'Tip' : null), state.labels);
      check(prefix+' keeps formatted bodies and literal HTML',state.paragraphs.some(p => p.includes('Read the <b>red</b> flag.')) && !state.liveBold &&
        equal(state.list,['Brass key','Spare rope']) && state.bold.includes('coat'));
      check(prefix+' consumes only matched closing lines',state.paragraphs.flatMap(p => p.split('\n')).filter(l => l === ':::').length === (candidate ? 1 : 7));
      check(prefix+' keeps prose, unknown and unclosed directives, a code span and a fence',
        ['Note: ordinary colon prose.',':::weather\nGray skies.\n:::',':::note\nNo closing line.'].every(p => state.paragraphs.includes(p)) &&
        state.span === ':::tip' && state.fence === ':::warning\nOnly sample code.\n:::\n',state);
      const resources = await page.evaluate(() => ({grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants,
        offers:[...document.querySelectorAll('#resources button[data-url]')].map(b => [b.textContent,b.dataset.url])}));
      check(prefix+' offers only the exact blocked image and has no grant', equal(state.images,[['Signal flag',null]]) && equal(resources.grants,[]) &&
        equal(resources.offers,[['Approve exact resource',f.base+'/flags/red.png']]),resources);
      for (const [label,body] of cases) {
        const marker = ':::'+label.toLowerCase();
        check(prefix+' associates '+label+' with its body',candidate ? await frame.evaluate((label,body) =>
          [...document.querySelectorAll('#document .admonition')].some(el => el.firstElementChild.textContent === label && el.children[1]?.textContent === body),label,body) :
          state.paragraphs.some(p => p.startsWith(marker+'\n'+body)));
        const bodyPattern = body.includes('<b>') ? 'Read the.*red.*flag' : body.slice(0,-1);
        await painted(label.toLowerCase(),candidate ? '.admonition' : 'p',candidate ? label : marker,new RegExp(label+'\\s+'+bodyPattern,'i'));
      }
      await painted('nested-tip',candidate ? '.admonition .admonition' : 'p',candidate ? 'Tip' : ':::tip\nUse the east gate.',/Tip\s+Use the east gate/i);
      await painted('blocked-image','.blocked-image','Image blocked:',/Image blocked:\s*Signal flag/i);
      if (candidate) {
        const press = async selector => {
          await page.evaluate(sel => document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector);
          center(await screenBox(page,selector),click);
        };
        await press('#resource-panel > summary');
        await press('#resources button[data-url]');
        const prompt = await capture('native-asset-permission');
        text(prompt,/127\.0\.0\.1/,name === 'chrome' ? '475x250+293+90' : '510x250+735+82',11);
        check('the nested PNG waits for both exact consent and native host permission',!f.requests.some(r => r.path.endsWith('.png')),{throughRequest:f.requests.length});
        if (name === 'chrome') { key('Tab'); key('Return'); }
        else {
          // Use Firefox chrome only to locate the native button. The click still comes from X11.
          const driver = page.driver; await driver.setContext('chrome');
          try {
            const point = await driver.executeScript(`const panel=document.querySelector('#addon-webext-permissions-notification');
              const r=panel.querySelector('.popup-notification-primary-button').getBoundingClientRect();
              if (panel.getAttribute('buttonlabel') !== 'Allow' || !r.width || !r.height) throw Error('No visible Allow button');
              return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`);
            click(...point);
          } finally { await driver.setContext('content'); }
        }
        await frame.waitForFunction(() => document.querySelector('.admonition[aria-label="Caution"] img')?.naturalWidth === 64);
        await press('#resource-panel > summary');
        await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
        const box = await frame.evaluate(() => {
          const img = document.querySelector('.admonition img'); img.scrollIntoView({block:'center',behavior:'instant'});
          const r=img.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
        });
        const outer = await screenBox(page,'#renderer'), shot = await capture('approved-signal-flag');
        // Sample inside the image, independent of fractional layout at its edge.
        const pixels = ink(shot,crop({x:outer.x+box.x+2,y:outer.y+box.y+2,w:box.w-4,h:box.h-4}));
        check('the approved image inside Caution paints the fixture blue',box.w === 64 && box.h === 32 && pixels.length === 60*28*3 && pixels.every((v,i) => v === [0,150,220][i%3]),box);
      }
    }
    await page.close(); await tab.close();
  }
  const expectedPaths = ['/login','/doc.md','/doc.md',...(candidate ? ['/flags/red.png'] : [])];
  const requests = f.requests.filter(r => r.path !== '/favicon.ico');
  check('fixture requests match the user actions, excluding browser favicon traffic',requests.every(r => r.method === 'GET') && equal(requests.map(r => r.path),expectedPaths),requests);
  if (candidate) {
    const png = requests.at(-1);
    check('the single approved PNG GET was anonymous',!png.cookie && !png.authorization && png.referer === null,png);
  }
}
