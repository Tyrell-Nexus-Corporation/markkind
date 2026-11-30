// Open synthetic files with the ordinary browser navigation path, without an action or URL form.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { fixtures } from './fixtures.mjs';
import { launch, fileAccess, actionReader } from './launch.mjs';
import { setMode, swatch, compareModes } from './reading-colors.mjs';
import { corpus } from './fixtures/recognition.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['chrome','firefox']) {
  const fixture = await fixtures(); let session;
  const report = { name, checks: [], artifact: JSON.parse(await readFile(`dist/${name}-identity.json`, 'utf8')) };
  const pass = label => { report.checks.push(label); console.log(name, 'PASS', label); };
  try {
    const directory = dirname(fixture.file), downloadDir = join(directory, 'downloads'); await mkdir(downloadDir);
    session = await launch(name, { downloadDir }); report.version = await session.browser.version();
    await fileAccess(session, name, false);
    const page = await session.browser.newPage();
    const raw = () => page.evaluate(() => !document.body.hidden && !document.querySelector('#markkind-preview'));
    const tabs = () => session.page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
    const sample = await readFile('docs/reading-sample.md','utf8');
    const renderText = sample + `\n![remote](${fixture.base}/preview.png)\n`;
    await writeFile(fixture.file, renderText);
    await page.goto(fixture.fileURL); await delay(300); assert.ok(await raw()); pass('file access off leaves the native text alone');
    await fileAccess(session, name, true);
    const before = await tabs(); await page.goto(fixture.fileURL);
    async function surface(fn) {
      if (name === 'chrome') return (await page.waitForFrame(f => f.url().includes('/renderer.html#'), {timeout: 5000})).evaluate(fn);
      await page.focus(); await page.driver.switchTo().frame(0); return page.driver.executeScript(`return (${fn})()`);
    }
    async function waitSurface(fn) {
      await page.waitForFunction(() => !!document.querySelector('#markkind-preview iframe'));
      for (let i=0; i<60; i++) { if (await surface(fn)) return; await delay(50); }
      assert.fail(`Missing preview result: ${fn}`);
    }
    await waitSurface(() => document.querySelector('h1')?.textContent === 'One file, two reading views' && document.querySelector('td')?.textContent === 'Read a saved draft' && document.querySelector('math') && document.querySelector('.mermaid-image')?.naturalWidth > 0);
    await page.waitForFunction(() => document.body.hidden && document.querySelector('#markkind-preview iframe')?.getBoundingClientRect().height > 100, {polling: 50});
    assert.deepEqual(await tabs(), before); assert.equal(await page.evaluate(() => location.href), fixture.fileURL); pass('normal file navigation renders heading, table, math and Mermaid in the original tab at its file URL');
    assert.equal(await surface(() => { try { return !!parent.document; } catch { return false; } }), false);
    assert.equal(await surface(() => typeof chrome !== 'undefined' && !!chrome.runtime), false);
    assert.equal(await surface(() => document.querySelectorAll('img[data-resource][src]').length), 0);
    assert.equal(fixture.requests.some(r => r.path === '/preview.png'), false); pass('opaque preview has no parent DOM or extension API; referenced images stay blocked');
    assert.equal(await page.evaluate(()=>document.querySelector('#theme').value===(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')),true);
    await compareModes({page,evaluate:surface,wait:waitSurface,name,view:'preview',report});
    pass('first-use OS preference, exactly two modes, legible rendered content and keyboard focus in preview');
    await page.evaluate(()=>document.querySelector('.theme-controls summary').click());
    await swatch(page,'paper','#182d27','input');
    await waitSurface(()=>getComputedStyle(document.body).backgroundColor==='rgb(24, 45, 39)');
    await swatch(page,'paper','#182d27'); await swatch(page,'ink','#faefd9'); await swatch(page,'accent','#b2edd5');
    const saved = () => session.page.evaluate(async()=>chrome.storage.local.get(null));
    await session.page.waitForFunction(async()=> (await chrome.storage.local.get('dark.accent'))['dark.accent']==='#b2edd5');
    assert.deepEqual(await saved(),{mode:'dark','dark.paper':'#182d27','dark.ink':'#faefd9','dark.accent':'#b2edd5'});
    await page.goto('about:blank'); await page.goto(fixture.fileURL);
    const custom = () => !!document.querySelector('h1') && !!document.querySelector('a') && getComputedStyle(document.body).backgroundColor==='rgb(24, 45, 39)' && getComputedStyle(document.querySelector('h1')).color==='rgb(250, 239, 217)' && getComputedStyle(document.querySelector('a')).color==='rgb(178, 237, 213)';
    await waitSurface(custom); pass('live edit and committed Dark colors survive reopening the file; only mode and colors stored');
    await setMode(page,'light'); await swatch(page,'paper','#ffeddf');
    await waitSurface(()=>getComputedStyle(document.body).backgroundColor==='rgb(255, 237, 223)');
    await page.evaluate(()=>{document.querySelector('.theme-controls summary').click(); document.querySelector('.theme-fields button').click();});
    await waitSurface(()=>getComputedStyle(document.body).backgroundColor==='rgb(252, 251, 248)');
    await setMode(page,'dark'); await waitSurface(custom); pass('reset restores Light and leaves custom Dark intact');
    const reader = await actionReader(session, name, page);
    try {
      await reader.waitForFunction(() => document.querySelector('#status')?.textContent === 'Rendered'); assert.equal(await reader.evaluate(() => document.querySelector('#raw').textContent), renderText);
      const frame=await reader.renderer(); await frame.waitForFunction(custom);
      await reader.click('.theme-controls summary'); await swatch(reader,'accent','#fffad2');
      await waitSurface(()=>getComputedStyle(document.querySelector('a')).color==='rgb(255, 250, 210)');
      await reader.click('.theme-fields button'); await reader.click('.theme-controls summary');
      await compareModes({page:reader,evaluate:frame.evaluate.bind(frame),wait:frame.waitForFunction.bind(frame),name,view:'reader',report});
      pass('toolbar editor shares changes and reset with the file tab; both modes, math, diagram, focus and contrast checked');
    } finally { await reader.close(); }
    assert.equal(fixture.requests.some(r=>r.path==='/preview.png'),false);
    pass('toolbar reader captures the complete original source, not preview UI');
    await page.evaluate(() => document.querySelector('#markkind-preview button').click());
    assert.ok(await raw()); assert.equal(await page.evaluate(() => document.body.textContent), renderText); pass('Show raw file restores native text');
    await writeFile(fixture.file, '# After save\n');
    if (name === 'chrome') await page.reload(); else { await page.focus(); await page.driver.navigate().refresh(); }
    await waitSurface(() => document.querySelector('h1')?.textContent === 'After save'); pass('browser reload after saving displays the new heading');
    await fileAccess(session, name, false);
    if (name === 'chrome') await page.bringToFront();
    await page.waitForFunction(() => !document.body.hidden && !document.querySelector('#markkind-preview'), {timeout: 6000, polling: 50}); pass('turning file access off restores the native document');
    await fileAccess(session, name, true);
    for (const filename of ['notes.txt','page.html','notes.md.txt']) {
      const path=join(dirname(fixture.file),filename); await writeFile(path,'# Not a Markdown file'); await page.goto(pathToFileURL(path).href); await delay(200); assert.ok(await raw());
    }
    await page.goto(`${fixture.base}/latin.md`); await delay(200); assert.ok(await raw()); pass('single-cue .txt, HTML, double-extension and HTTP Markdown tabs are untouched');

    const rendered = reader => reader.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
    const navigate = async url => {
      try { await page.goto(url); } catch (error) { if (!/ERR_ABORTED|NS_BINDING_ABORTED/.test(String(error))) throw error; }
    };
    const downloaded = async (filename, text) => {
      const path = join(downloadDir, filename);
      for (let i = 0; i < 80; i++) {
        if (await readFile(path, 'utf8').catch(() => null) === text) return path;
        await delay(50);
      }
      assert.fail(`No complete download of ${filename}`);
    };
    report.local = {};
    for (const sample of corpus.filter(x => !['declared','login.md','archive.md'].includes(x.name))) {
      const path = join(directory, sample.name), url = pathToFileURL(path).href;
      await writeFile(path, sample.text); await navigate(url);
      const displayed = await page.evaluate(() => ({ url: location.href, mime: document.contentType }));
      if (displayed.url !== url) {
        await downloaded(sample.name, sample.text); report.local[sample.name] = 'native download';
        assert.ok(['README','field.tripnote','events.log','backup.py','pixels.md'].includes(sample.name)); continue;
      }
      if (sample.label === 'markdown') {
        await waitSurface(() => !!document.querySelector('h1,h2'));
        await page.waitForFunction(() => document.body.hidden);
        assert.equal(await surface(() => document.querySelector('h1,h2').textContent), sample.text.match(/^#+ (.+)$/m)[1]);
        report.local[sample.name] = `auto (${displayed.mime})`;
      } else {
        await delay(250); assert.ok(await raw(), sample.name); report.local[sample.name] = `native (${displayed.mime})`;
        if (['letter.txt','events.log','backup.py'].includes(sample.name)) {
          const reader = await actionReader(session, name, page);
          try {
            await rendered(reader); assert.equal(await reader.evaluate(() => document.querySelector('#raw').textContent), sample.text);
            if (sample.name === 'letter.txt') {
              await writeFile(path, '<form>Password</form>'); await reader.click('#refresh');
              await reader.waitForFunction(() => document.querySelector('#status').textContent.includes('Live reload paused'));
              assert.equal(await reader.evaluate(() => document.querySelector('#raw').textContent), sample.text);
              pass('HTML replacement pauses live reload without replacing the last successful text');
            }
          }
          finally { await reader.close(); }
          assert.ok(await raw()); pass(`View as Markdown opens ${sample.name} without replacing the native file`);
        }
      }
    }
    pass('local labeled fixtures take the auto, native, or browser download path');
    for (const sample of corpus.filter(x => ['README','declared','field.tripnote','letter.txt','page.md','login.md','large.md'].includes(x.name))) {
      const path = `/recognition/${sample.name}`;
      await page.goto(fixture.base + path); assert.ok(await raw());
      const reader = await actionReader(session, name, page);
      try {
        if (sample.label === 'blocked') {
          await reader.waitForFunction(() => /Unsupported source|exceeds 1 MiB/.test(document.querySelector('#status').textContent));
          assert.equal(await reader.evaluate(() => document.querySelector('#raw').textContent), '');
        } else {
          await rendered(reader); assert.equal(await reader.evaluate(() => document.querySelector('#raw').textContent), sample.text);
          assert.equal(await reader.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent).source.recognition), sample.label);
        }
      } finally { await reader.close(); }
      assert.ok(await raw()); assert.equal(fixture.requests.filter(r => r.path === path).length, 1);
    }
    pass('web action classifies the original response; HTML and oversize rejected, no second request or same-tab preview');
    const attached = '# Downloaded walk\n\n- North\n';
    // Downloads have no page-load event for Marionette to wait on. Check the saved bytes instead.
    await page.evaluate(() => { const link = document.createElement('a'); link.href = '/attached'; link.download = 'walk.tripnote'; link.click(); });
    const selected = await downloaded('walk.tripnote', attached);
    await session.page.selectFile('#file', selected); await rendered(session.page);
    assert.equal(await session.page.evaluate(() => document.querySelector('#raw').textContent), attached);
    await session.page.click('#refresh'); assert.match(await session.page.evaluate(() => document.querySelector('#status').textContent), /reselect/i);
    assert.equal(fixture.requests.filter(r => r.path === '/attached').length, 1);
    pass('native attachment download opens by explicit selection as a UTF-8 snapshot regardless of suffix');
    for (const sample of corpus.filter(x => ['page.md','archive.md','pixels.md','large.md'].includes(x.name))) {
      const path = join(directory, sample.name); await writeFile(path, sample.text);
      await session.page.selectFile('#file', path);
      await session.page.waitForFunction(() => /Unsupported selected|exceeds 1 MiB/.test(document.querySelector('#status').textContent));
      assert.equal(await session.page.evaluate(() => document.querySelector('#raw').textContent), attached);
      await session.page.click('#ping');
    }
    pass('picker refuses mislabeled HTML, ZIP, binary and oversized bytes, retaining the selected text');
  } catch (error) { report.error = String(error); console.error(name,error); process.exitCode=1; }
  finally { if(session) await session.browser.close(); await fixture.close(); await mkdir('test-results',{recursive:true}); await writeFile(`test-results/${name}-direct-preview.json`,JSON.stringify(report,null,2)+'\n'); }
}
