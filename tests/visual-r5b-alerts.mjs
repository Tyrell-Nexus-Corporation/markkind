// Compare the same installed-reader snapshot with the pinned GitHub alerts and the CommonMark control.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { center, chooseProfile, crop, ink, screenBox } from './r5a-display.mjs';

const source = await readFile(new URL('./fixtures/r5b-alerts.md', import.meta.url), 'utf8');
const labels = ['Note', 'Tip', 'Important', 'Warning', 'Caution'];
const reference = await readFile(new URL('./fixtures/upstream/r5b-github-alerts.html', import.meta.url), 'utf8');
assert.equal(createHash('sha256').update(reference).digest('hex'), '623161c73e7a273bccb47ee06f5280ec44c46c03d56e872ad34c4770237915cd');
// Only the five path outlines go to a detached canvas. Never mount the reference HTML.
const outlines = Object.fromEntries([...reference.matchAll(/<path d="([^"]+)"><\/path><\/svg>(\w+)<\/p>/g)].map(([,path,label]) => [label,path]));
assert.deepEqual(Object.keys(outlines), labels);
const bodies = [
  /The ferry runs daily\./, /Pack a dry coat\./, /Bring both items:.*A\s*ticket.*A\s*map/,
  /The <b>bell<\/b> rings at noon\./, /Check the tide table\..*Image blocked: Harbor gauge/,
  /Wind from the west\./, /This is sample code\./
];
// OCR locates the bracketed word. Check the exclamation mark and list spacing in the pixels below.
const marker = word => new RegExp(`\\[\\s*[!Il1|']{1,2}\\s*${word}\\s*\\]`);

async function titlePaint(shot, page, frame, selector, label, words) {
  const area = await screenBox(page, '#renderer');
  const {x,y,rail,textBox,masks} = await frame.evaluate((sel,area,outlines) => {
    const block = document.querySelector(sel), title = block.querySelector('.markdown-alert-title');
    const r = title.getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(title.firstChild);
    const t = range.getBoundingClientRect();
    const left = area.x+r.left, top = area.y+r.top+(r.height-16)/2, x = Math.round(left), y = Math.round(top);
    const ctx = new OffscreenCanvas(16,16).getContext('2d');
    ctx.translate(left-x, top-y);
    const masks = Object.entries(outlines).map(([name,d]) => {
      ctx.clearRect(-2,-2,20,20); ctx.fill(new Path2D(d));
      return [name,Array.from(ctx.getImageData(0,0,16,16).data.filter((_,i) => i%4===3))];
    });
    return {x,y,rail:Math.floor(area.x+block.getBoundingClientRect().left)+1, masks,
      textBox:{x:area.x+t.x-1,y:area.y+t.y-1,w:t.width+3,h:t.height+3}};
  },selector,area,outlines);
  // Use the rail and its adjacent padding as the two real endpoints for the icon ink.
  const w=x+16-rail, pixels=ink(shot,`${w}x16+${rail}+${y}`);
  const edge=[...pixels.subarray(0,3)], paper=[...pixels.subarray(15,18)];
  const span=edge.reduce((s,v,c) => s+Math.abs(v-paper[c]),0);
  assert.ok(span>0 && x-rail>5);
  const scores = masks.map(([name,mask]) => {
    let delta=0;
    for (const [i,alpha] of mask.entries()) for (let c=0;c<3;c++) {
      const actual=pixels[3*(Math.floor(i/16)*w+x-rail+i%16)+c];
      delta+=Math.abs(actual-(paper[c]+alpha/255*(edge[c]-paper[c])));
    }
    return {name,error:delta/(256*span)};
  }).sort((a,b) => a.error-b.error);
  const title = words(shot,crop(textBox),7);
  // Permit subpixel edge rounding, not an empty, solid, or wrong silhouette.
  return {title,region:`16x16+${x}+${y}`,edge,paper,scores,pass:title===label && scores[0].name===label && scores[0].error<0.12};
}

async function punctuation(shot, page, frame, selector) {
  const area = await screenBox(page, '#renderer');
  const boxes = await frame.evaluate(sel => {
    const walk = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT), boxes = [];
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      for (const m of node.data.matchAll(/\[!(\w+)\]|^A (ticket|map)$/g)) {
        const range = document.createRange();
        range.setStart(node, m.index+1); range.setEnd(node, m.index+2);
        const r = range.getBoundingClientRect();
        boxes.push({name:m[1] ?? m[2], bang:!!m[1], x:r.x, y:r.y, w:r.width, h:r.height});
      }
    }
    return boxes;
  }, selector);
  return boxes.map(b => {
    const x = Math.ceil(area.x+b.x), y = Math.floor(area.y+b.y), w = Math.floor(area.x+b.x+b.w)-x, h = Math.ceil(b.h);
    assert.ok(w >= 2 && h > 4);
    const region = `${w}x${h}+${x}+${y}`, pixels = ink(shot, region), strengths = [];
    assert.equal(pixels.length, w*h*3);
    for (let j=0; j<h; j++) {
      const row = pixels.subarray(j*w*3,(j+1)*w*3);
      strengths.push(Math.max(...row.map((v,k) => Math.abs(v-pixels[k%3]))));
    }
    // At half peak ink, a bang has a tall stem and a separate short dot. Counting
    // faint antialiased edges as strokes joins the two in Chrome's proportional font.
    const peak = Math.max(...strengths), rows = strengths.map(v => v >= Math.max(40,peak/2) ? 'X' : '.').join('');
    const bands = rows.match(/X+/g) ?? [];
    return {name:b.name, region, peak, rows, pass:b.bang ? bands.length === 2 && bands[0].length >= 2*bands[1].length : peak < 40};
  });
}

export async function alertsVisual({name, s, f, report}, ui) {
  const {capture, check, click, key, text, words, wordBox} = ui;
  f.setContent(() => source);
  report.fixture = {url:f.base+'/doc.md', sha256:createHash('sha256').update(source).digest('hex')};
  report.fixtureRequests = f.requests;
  report.readings = [];
  const tab = await s.browser.newPage();
  await tab.goto(f.base+'/login'); await tab.goto(report.fixture.url);
  const front = async tab => {
    if (name === 'chrome') await tab.bringToFront(); else await tab.focus();
    await preparePermission(s, name);
  };
  const page = await actionReader(s, name, tab, undefined, async () => { await front(tab); key('alt+shift+k'); });
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
  await front(page);
  const frame = await page.renderer();
  const tabs = () => page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
  const initialTabs = await tabs();
  const show = sel => page.evaluate(s => document.querySelector(s).scrollIntoView({block:'nearest', behavior:'instant'}), sel);
  const press = async sel => { await show(sel); center(await screenBox(page, sel), click); };

  // Scrolling only positions the full-display capture. Never substitute DOM text for the painted text check.
  async function frameBox(selector, contentOnly = false) {
    await show('#renderer');
    const rect = await frame.evaluate((sel, contentOnly) => {
      const el = document.querySelector(sel);
      el.scrollIntoView({block:'center', behavior:'instant'});
      const r = el.getBoundingClientRect(), style = getComputedStyle(el);
      const inset = side => contentOnly ? parseFloat(style['padding'+side]) + parseFloat(style['border'+side+'Width']) : 0;
      return {x:r.x+inset('Left'), y:r.y+inset('Top'), w:r.width-inset('Left')-inset('Right'), h:r.height-inset('Top')-inset('Bottom')};
    }, selector, contentOnly);
    const area = await screenBox(page, '#renderer');
    assert.ok(rect.y >= -1 && rect.y+rect.h <= area.h+1 && rect.h > 0, JSON.stringify(rect));
    return {...rect, x:area.x+rect.x, y:area.y+rect.y};
  }

  for (const profile of ['commonmark', 'github']) {
    await show('#profile'); await chooseProfile(page, profile, ui);
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), source);
    const github = profile === 'github';
    const shape = await frame.evaluate(() => {
      const root = document.querySelector('#document'), blocks = [...root.children];
      const image = root.querySelector('img'), link = root.querySelector('a');
      return {blocks:blocks.map(e => e.tagName), titles:[...root.querySelectorAll('.markdown-alert-title')].map(e => e.textContent),
        markers:[...root.querySelectorAll('blockquote > p:first-child')].map(p => p.firstChild.textContent.split('\n')[0]),
        nested:blocks[1].querySelector(':scope > blockquote > p')?.innerText.replace(/\s+/g,' '), bold:blocks[2].querySelector('strong')?.textContent,
        items:[...blocks[3].querySelectorAll('li')].map(li => li.textContent), literal:blocks[4].textContent.includes('The <b>bell</b> rings at noon.'),
        activeTags:root.querySelectorAll('b,svg').length, code:blocks.at(-1).querySelector('code')?.textContent,
        image:[root.querySelectorAll('img').length, image?.alt, image?.hasAttribute('src')],
        link:[root.querySelectorAll('a').length, link?.textContent, link?.getAttribute('data-link'), link?.getAttribute('href')]};
    });
    const expected = {blocks:['H1', ...labels.map(() => github ? 'DIV' : 'BLOCKQUOTE'), 'BLOCKQUOTE', 'PRE'], titles:github ? labels : [],
      markers:(github ? ['WARNING','WEATHER'] : ['NOTE','WARNING','TIP','IMPORTANT','WARNING','CAUTION','WEATHER']).map(k => `[!${k}]`),
      nested:'[!WARNING] The inner berth is closed.', bold:'dry coat', items:['A ticket','A map'], literal:true, activeTags:0,
      code:'> [!TIP]\n> This is sample code.\n', image:[1,'Harbor gauge',false], link:[1,'tide table','tide-table','#']};
    check(profile+' preserves the quote hierarchy, Markdown bodies and inert controls', isDeepStrictEqual(shape, expected), shape);

    for (const [i, body] of bodies.entries()) {
      const label = labels[i] ?? (i === 5 ? 'Weather' : 'Fence');
      const selector = `#document > :nth-child(${i+2})`, box = await frameBox(selector, true), region = crop(box);
      const shot = await capture(`${profile}-${label.toLowerCase()}`), seen = words(shot, region, 6);
      const icon = github && i < labels.length ? await titlePaint(shot,page,frame,selector,label,words) : undefined;
      const title = icon ? icon.title===label : marker(i === 6 ? 'TIP' : label.toUpperCase()).test(seen);
      let lines;
      if (i === 0 || i === 5) {
        const locate = re => wordBox(shot,re,...[box.w,box.h,box.x,box.y].map(Math.floor));
        const mark=locate(i === 0 ? /WARNING/ : /WEATHER/), body=locate(i === 0 ? /^inner$/i : /^Wind$/i);
        const overlap = Math.min(mark.y+mark.height,body.y+body.height)-Math.max(mark.y,body.y);
        lines = {mark,body,pass:github ? body.y >= mark.y+mark.height : overlap>0};
      }
      const glyphs = await punctuation(shot, page, frame, selector);
      const wanted = github && i < labels.length ? [] : [i === 6 ? 'TIP' : label.toUpperCase()];
      if (i === 0) wanted.push('WARNING');
      if (i === 2) wanted.push('ticket','map');
      assert.deepEqual(glyphs.map(g => g.name), wanted);
      report.readings.push({profile, label, region, seen, glyphs, title, icon, lines, body:body.test(seen),
        nested:i === 0 ? marker('WARNING').test(seen) && /The inner berth is closed\./.test(seen) : undefined});
    }

    center(await frameBox('a[data-link="tide-table"]'), click);
    await page.waitForFunction(() => !document.querySelector('#navigation').hidden);
    await show('#navigation');
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#link-target').textContent, document.querySelector('#confirm-link').href]),
      ['Document requested this destination. Open only if you trust it: '+f.base+'/tide-table', f.base+'/tide-table']);
    const prompt = await capture(profile+'-confirm-link');
    text(prompt, /Open only if you trust it.*tide-table/i, crop(await screenBox(page, '#link-target')), 7);
    await press('#dismiss-link'); await page.waitForFunction(() => document.querySelector('#navigation').hidden);
    assert.deepEqual(await tabs(), initialTabs);

    await press('#resource-panel > summary'); await page.waitForFunction(() => document.querySelector('#resource-panel').open);
    const approve = '#resources button[data-url]';
    const offer = await page.evaluate(sel => ({urls:[...document.querySelectorAll(sel)].map(b => b.dataset.url), grants:JSON.parse(document.querySelector('#diagnostics').textContent).grants}), approve);
    assert.deepEqual(offer, {urls:[f.base+'/gauge.png'], grants:[]});
    await show(approve);
    text(await capture(profile+'-resource-offer'), /Approve exact resource/i, crop(await screenBox(page, approve)), 7);
    if (github) {
      const deny = '#resources button[data-deny-url]';
      await press(deny); await page.waitForFunction(() => document.querySelector('#resources button[data-deny-url]').disabled);
      text(await capture('github-kept-blocked'), /Kept blocked/i, crop(await screenBox(page, deny)), 7);
      assert.equal(await frame.evaluate(() => document.querySelector('#document img').hasAttribute('src')), false);
    }
    await press('#resource-panel > summary');
  }
  check('one source GET; neither the tide table nor the gauge was requested',
    f.requests.filter(r => r.path === '/doc.md').length === 1 && f.requests.every(r => r.method === 'GET' && ['/login','/doc.md','/favicon.ico'].includes(r.path)), f.requests);
  for (const r of report.readings) {
    check(`${r.profile} paints ${r.label} and its body`, r.title && r.body && r.nested !== false && r.glyphs.every(g => g.pass), r);
    if (r.lines) check(`${r.profile} ${r.label} puts literal marker and body on the reference lines`, r.lines.pass, r.lines);
    if (r.icon) check(`${r.profile} ${r.label} paints the pinned icon beside the label`, r.icon.pass, r.icon);
  }
}
