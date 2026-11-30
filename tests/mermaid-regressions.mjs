// Exercise SVG images and interruption through installed packages, never a web-page substitute.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const samples = JSON.parse(await readFile(new URL('./fixtures/mermaid.json', import.meta.url), 'utf8'));
const fence = source => '```mermaid\n' + source + '\n```\n';
const simple = fence('flowchart LR\nA[Start 日本語] --> B[Finish]');
export async function mermaidRegressions({ name, page, browser, fixture, check, waitStatus, facts }) {
  const frame = await page.renderer();
  let revision = 0;
  const update = async body => {
    await frame.evaluate(() => getSelection()?.removeAllRanges());
    const title = `Mermaid fixture ${++revision}`;
    await writeFile(fixture.file, `# ${title}\n\n${body}`);
    await page.click('#refresh');
    await frame.waitForFunction(title => document.querySelector('h1')?.textContent === title, {}, title);
  };
  const images = async count => frame.waitForFunction(count => {
    const nodes = [...document.querySelectorAll('.mermaid-image')];
    return nodes.length === count && nodes.every(node => node.complete && node.naturalWidth > 0 && node.getBoundingClientRect().height > 0);
  }, {}, count);
  const select = async profile => page.evaluate(profile => {
    const node = document.querySelector('#profile'); node.value = profile; node.dispatchEvent(new Event('change'));
  }, profile);
  const theme = async value => {
    await page.evaluate(value => { const node = document.querySelector('#theme'); node.value = value; node.dispatchEvent(new Event('change')); }, value);
    await frame.waitForFunction(value => document.documentElement.dataset.theme === value, {}, value);
  };
  const replaceOutput = async payloads => frame.evaluate(payloads => {
    const Native = Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args); window.Worker = Native;
        this.addEventListener('message', event => {
          if (event.data.kind === 'result') event.data.mermaid = payloads.map(svg => ({ kind: 'svg', light: svg, dark: svg }));
        });
      }
    };
  }, payloads);
  const hold = async () => frame.evaluate(() => {
    const Native = Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args); window.Worker = Native;
        this.addEventListener('message', event => {
          if (event.data.kind === 'result' && !window.releaseMermaidResult) {
            event.stopImmediatePropagation();
            window.releaseMermaidResult = () => { this.dispatchEvent(new MessageEvent('message', { data: event.data })); delete window.releaseMermaidResult; };
          }
        });
      }
    };
  });
  await check('seven bundled Mermaid families decode as inert SVG images in light and dark themes', async () => {
    const before = fixture.requests.length;
    await update(samples.map(sample => `## ${sample.name}\n\n${fence(sample.source)}`).join('\n'));
    await images(7);
    const observed = await frame.evaluate(() => [...document.querySelectorAll('.mermaid-image')].map(node => ({ width: node.naturalWidth, height: node.naturalHeight, alt: node.alt })));
    assert.equal(await frame.evaluate(() => document.querySelectorAll('#document svg').length), 0);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid details summary').length), 7);
    for (const item of observed) { assert.ok(item.width <= 4096 && item.height <= 4096); assert.ok(item.alt.length); }
    await theme('light'); await images(7);
    const light = await frame.evaluate(() => [...document.querySelectorAll('.mermaid-image')].map(node => node.src));
    assert.match(decodeURIComponent(light[0]), /Start 日本語/);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image[data-mermaid-theme="light"]').length), 7);
    await page.evaluate(() => { document.querySelector('#advanced').open = false; document.querySelector('#resource-panel').open = false; scrollTo(0, 0); });
    await frame.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `test-results/${name}-mermaid-light.png` });
    await theme('dark'); await images(7);
    const dark = await frame.evaluate(() => [...document.querySelectorAll('.mermaid-image')].map(node => node.src));
    for (const [index, src] of dark.entries()) assert.notEqual(src, light[index]);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image[data-mermaid-theme="dark"]').length), 7);
    await page.screenshot({ path: `test-results/${name}-mermaid-dark.png` });
    await theme('light'); await images(7);
    assert.equal(await frame.evaluate(() => [...document.querySelectorAll('.mermaid-image')].every(node => node.dataset.mermaidTheme === 'light')), true);
    await frame.evaluate(() => { const summary = document.querySelector('.mermaid summary'); summary.focus(); summary.click(); });
    assert.equal(await frame.evaluate(() => document.querySelector('.mermaid details').open), true);
    assert.match(await frame.evaluate(() => document.querySelector('.language-mermaid').textContent), /Start 日本語/);
    assert.equal(fixture.requests.length, before);
    return { families: samples.map(x => x.name), images: observed, requests: 0 };
  });
  await check('Mermaid is disabled in CommonMark and cannot change the selected profile', async () => {
    await update(simple); await images(1);
    await select('commonmark');
    await frame.waitForFunction(() => !document.querySelector('.mermaid-image') && !!document.querySelector('.language-mermaid'));
    await update(simple + '\n---\nprofile: github\n---\n');
    assert.equal(await page.evaluate(() => document.querySelector('#profile').value), 'commonmark');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await select('github'); await images(1);
  });
  await check('Mermaid directives, links, images, CSS resources and malformed syntax preserve source without requests', async () => {
    const before = fixture.requests.length;
    const bad = [
      '%%{init: {"securityLevel":"loose","themeCSS":"@import url(' + fixture.base + '/css)"}}%%\nflowchart LR\nA-->B',
      '---\nconfig:\n  securityLevel: loose\n---\nflowchart LR\nA-->B',
      `flowchart LR\nA-->B\nclick A "${fixture.base}/mermaid-link"`,
      `flowchart LR\nA@{img: "${fixture.base}/mermaid-image.png"}`,
      `flowchart LR\nA-->B\nstyle A fill:url(${fixture.base}/mermaid-fill)`,
      `!include ${fixture.base}/mermaid-include`,
      'mindmap\n  root((Broken',
      'flowchart LR\nA-->'
    ];
    await update(bad.map(fence).join('\n') + '\n' + simple + '\n$x$'); await images(1);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.engine-unavailable').length), bad.length);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.language-mermaid').length), bad.length + 1);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 1);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('#document a,#document svg,#document iframe,#document script').length), 0);
    await delay(200); assert.equal(fixture.requests.length, before);
    return { rejectedSources: bad.length, requests: 0 };
  });
  await check('Mermaid count, source and graph-work limits retain source and recover', async () => {
    await update(fence('x'.repeat(8193)) + '\n' + simple.repeat(17)); await images(16);
    assert.equal(await frame.evaluate(() => [...document.querySelectorAll('figcaption')].filter(node => node.textContent.includes('Mermaid limit exceeded')).length), 2);
    await update(fence('flowchart LR\n' + Array.from({ length: 257 }, (_, i) => `A${i}-->A${i + 1}`).join('\n')) + '\n' + simple); await images(1);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.engine-unavailable').length), 1);
    const controls = (await facts()).controls;
    await page.click('#ping'); assert.equal((await facts()).controls, controls + 1);
  });
  await check('bounded bundled-icon scales, inherited colors and font lengths survive the real insertion boundary', async () => {
    const observations=[];
    for(const [scale,fontSize] of [[.5,128],[.38,67.75]]){
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g color="#546e7a" transform="translate(10 10) scale(${scale},${scale})"><rect width="190" height="190" fill="rgba(255, 193, 7, 0.15)"/><path d="M0 0L100 0L50 60Z" fill="currentColor" clip-rule="evenodd" aria-hidden="true"/><text x="20" y="180" font-size="${fontSize}px">X</text></g><g transform="scale(.001)"><g transform="scale(.001)"><rect width="1" height="1"/></g></g></svg>`;
      await replaceOutput([svg]);await update(simple);await images(1);
      const observed=await frame.evaluate(({scale,fontSize})=>{
        const image=document.querySelector('.mermaid-image'),svg=decodeURIComponent(image.src.slice(image.src.indexOf(',')+1));
        const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),canvas=document.createElement('canvas');canvas.width=canvas.height=200;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
        const pixel=(x,y)=>[...ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data];
        const bytes=ctx.getImageData(0,0,200,200).data,xs=[],ys=[];
        for(let y=2;y<200;y++)for(let x=2;x<200;x++){const i=(y*200+x)*4;if(bytes[i+3]>150&&bytes[i]<20&&bytes[i+1]<20&&bytes[i+2]<20){xs.push(x);ys.push(y);}}
        ctx.font=`${fontSize*scale}px system-ui, sans-serif`;const glyph=ctx.measureText('X');
        return {scale,fontSize,color:doc.querySelector('g').getAttribute('color'),length:doc.querySelector('text').getAttribute('font-size'),rule:doc.querySelector('path').getAttribute('clip-rule'),hidden:doc.querySelector('[aria-hidden]')!==null,
          solid:pixel(10+50*scale,10+20*scale),alpha:pixel(10+150*scale,10+80*scale),outside:pixel(12+190*scale,10+80*scale),
          glyph:{width:Math.max(...xs)-Math.min(...xs)+1,height:Math.max(...ys)-Math.min(...ys)+1,expectedWidth:glyph.actualBoundingBoxLeft+glyph.actualBoundingBoxRight,expectedHeight:glyph.actualBoundingBoxAscent+glyph.actualBoundingBoxDescent}};
      },{scale,fontSize});
      assert.equal(observed.color,'#546e7a');assert.equal(observed.length,String(fontSize));assert.equal(observed.rule,'evenodd');assert.equal(observed.hidden,false);
      assert.deepEqual(observed.solid,[...['54','6e','7a'].map(n=>parseInt(n,16)),255]);
      assert.ok(observed.alpha.every((v,i)=>Math.abs(v-[255,193,7,255*.15][i])<=2));assert.equal(observed.outside[3],0);
      assert.ok(Math.abs(observed.glyph.width-observed.glyph.expectedWidth)<=3&&Math.abs(observed.glyph.height-observed.glyph.expectedHeight)<=3,'Scaled text glyph has the wrong painted size');
      assert.equal(await frame.evaluate(()=>document.querySelectorAll('#document svg').length),0);observations.push(observed);
    }
    return {observations};
  });
  await check('hostile SVG output is rejected at the real insertion boundary without active markup or requests', async () => {
    const wrap = text => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${text}</svg>`;
    const bad = [
      wrap('<script>parent.postMessage({kind:"attack"},"*")</script>'),
      wrap(`<image href="${fixture.base}/svg-image"/>`),
      wrap(`<use href="${fixture.base}/svg-use#x"/>`),
      wrap(`<a href="${fixture.base}/svg-link"><text>link</text></a>`),
      wrap(`<foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="${fixture.base}/svg-html"/></foreignObject>`),
      wrap(`<style>@import url(${fixture.base}/svg-css);</style>`),
      wrap(`<rect fill="url(${fixture.base}/svg-paint)"/>`),
      wrap(`<rect style="fill:url(${fixture.base}/svg-style)"/>`),
      wrap('<rect onclick="alert(1)"/>'),
      wrap('<animate attributeName="x" values="0;100" repeatCount="indefinite"/>'),
      wrap('<filter><feTurbulence baseFrequency=".01" numOctaves="999"/></filter>'),
      wrap('<text xmlns="http://www.w3.org/1999/xhtml">wrong namespace</text>'),
      wrap('<svg viewBox="0 0 100 100"><text>nested</text></svg>'),
      wrap('<rect width="1e99" height="1"/>'),
      wrap('<rect transform="scale(999999)"/>'),
      ...['0','-1','1.0001','1,2','2,1','NaN','1e999','1,1,1','.5.5','.5+1','1px','1%','\u00a0.5'].map(value=>wrap(`<rect transform="scale(${value})"/>`)),
      ...['1.','1.,.5','1e-39','1e-320','0.0000000000000000000000000000000000000000001','1e-7','',',.5','.5,','.5,,.5','-0','1e-400'].map(value=>wrap(`<rect transform="translate(50 0) scale(${value})"/>`)),
      wrap('<g transform="scale(.001)"><g transform="scale(.001)"><rect width="10" height="10" transform="scale(.1)"/></g></g>'),
      ...['67.px','67.','128.','0.99','16,'].map(value=>wrap(`<text font-size="${value}">size</text>`)),
      wrap(`<g color="url(${fixture.base}/svg-color)"><path d="M0 0L20 20" stroke="currentColor"/></g>`),
      ...['rgb(256,0,0)','rgb(-1,0,0)','rgba(0,0,0,1.01)','rgba(0,0,0,-.01)','rgb(10%,0,0)','rgb(calc(1 + 2),0,0)','rgba(0,0,0)','rgb(0,0,0,1)'].map(value=>wrap(`<rect fill="${value}"/>`)),
      wrap('<path d="M0 0L20 20" clip-rule="url(#external)"/>'),
      wrap('<text font-size="128.01">large</text>'),
      wrap('<path d="M0 0L1e99 1"/>'),
      wrap('<text font-size="999999">large</text>'),
      wrap('<path d="M0 0' + 'L1 1'.repeat(1100) + '"/>'),
      wrap('<g>'.repeat(34) + '<text>deep</text>' + '</g>'.repeat(34)),
      wrap('<rect/>'.repeat(2048)),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 999999 1"/>',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0 100"/>',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 NaN 100"/>',
      '<!DOCTYPE svg SYSTEM "' + fixture.base + '/svg-doctype">' + wrap('<text>DTD</text>'),
      wrap('<text>unclosed'),
      wrap('<text>root</text>') + '<svg xmlns="http://www.w3.org/2000/svg"/>',
      wrap(`<rect xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${fixture.base}/svg-xlink"/>`)
    ];
    const before = fixture.requests.length;
    for (let start = 0; start < bad.length; start += 8) {
      const batch = bad.slice(start, start + 8);
      await replaceOutput(batch); await update(simple.repeat(batch.length));
      assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
      assert.equal(await frame.evaluate(() => document.querySelectorAll('.engine-unavailable').length), batch.length);
      assert.deepEqual(await frame.evaluate(()=>[...document.querySelectorAll('.engine-unavailable figcaption')].map(n=>n.textContent)),Array(batch.length).fill('Mermaid output failed the SVG safety checks. Source retained.'));
      assert.equal(await frame.evaluate(() => document.querySelectorAll('#document svg,#document script,#document iframe,#document [style],#document [href],#document [onclick]').length), 0);
      assert.equal(await frame.evaluate(() => document.querySelectorAll('.language-mermaid').length), batch.length);
    }
    await delay(200); assert.equal(fixture.requests.length, before);
    await update(simple); await images(1);
    return { hostileOutputCases: bad.length, requests: 0 };
  });
  await check('oversized Mermaid worker messages are rejected and the deadline clears them before recovery', async () => {
    await replaceOutput(['x'.repeat(65537)]);
    await writeFile(fixture.file, '# Oversized Mermaid output\n\n' + simple); await page.click('#refresh');
    await waitStatus('Render deadline exceeded; worker terminated');
    await delay(1200);
    assert.equal(await page.evaluate(() => document.querySelector('#status').textContent), 'Render deadline exceeded; worker terminated');
    assert.equal(await page.evaluate(() => document.querySelector('#pause').textContent), 'Resume live reload');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await update(simple); await images(1);
  });
  await check('worker failure pauses automatic retries and explicit refresh recovers identical source', async () => {
    await frame.evaluate(() => {
      const Native = Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args); window.Worker = Native;
          this.addEventListener('message', event => { if (event.data.kind === 'result') event.data.kind = 'error'; });
        }
      };
    });
    await writeFile(fixture.file, '# Failed worker\n\n' + simple); await page.click('#refresh');
    await waitStatus('Renderer worker failed'); await delay(1200);
    assert.equal(await page.evaluate(() => document.querySelector('#status').textContent), 'Renderer worker failed');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await page.click('#refresh'); await images(1);
  });
  await check('Mermaid remains selectable while a newer diagram waits for Apply update', async () => {
    await update(simple); await images(1);
    const previous = await frame.evaluate(() => document.querySelector('.mermaid-image').src);
    await frame.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('h1')); getSelection().removeAllRanges(); getSelection().addRange(range); });
    await writeFile(fixture.file, '# Pending Mermaid\n\n' + fence('flowchart LR\nC[New diagram] --> D[Next]')); await page.click('#refresh');
    await page.waitForFunction(() => !document.querySelector('#apply-update').hidden);
    assert.equal(await frame.evaluate(() => document.querySelector('.mermaid-image').src), previous);
    await theme('dark'); await images(1);
    await page.click('#apply-update');
    await frame.waitForFunction(() => document.querySelector('h1')?.textContent === 'Pending Mermaid'); await images(1);
    assert.notEqual(await frame.evaluate(() => document.querySelector('.mermaid-image').src), previous);
    assert.equal(await frame.evaluate(() => document.querySelector('.mermaid-image').dataset.mermaidTheme), 'dark');
  });
  await check('late Mermaid results cannot undo profile changes, source changes or revocation', async () => {
    await hold(); await writeFile(fixture.file, '# Held Mermaid\n\n' + simple); await page.click('#refresh');
    await frame.waitForFunction(() => typeof window.releaseMermaidResult === 'function');
    await select('commonmark'); await frame.waitForFunction(() => document.querySelector('h1')?.textContent === 'Held Mermaid');
    await frame.evaluate(() => window.releaseMermaidResult());
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await hold(); await select('github'); await frame.waitForFunction(() => typeof window.releaseMermaidResult === 'function');
    const other = join(dirname(fixture.file), 'mermaid-other.md'); await writeFile(other, '# Other source\n\nNo diagrams.\n');
    const otherPage = await browser.newPage(); await otherPage.goto(pathToFileURL(other).href);
    await page.evaluate(url => { document.querySelector('#source').value = url; }, pathToFileURL(other).href); await page.click('#open');
    await frame.waitForFunction(() => document.querySelector('h1')?.textContent === 'Other source');
    await frame.evaluate(() => window.releaseMermaidResult());
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await page.evaluate(url => { document.querySelector('#source').value = url; }, fixture.fileURL); await page.click('#open'); await images(1);
    await otherPage.close();
    await hold(); await select('github'); await frame.waitForFunction(() => typeof window.releaseMermaidResult === 'function');
    await page.click('#revoke'); await frame.evaluate(() => window.releaseMermaidResult());
    await delay(100);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    assert.match(await frame.evaluate(() => document.querySelector('#document').textContent), /Document stopped/);
  });
  const instrument = async mode => frame.evaluate(({ mode, base }) => {
    const NativeBlob = Blob, NativeWorker = Worker;
    window.mermaidJobTicks = 0; window.mermaidNetworkProbe = undefined;
    window.Blob = class extends NativeBlob {
      constructor(parts, options) {
        if (options?.type === 'text/javascript' && typeof parts[0] === 'string') {
          const marker = mode === 'network' ? parts[0].match(/const \w+ = parseDocument\d*\(\w+, \w+\.profile\);/)?.[0] : 'const queued = skipped.length;';
          if (!marker || parts[0].split(marker).length !== 2) throw new Error('Unique Mermaid engine entry marker missing');
          const loop = 'let beat = performance.now(); while (true) { if (performance.now() - beat > 50) { self.postMessage({kind:"mermaid-probe-heartbeat"}); beat = performance.now(); } }';
          const network = `let denied = false; try { await fetch(${JSON.stringify(base + '/mermaid-worker-network')}); } catch { denied = true; } self.postMessage({kind:'mermaid-network-probe',denied,dom:typeof document !== 'undefined',extensionAPI:typeof chrome !== 'undefined' && !!chrome.runtime});`;
          parts = [parts[0].replace(marker, mode === 'network' ? network + marker : marker + loop)]; window.Blob = NativeBlob;
        }
        super(parts, options);
      }
    };
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args); window.Worker = NativeWorker;
        this.addEventListener('message', event => {
          if (event.data.kind === 'mermaid-probe-heartbeat') window.mermaidJobTicks++;
          if (event.data.kind === 'mermaid-network-probe') window.mermaidNetworkProbe = event.data;
        });
      }
    };
  }, { mode, base: fixture.base });
  await check('Mermaid worker has no DOM or extension API and packaged CSP denies its network request', async () => {
    const before = fixture.requests.length;
    await instrument('network'); await update(simple); await images(1);
    const probe = await frame.evaluate(() => window.mermaidNetworkProbe);
    assert.deepEqual(probe, { kind: 'mermaid-network-probe', denied: true, dom: false, extensionAPI: false });
    await delay(150); assert.equal(fixture.requests.length, before);
    return probe;
  });
  for (const mode of ['cancel', 'deadline']) await check(`actual Mermaid draw-entry synchronous work stops on ${mode} and a real diagram recovers`, async () => {
    await instrument('stall');
    await writeFile(fixture.file, `# Mermaid interruption ${mode}\n\n` + simple); await page.click('#refresh');
    await frame.waitForFunction(() => window.mermaidJobTicks >= 3);
    const controls = (await facts()).controls;
    await page.click('#ping'); assert.equal((await facts()).controls, controls + 1);
    if (mode === 'cancel') { await page.click('#cancel'); await waitStatus('Rendering cancelled'); }
    else await waitStatus('Render deadline exceeded; worker terminated');
    await delay(100); const stopped = await frame.evaluate(() => window.mermaidJobTicks);
    await delay(350); assert.equal(await frame.evaluate(() => window.mermaidJobTicks), stopped);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.mermaid-image').length), 0);
    await page.click('#refresh'); await images(1);
    return { observedDrawEntryTicks: stopped, ticksAfterTermination: 0, quietIntervalMs: 350, freshDiagramDecoded: true };
  });
  await theme('light');
  await writeFile(fixture.file, fixture.localText.replace('revision one', 'revision two'));
  await page.click('#refresh'); await waitStatus('Rendered');
}
