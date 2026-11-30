// Definition-list semantics and painted content through the real worker and sanitizer.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual as equal } from 'node:util';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const fixtures = path => readFile(new URL('./fixtures/'+path, import.meta.url), 'utf8');
const profiles = JSON.parse(await fixtures('profiles.json'));
const seed = profiles.find(f => f.name === 'definitions and ordinary colon prose are not enabled implicitly');
const continuation = profiles.find(f => f.name === 'list continuation is not a definition list');
const field = await fixtures('r5c-definition-lists.md');
const alertControls = await fixtures('r5c-definition-alerts.md');
const rows = [['DT','Berth'],['DD','A safe place for a boat.'],['DD','The west side at dawn.'],['DT','Beacon'],['DD','A bright coastal light.']];

export async function definitionListsVisual({name, s, f, report, candidate}, ui) {
  const {capture, check, click, key, text, wordBox} = ui;
  report.packageRole = candidate ? 'local definition-lists candidate' : 'normal reader';
  report.fixtureRequests = f.requests;
  report.fixtures = {};
  const front = async tab => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s, name);
  };
  for (const [id, source, expected] of [['original-definition',seed.input,seed.github], ['list-continuation',continuation.input,continuation.github], ['alert-boundary',alertControls,null], ['harbor-glossary',field,null]]) {
    f.setContent(() => source);
    const url = f.base+'/doc.md';
    report.fixtures[id] = {url,sha256:createHash('sha256').update(source).digest('hex')};
    const tab = await s.browser.newPage();
    if (id === 'original-definition') await tab.goto(f.base+'/login');
    await tab.goto(url);
    const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
    await front(page);
    const frame = await page.renderer();
    const options = await page.evaluate(() => [...document.querySelector('#profile').options].map(o => ({label:o.label,value:o.value,disabled:o.disabled})));
    check(id+' opens in GitHub-style with the correct Technical gate',
      await page.evaluate(() => document.querySelector('#profile').value === 'github') && options.length === 3 && !options[2].disabled && options[2].value === 'technical' &&
      (candidate ? /definition lists candidate/i.test(options[2].label) : options[2].label === 'Technical (partial)'),options);
    if (id === 'original-definition') {
      const box = await screenBox(page,'#profile'); center(box,click);
      text(await capture('profile-menu'),candidate ? /Technical.*definition lists candidate/i : /Technical\s*\(partial\)/i,
        crop({x:Math.max(0,box.x-15),y:box.y-8,w:box.w+80,h:180}));
      key('Escape');
    }
    for (const profile of candidate ? ['github','technical','commonmark'] : ['github','commonmark']) {
      await page.evaluate(() => document.querySelector('#profile').scrollIntoView({block:'center',behavior:'instant'}));
      if (profile === 'technical') {
        const job = await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job);
        center(await screenBox(page,'#profile'),click); key('End'); key('Return');
        await page.waitForFunction(job => document.querySelector('#profile').value === 'technical' && document.querySelector('#status').textContent === 'Rendered' &&
          JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job > job,{},job);
      } else await chooseProfile(page,profile,ui);
      const technical = profile === 'technical', prefix = id+'-'+profile;
      check(prefix+' retained the exact source bytes',await page.evaluate(() => document.querySelector('#raw').textContent) === source);
      async function painted(label, selector, starts, pattern) {
        await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
        const box = await frame.evaluate((sel,pre) => {
          const el = [...document.querySelectorAll('#document '+sel)].find(el => el.textContent.trimStart().startsWith(pre));
          if (!el) throw Error('Missing '+sel+' starting with '+pre);
          el.scrollIntoView({block:'center',behavior:'instant'});
          const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
        },selector,starts);
        const outer = await screenBox(page,'#renderer'), path = await capture(prefix+'-'+label);
        const screen = {...box,x:outer.x+box.x,y:outer.y+box.y};
        text(path,pattern,crop(screen));
        return {path,screen};
      }
      if (id === 'alert-boundary') {
        const state = await frame.evaluate(() => ({
          labels:[...document.querySelectorAll('.markdown-alert-title')].map(e => e.textContent),
          terms:[...document.querySelectorAll('dt')].map(e => e.textContent),
          definitions:[...document.querySelectorAll('dd')].map(e => e.textContent),
          paragraphs:[...document.querySelectorAll('#document p')].map(e => e.textContent)
        }));
        check(prefix+' leaves alert markers to the alert renderer, never a definition term',
          equal(state.labels,profile === 'commonmark' ? [] : ['Note','Tip','Important']) &&
          equal(state.terms,technical ? ['Watch','Hard break term'] : []) && equal(state.definitions,technical ? ['Read the bell.','Keep these lines literal.'] : []),state);
        check(prefix+' retains missing-term text and the hard-break content',profile === 'commonmark' ?
          state.paragraphs.some(p => p.includes('[!NOTE]') && p.includes(': No term here.')) :
          state.paragraphs.includes(': No term here.') && (technical || state.paragraphs.includes('Hard break term\n: Keep these lines literal.')),state.paragraphs);
        await painted('alert-no-term',profile === 'commonmark' ? 'blockquote' : '.markdown-alert',profile === 'commonmark' ? '[!NOTE]' : 'Note',/Note.*No term here/i);
        await painted('alert-with-definition',profile === 'commonmark' ? 'blockquote' : '.markdown-alert',profile === 'commonmark' ? '[!TIP]' : 'Tip',/Tip.*Still no term.*Watch.*Read the bell/i);
        continue;
      }
      if (id !== 'harbor-glossary') {
        const html = await frame.evaluate(() => document.querySelector('#document').innerHTML.trim());
        const wanted = technical && id === 'original-definition' ? '<dl>\n<dt>Term</dt>\n<dd>definition</dd>\n</dl>\n<p>Note: ordinary prose</p>' : expected.trim();
        check(prefix+' has the exact paragraph, list or definition semantics',html === wanted,html);
        await painted('content',id === 'list-continuation' ? 'ul' : technical ? 'dl' : 'p','Term',/Term\s*:?\s*definition/i);
        continue;
      }
      const state = await frame.evaluate(() => {
        const root = document.querySelector('#document');
        return {lists:[...root.querySelectorAll('dl')].map(dl => [...dl.children].map(e => [e.tagName,e.textContent])),
          paragraphs:[...root.querySelectorAll('p')].map(e => e.textContent), bullets:[...root.querySelectorAll('li')].map(e => e.textContent),
          code:[...root.querySelectorAll('code')].map(e => e.textContent), bold:root.querySelector('strong')?.textContent,
          emphasis:root.querySelector('em')?.textContent, liveHTML:root.querySelectorAll('b,script,img[src], [onerror]').length,
          images:[...root.querySelectorAll('img')].map(e => [e.alt,e.getAttribute('src')]),
          inside:root.querySelector('.admonition dl')?.textContent.trim(),
          text:root.textContent};
      });
      check(prefix+' has only the intended semantic lists',technical ? state.lists.length === 5 && equal(state.lists[0],rows) &&
        equal(state.lists.slice(1,4),[[['DT','Outside'],['DD','Before the notice.']],[['DT','Inside'],['DD','Read the brass dial.']],[['DT','After'],['DD','Keep the gate shut.']]]) : state.lists.length === 0,state.lists);
      check(prefix+' retains ordinary colons, missing terms and definitions, and the list continuation',
        ['Note: ordinary prose.',': No term here.','Empty term\n:','Lonely term'].every(s => state.paragraphs.includes(s)) && equal(state.bullets,['Term\n: definition']));
      check(prefix+' keeps inline formatting, code spans and fences',state.bold === 'safe' && state.emphasis === 'bright' &&
        ['west','Term : code span','Fence term\n: Only sample code.\n'].every(s => state.code.includes(s)),state.code);
      check(prefix+' keeps authored HTML literal without extra images or executable nodes',state.liveHTML === 0 &&
        state.text.includes('<b>red</b>') && state.text.includes('<img src="html-leak.png" onerror="alert(1)"><script>fetch(\'script-leak\')</script>') && equal(state.images,[['Signal flag',null]]));
      check(prefix+' respects the admonition boundary',technical ? state.inside === 'Inside\nRead the brass dial.' :
        state.paragraphs.includes('Outside\n: Before the notice.\n:::note\nInside\n: Read the brass dial.\n:::\nAfter\n: Keep the gate shut.'),state.inside);
      const resources = await page.evaluate(() => ({grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants,
        offers:[...document.querySelectorAll('#resources button[data-url]')].map(b => [b.textContent,b.dataset.url])}));
      check(prefix+' offers only the exact PNG and has no resource grant',equal(resources.grants,[]) &&
        equal(resources.offers,[['Approve exact resource',f.base+'/flags/definition.png']]),resources);
      const glossary = await painted('terms',technical ? 'dl' : 'p','Berth',/Berth\s*:?\s*A safe place for a boat\.\s*:?\s*The west side at dawn\.\s*Beacon\s*:?\s*A bright coastal light\./i);
      if (technical) {
        const {path,screen:b} = glossary, bounds = [Math.ceil(b.w),Math.ceil(b.h),Math.floor(b.x),Math.floor(b.y)];
        const term = wordBox(path,/^Berth$/i,...bounds), definition = wordBox(path,/^safe$/i,...bounds), next = wordBox(path,/^Beacon$/i,...bounds);
        check('painted definitions sit below and indented from their terms',definition.x > term.x && definition.y > term.y+term.height && next.y > definition.y+definition.height,{term,definition,next});
      }
      await painted('continuation','ul','Term',/Term\s*:?\s*definition/i);
      await painted('fence','pre','Fence term',/Fence term\s*:?\s*Only sample code/i);
      await painted('boundary',technical ? '.admonition' : 'p',technical ? 'Note' : 'Outside',technical ? /Note\s+Inside\s+Read the brass dial/i : /Outside.*Before the notice.*note.*Inside.*Read the brass dial.*After.*Keep the gate shut/i);
      await painted('blocked-image','.blocked-image','Image blocked:',/Image blocked:\s*Signal flag/i);
      check(prefix+' made no document resource request',!f.requests.some(r => /\.png|script-leak/.test(r.path)),{throughRequest:f.requests.length});
    }
    if (candidate && id === 'harbor-glossary') {
      // Return to Technical with real input, then approve the resource in its definition.
      await page.evaluate(() => document.querySelector('#profile').scrollIntoView({block:'center',behavior:'instant'}));
      center(await screenBox(page,'#profile'),click); key('End'); key('Return');
      await frame.waitForFunction(() => !!document.querySelector('dd img'));
      const press = async selector => {
        await page.evaluate(sel => document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector);
        center(await screenBox(page,selector),click);
      };
      await press('#resource-panel > summary'); await press('#resources button[data-url]');
      text(await capture('native-asset-permission'),/127\.0\.0\.1/,name === 'chrome' ? '475x250+293+90' : '510x250+735+82',11);
      check('the definition image waits for both exact consent and native permission',!f.requests.some(r => r.path.endsWith('.png')));
      if (name === 'chrome') { key('Tab'); key('Return'); }
      else {
        const driver = page.driver; await driver.setContext('chrome');
        try {
          const point = await driver.executeScript(`const panel=document.querySelector('#addon-webext-permissions-notification');
            const r=panel.querySelector('.popup-notification-primary-button').getBoundingClientRect();
            if (panel.getAttribute('buttonlabel') !== 'Allow' || !r.width || !r.height) throw Error('No visible Allow button');
            return [window.mozInnerScreenX+r.x+r.width/2,window.mozInnerScreenY+r.y+r.height/2]`);
          click(...point);
        } finally { await driver.setContext('content'); }
      }
      await frame.waitForFunction(() => document.querySelector('dd img')?.naturalWidth === 64);
      await press('#resource-panel > summary');
      await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
      const box = await frame.evaluate(() => {
        const img = document.querySelector('dd img'); img.scrollIntoView({block:'center',behavior:'instant'});
        const r = img.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
      });
      const outer = await screenBox(page,'#renderer'), shot = await capture('approved-definition-image');
      const pixels = ink(shot,crop({x:outer.x+box.x+2,y:outer.y+box.y+2,w:box.w-4,h:box.h-4}));
      check('the approved PNG paints inside its semantic definition',box.w === 64 && box.h === 32 && pixels.length === 60*28*3 && pixels.every((v,i) => v === [0,150,220][i%3]),box);
    }
    await page.close(); await tab.close();
  }
  const requests = f.requests.filter(r => r.path !== '/favicon.ico');
  check('fixture GETs match only the explicit source opens and exact approval',requests.every(r => r.method === 'GET') &&
    equal(requests.map(r => r.path),['/login','/doc.md','/doc.md','/doc.md','/doc.md',...(candidate ? ['/flags/definition.png'] : [])]),requests);
  if (candidate) {
    const png = requests.at(-1);
    check('the single approved PNG request was anonymous',!png.cookie && !png.authorization && png.referer === null,png);
  }
}
