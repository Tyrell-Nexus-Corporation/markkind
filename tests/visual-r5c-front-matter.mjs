// Installed same-source front-matter controls, driven with native input on the isolated display.
import { createHash } from 'node:crypto';
import { execFileSync as exec } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const fixtures = path => readFile(new URL('./fixtures/'+path, import.meta.url),'utf8');
const seed = JSON.parse(await fixtures('profiles.json')).find(f => f.name === 'thematic break and front matter stay Markdown, never settings');

async function baselineVisual({name,s,f,report,baseline},ui) {
  const {capture,check,click,key,text} = ui;
  report.packageRole = baseline ? 'normal reader before YAML implementation' : 'normal Technical reader';
  report.fixtureRequests = f.requests;
  report.fixtures = {};
  const front = async tab => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s,name);
  };
  const source = seed.input;
  f.setContent(() => source);
  report.fixtures.seed = {url:f.base+'/doc.md',sha256:createHash('sha256').update(source).digest('hex')};
  const tab = await s.browser.newPage();
  await tab.goto(f.base+'/login'); await tab.goto(f.base+'/doc.md');
  const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
  await front(page);
  const frame = await page.renderer();
  const options = await page.evaluate(() => [...document.querySelector('#profile').options].map(o => ({label:o.label,value:o.value,disabled:o.disabled})));
  check('source metadata did not select Technical',await page.evaluate(() => document.querySelector('#profile').value) === 'github');
  check('baseline normal reader keeps Technical unavailable',options.length === 3 && options[2].disabled && options[2].label === 'Technical (not implemented)',options);
  for (const profile of ['github','commonmark']) {
    await chooseProfile(page,profile,ui);
    const html = await frame.evaluate(() => {
      const copy = document.querySelector('#document').cloneNode(true);
      for (const h of copy.querySelectorAll('[id]')) h.removeAttribute('id');
      return copy.innerHTML.trim();
    });
    check(profile+' keeps the exact ordinary Markdown interpretation',html === seed[profile].trim(),html);
    const outer = await screenBox(page,'#renderer');
    text(await capture('seed-'+profile),/profile:\s*technical/i,crop({...outer,h:250}));
    center(await screenBox(page,'#raw-toggle'),click);
    await page.waitForFunction(() => !document.querySelector('#raw-panel').hidden);
    check(profile+' raw view retains the complete source',await page.evaluate(() => document.querySelector('#raw').textContent) === source);
    text(await capture('seed-'+profile+'-raw'),/profile:\s*technical/i,crop(await screenBox(page,'#raw')));
    center(await screenBox(page,'#raw-toggle'),click);
  }
  check('baseline only requested the login and source',equal(f.requests.filter(r => r.path !== '/favicon.ico').map(r => [r.method,r.path]),[['GET','/login'],['GET','/doc.md']]),f.requests);
  await page.close(); await tab.close();
}

export async function frontMatterVisual(context,ui) {
  if (context.baseline) return baselineVisual(context,ui);
  const {name,s,f,report,candidate} = context;
  const {capture,check,click,key,text,wordBox,input} = ui;
  check('native chooser has a private home and bus',!!process.env.MARKKIND_PICKER_HOME && process.env.HOME === process.env.MARKKIND_PICKER_HOME);
  report.packageRole = candidate ? 'local combined Technical candidate' : 'normal Technical reader';
  report.fixtureRequests = f.requests; report.fixtures = {};
  const field = await fixtures('r5c-front-matter.md');
  const cases = [['seed',seed.input],['combined',field],
    ['malformed','---\ntitle: [broken\n---\n# Safe body\n'],
    ['aliases','---\nbase: &a [one]\ncopy: *a\n---\n# Safe body\n'],
    ['over-limit','---\n#'+ 'x'.repeat(17000)+'\ntitle: Too large\n---\n# Safe body\n'],
    ['unclosed','---\ntitle: Unclosed\n![leak](unclosed.png)\n# Retained body\n'],
    ['deep','---\nx: '+ '['.repeat(2000)+'leaf'+']'.repeat(2000)+'\n---\n# Safe body\n'],
    ['unicode','---\ntitle: "Before\u2028---\u2028After\u2029---\u2029End ![hidden](unicode-hidden.png)"\n---\n# Safe body\n'],
    ['trailing-comma','---\ntitle: Trailing comma\nitems: ['+Array(128).fill('a').join(',')+',]\n---\n# Safe body\n'],
    ['implicit-depth','---\ntitle: Deep implicit maps\nx: [a: [b: [c: [d: [e: [f: z]]]]]]\n---\n# Safe body\n'],
    ['implicit-entries','---\nx: ['+Array(128).fill('k: v').join(',')+']\n---\n# Safe body\n'],
    ['duplicate-core-keys','---\ntitle: Duplicate numeric keys\n0xA: one\n10: two\n---\n# Safe body\n'],
    ['nonblank-space','---\n\u00A0\n']];
  const expectedRequests = ['/login'];
  const front = async tab => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s,name);
  };
  for (const [id,source] of cases) {
    f.setContent(() => source); expectedRequests.push('/doc.md');
    report.fixtures[id] = {url:f.base+'/doc.md',sha256:createHash('sha256').update(source).digest('hex')};
    const tab = await s.browser.newPage();
    if (id === 'seed') await tab.goto(f.base+'/login');
    await tab.goto(f.base+'/doc.md');
    const page = await actionReader(s,name,tab,undefined,async () => { await front(tab); key('alt+shift+k'); });
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
    await front(page);
    const frame = await page.renderer();
    const press = async selector => {
      await page.evaluate(sel => document.querySelector(sel).scrollIntoView({block:'center',behavior:'instant'}),selector);
      center(await screenBox(page,selector),click);
    };
    async function select(profile) {
      await page.evaluate(() => document.querySelector('#profile').scrollIntoView({block:'center',behavior:'instant'}));
      if (profile !== 'technical') return chooseProfile(page,profile,ui);
      if (await page.evaluate(() => document.querySelector('#profile').value) === profile) return;
      const job=await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job);
      await press('#profile'); key('End'); key('Return');
      await page.waitForFunction(job => document.querySelector('#profile').value === 'technical' && document.querySelector('#status').textContent === 'Rendered' &&
        JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job > job,{},job);
    }
    async function painted(label,selector,pattern,contains='',psm=6) {
      await page.evaluate(() => document.querySelector('#renderer').scrollIntoView({block:'center',behavior:'instant'}));
      const box=await frame.evaluate((sel,part) => {
        const el=[...document.querySelectorAll('#document '+sel)].find(el => el.textContent.includes(part));
        if (!el) throw Error('Missing '+sel+' '+part);
        el.scrollIntoView({block:'center',behavior:'instant'});
        const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};
      },selector,contains);
      const outer=await screenBox(page,'#renderer'), screen={...box,x:outer.x+box.x,y:outer.y+box.y}, path=await capture(id+'-'+label);
      (report.regions ??= []).push({label:id+'-'+label,selector,screen});
      if (pattern) text(path,pattern,crop(screen),psm);
      return {path,screen};
    }
    async function raw(expected,label) {
      await press('#raw-toggle'); await page.waitForFunction(() => !document.querySelector('#raw-panel').hidden);
      const shown=await page.evaluate(() => document.querySelector('#raw').textContent);
      check(label+' preserves the entire original source',shown === expected,{expectedSHA256:createHash('sha256').update(expected).digest('hex'),actualSHA256:createHash('sha256').update(shown).digest('hex')});
      const box=await screenBox(page,'#raw-panel');
      text(await capture(id+'-'+label+'-raw'),expected.includes('base: &a') ? /base:\s*&a/i : /title:|profile:/i,crop({...box,h:Math.min(box.h,300)}));
      await press('#raw-toggle'); await page.waitForFunction(() => !document.querySelector('#renderer').hidden);
    }
    check(id+' opens with the trusted GitHub default, never metadata settings',await page.evaluate(() => document.querySelector('#profile').value) === 'github');
    const options=await page.evaluate(() => [...document.querySelector('#profile').options].map(o=>({label:o.label,value:o.value,disabled:o.disabled})));
    check(id+' exposes Technical only through the trusted menu',options.length === 3 && !options[2].disabled && options[2].value === 'technical' &&
      options[2].label === (candidate ? 'Technical (front matter candidate)' : 'Technical (partial)'),options);
    if (id === 'seed') {
      text(await capture('reader-before-profile'),/GitHub.style.*partial/i);
      await press('#profile');
      text(await capture('profile-menu'),candidate ? /Technical.*front matter candidate/i : /Technical.*partial/i); key('Escape');
    }
    const theme=await page.evaluate(() => document.documentElement.dataset.theme);
    for (const profile of id === 'seed' || id === 'combined' ? ['github','technical','commonmark'] : ['technical']) {
      await select(profile);
      const technical=profile === 'technical', prefix=id+'-'+profile;
      check(prefix+' keeps original source and trusted settings',await page.evaluate(() => document.querySelector('#raw').textContent) === source &&
        await page.evaluate(() => document.documentElement.dataset.theme) === theme);
      const state=await frame.evaluate(() => {
        const root=document.querySelector('#document'), meta=root.querySelector('.front-matter,.front-matter-error');
        return {metadata:meta?.querySelector('pre')?.textContent ?? null,diagnostic:meta?.querySelector('p')?.textContent ?? null,
          metadataActive:meta?.querySelectorAll('img,a,math,script,style,svg,[data-link],[data-math],[data-resource]').length ?? 0,
          terms:[...root.querySelectorAll('dt')].map(n=>n.textContent),admonitions:root.querySelectorAll('.admonition').length,
          headings:[...root.querySelectorAll('h1,h2')].map(n=>n.textContent),body:root.textContent,
          table:root.querySelectorAll('table').length,math:root.querySelectorAll('math').length,diagram:root.querySelectorAll('.mermaid-image').length,
          refs:[...root.querySelectorAll('a[data-link]')].map(a=>a.dataset.link),note:!!root.querySelector('[data-footnote="1:1"]'),
          alerts:[...root.querySelectorAll('.markdown-alert-title')].map(n=>n.textContent),hr:root.querySelectorAll('hr').length};
      });
      if (id === 'seed') {
        if (technical) {
          check(prefix+' shows the seed as inert metadata',state.metadata === 'profile: technical\n' && state.metadataActive === 0 && state.headings.length === 0,state);
          await painted(profile+'-metadata','.front-matter',/Document metadata.*profile:\s*technical/i);
        } else {
          const html=await frame.evaluate(() => { const copy=document.querySelector('#document').cloneNode(true); for(const h of copy.querySelectorAll('[id]')) h.removeAttribute('id'); return copy.innerHTML.trim(); });
          check(prefix+' is byte-for-text identical to the baseline Markdown output',html === seed[profile].trim(),html);
          await painted(profile+'-ordinary','h2',/profile:\s*technical/i);
        }
        await raw(source,profile); continue;
      }
      if (id !== 'combined') {
        if (id === 'unicode' || id === 'trailing-comma') {
          check(prefix+' keeps the complete valid YAML inert',state.metadata === source.slice(4,source.lastIndexOf('\n---')+1) &&
            state.diagnostic === 'Document metadata' && state.metadataActive === 0 && equal(state.headings,['Safe body']),state);
          await painted('valid-metadata','.front-matter',id === 'unicode' ? /Document metadata.*Before.*After.*End/i : /Document metadata.*Trailing comma/i);
          await painted('body','h1',/Safe body/);
          check(prefix+' has no metadata resource offers',await page.evaluate(() => document.querySelectorAll('#resources button[data-url]').length) === 0);
          await raw(source,id); continue;
        }
        const reason={malformed:/Malformed/,aliases:/anchors and aliases/, 'over-limit':/16 KiB/, unclosed:/Missing closing/,deep:/nesting/,
          'implicit-depth':/nesting/,'implicit-entries':/collection limit/,'duplicate-core-keys':/Malformed/,'nonblank-space':/Missing closing/}[id];
        const expected=id === 'unclosed' || id === 'nonblank-space' ? source : source.slice(0,source.indexOf('\n# Safe body')+1);
        check(prefix+' preserves unsupported YAML with a diagnostic and no active metadata',state.metadata === expected && reason.test(state.diagnostic) && state.metadataActive === 0,state.diagnostic);
        await painted('diagnostic','.front-matter-error > p',reason);
        if (id === 'unclosed') await painted('retained-body','.front-matter-error pre',/Retained body/i);
        else if (id !== 'nonblank-space') await painted('body','h1',/Safe body/);
        check(prefix+' has no metadata resource offers',await page.evaluate(() => document.querySelectorAll('#resources button[data-url]').length) === 0);
        if (id === 'malformed' || id === 'aliases' || id === 'unclosed') await raw(source,id);
        continue;
      }
      check(prefix+' has the intended combined profile semantics',technical ? state.metadata === field.slice(4,field.indexOf('\n---',4)+1) && state.metadataActive === 0 && equal(state.terms,['Berth']) && state.admonitions === 1 : state.metadata === null && state.terms.length === 0 && state.admonitions === 0,state);
      check(prefix+' retains the GitHub additions only in the two opted-in profiles',state.table === (profile === 'commonmark' ? 0 : 1) &&
        state.math === (profile === 'commonmark' ? 0 : technical ? 1 : 2) && state.diagram === (profile === 'commonmark' ? 0 : 1) &&
        equal(state.alerts,profile === 'commonmark' ? [] : ['Tip']) && state.note === (profile !== 'commonmark'),state);
      const offers=await page.evaluate(() => ({urls:[...document.querySelectorAll('#resources button[data-url]')].map(b=>b.dataset.url),grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants}));
      check(prefix+' keeps resource approval separate from metadata and the profile',equal(offers.grants,[]) && equal(offers.urls,[f.base+(technical ? '/flags/front-matter.png' : '/metadata-markdown.png')]),offers);
      if (technical) {
        check('combined Technical resolves the shared reference and body thematic break',state.refs.includes('guide/tides') && state.hr === 1 && state.body.includes('title: Fence sample'),state.refs);
        await painted('technical-metadata','.front-matter',/Document metadata.*Harbor handbook.*profile:\s*commonmark.*permissions:\s*all/i);
        const shot=await painted('technical-definition','.admonition',/Note.*Berth.*A safe place for a boat.*brass bell.*guide.*Image blocked.*Signal flag/i);
        const b=shot.screen, bounds=[Math.ceil(b.w),Math.ceil(b.h),Math.floor(b.x),Math.floor(b.y)];
        const term=wordBox(shot.path,/^Berth$/i,...bounds), body=wordBox(shot.path,/^safe$/i,...bounds);
        check('the combined definition paints below and indented from its term',body.y > term.y+term.height && body.x > term.x,{term,body});
        await painted('technical-math','p',/The depth is/i,'The depth is');
        await frame.waitForFunction(() => document.querySelector('.mermaid-image')?.naturalWidth > 0);
        const chart=await painted('technical-diagram','.mermaid-image',null), c=chart.screen;
        // Fixed node interiors for this pinned two-node chart. Borders confuse sparse OCR.
        for (const [label,x] of [['Dock',28],['Boat',258]]) text(chart.path,new RegExp('^'+label+'$'),
          crop({x:c.x+c.w*x/426,y:c.y+c.h*18/65,w:c.w*140/426,h:c.h*30/65}),7);
        await painted('technical-fence','pre',/title:\s*Fence sample/i,'title: Fence sample');
      } else {
        await painted(profile+'-heading','h1',/Harbor watch/i);
        await painted(profile+'-ordinary-directive','p',/note.*Berth/i,':::note');
      }
      await raw(source,profile);
    }
    if (id === 'combined') {
      await select('technical');
      await press('#resource-panel > summary'); await press('#resources button[data-deny-url]');
      check('Keep blocked makes no PNG request',!f.requests.some(r=>r.path.endsWith('.png')));
      text(await capture('exact-resource-kept-blocked'),/Kept blocked/i,crop(await screenBox(page,'#resources')));
      await press('#resources button[data-url]');
      text(await capture('native-asset-permission'),/127\.0\.0\.1/,name === 'chrome' ? '475x250+293+90' : '510x250+735+82',11);
      check('the combined image still waits for browser permission',!f.requests.some(r=>r.path.endsWith('.png')));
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
      expectedRequests.push('/flags/front-matter.png');
      await frame.waitForFunction(() => document.querySelector('dd img')?.naturalWidth === 64);
      await press('#resource-panel > summary');
      const approved=await painted('approved-image','dd',/brass bell.*guide/i);
      const box=await frame.evaluate(() => { const r=document.querySelector('dd img').getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; });
      const outer=await screenBox(page,'#renderer'), pixels=ink(approved.path,crop({x:outer.x+box.x+2,y:outer.y+box.y+2,w:box.w-4,h:box.h-4}));
      check('only the approved PNG paints inside the definition',box.w === 64 && box.h === 32 && pixels.length === 60*28*3 && pixels.every((v,i)=>v === [0,150,220][i%3]),box);
      const revision=await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job);
      await press('#refresh');
      await page.waitForFunction(job => document.querySelector('#status').textContent === 'Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job > job,{},revision);
      check('refresh retains Technical, its metadata, source and exact grant',await page.evaluate(() => document.querySelector('#profile').value) === 'technical' &&
        await page.evaluate(() => document.querySelector('#raw').textContent) === source && await frame.evaluate(() => document.querySelector('dd img')?.naturalWidth) === 64);
      await press('#resource-panel > summary'); await press('#revoke'); await press('#resource-panel > summary');
      await press('#refresh'); await frame.waitForFunction(() => !!document.querySelector('dd .blocked-image') && !document.querySelector('dd img[src]'));
      await painted('revoked-image','.blocked-image',/Image blocked.*Signal flag/i);
      check('refresh after revocation never restores an image grant',equal(await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).grants),[]));

      // Web capture may consume an encoding marker; use real selected bytes to test one and two BOMs.
      for (const count of [1,2]) {
        const label=count === 1 ? 'bom' : 'double-bom', filename=`front-matter-${label}.md`;
        const snapshot='\uFEFF'.repeat(count)+'---\r\ntitle: BOM harbor\r\n---\r\n# Snapshot body\r\n';
        const selected=join(dirname(f.file),filename); await writeFile(selected,snapshot);
        report.fixtures[label]={sha256:createHash('sha256').update(snapshot).digest('hex'),transport:'native selected-file snapshot'};
        await front(page); await page.evaluate(() => document.querySelector('#file').scrollIntoView({block:'center',behavior:'instant'}));
        const browserWindow=Number(input('getwindowfocus').toString().trim());
        center(await screenBox(page,'.file-picker'),click); const picker=await capture('native-'+label+'-chooser');
        const windows=input('search','--onlyvisible','--name','.').toString().trim().split(/\s+/).map(id=>{
          const props=exec('xprop',['-id',id,'_NET_WM_WINDOW_TYPE','WM_TRANSIENT_FOR'],{encoding:'utf8'});
          return {id,parent:Number(props.match(/window id # (0x[\da-f]+)/i)?.[1]),dialog:props.includes('_NET_WM_WINDOW_TYPE_DIALOG')};
        });
        const dialogs=windows.filter(w=>w.dialog && w.parent===browserWindow);
        check(label+' file chooser belongs to the isolated browser',dialogs.length === 1,windows);
        input('windowfocus',dialogs[0].id); text(picker,/Cancel/i,'1400x1200+0+0',11);
        key('ctrl+l'); input('type','--clearmodifiers','--delay','2','--',selected);
        text(await capture('native-'+label+'-selection'),new RegExp('front[—–-]matter[—–-]'+(count === 2 ? 'double[—–-]' : '')+'bom\\.md','i'),'1120x55+160+0',6); key('Return');
        await page.waitForFunction(filename => document.querySelector('#document-name').textContent === filename && document.querySelector('#status').textContent === 'Rendered',{},filename);
        await front(page);
        check('a new open resets the prior Technical override',await page.evaluate(() => document.querySelector('#profile').value) === 'github');
        for (const profile of count === 1 ? ['github','commonmark'] : ['github','commonmark','technical']) {
          await select(profile);
          check(label+' '+profile+' preserves ordinary Markdown without metadata',await frame.evaluate(count =>
            !document.querySelector('.front-matter,.front-matter-error') && document.querySelector('#document h1')?.textContent === 'Snapshot body' &&
            (count === 1 ? document.querySelector('#document').firstElementChild?.tagName === 'HR' : document.querySelector('#document h2')?.textContent === '---\ntitle: BOM harbor'),count));
          await painted(label+'-'+profile+'-ordinary','h2',/title:\s*BOM harbor/i);
          await raw(snapshot,label+'-'+profile);
        }
        if (count === 1) {
          await select('technical'); await painted('bom-metadata','.front-matter',/Document metadata.*BOM harbor/i);
          await raw(snapshot,'bom-crlf');
        }
        check('the selected '+label+' snapshot grants no sibling access',equal(await page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).grants),[]));
      }
    }
    await page.close(); await tab.close();
  }
  const requests=f.requests.filter(r=>r.path !== '/favicon.ico');
  check('only explicit source opens and the exact approved PNG were requested',equal(requests.map(r=>r.path),expectedRequests) && requests.every(r=>r.method === 'GET'),requests);
  const png=requests.find(r=>r.path === '/flags/front-matter.png');
  check('the approved PNG request was anonymous with no referrer',!!png && !png.cookie && !png.authorization && png.referer === null,png);
}
