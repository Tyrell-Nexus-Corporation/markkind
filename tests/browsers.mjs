// Assertions run against installed development extensions and observed HTTP requests.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { launch, fileAccess, actionReader } from './launch.mjs';
import { fixtures } from './fixtures.mjs';
import { dirname, join } from 'node:path';
import { regressions } from './regressions.mjs';
import { localRegressions } from './local-regressions.mjs';
import { readerRegressions } from './reader-regressions.mjs';
import { launchRegressions } from './launch-regressions.mjs';
import { engineRegressions } from './engine-regressions.mjs';
import { mermaidRegressions } from './mermaid-regressions.mjs';
import { nativePermission, preparePermission } from './native-permissions.mjs';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
await mkdir('test-results', { recursive: true });
const engineOnly = process.argv.includes('--engines');
const readerOnly = process.argv.includes('--reader');
const requested = process.argv.slice(2).filter(arg => !['--engines','--reader'].includes(arg));
const names = requested.length ? requested : ['chrome', 'firefox'];
let failures = 0;
for (const name of names) {
  const artifact = JSON.parse(await readFile(`dist/${name}-identity.json`, 'utf8'));
  let session;
  const fixture = await fixtures({ secure: true });
  const report = { browser: name, tests: [], limitations: [], requests: fixture.requests, artifact };
  const check = async (label, fn) => { const detail = await fn(); report.tests.push({ label, result: 'pass', detail: detail ?? null }); console.log(name, 'PASS', label, detail ?? ''); };
  try {
    session = await launch(name, { fixtureHome: fixture.home });
    const { browser, id } = session;
    let page = session.page;
    if (name === 'chrome') { report.console = []; page.on('console', message => report.console.push(message.text())); }
    report.version = await browser.version();
    const facts = () => page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent));
    const status = () => page.evaluate(() => document.querySelector('#status').textContent);
    const waitStatus = value => page.waitForFunction(value => document.querySelector('#status')?.textContent === value, {}, value);
    const open = async url => {
      await page.evaluate(url => { document.querySelector('#source').value = url; }, url);
      const origins = /^https?:/.test(url) ? [`${new URL(url).protocol}//${new URL(url).hostname}/*`] : [];
      const needsPermission = origins.length && !await page.evaluate(origins => chrome.permissions.contains({origins}),origins);
      if(needsPermission) await preparePermission(session,name);
      await page.click('#open');
      if(needsPermission) {
        await nativePermission(session,name);
        await page.waitForFunction(async origins=>await chrome.permissions.contains({origins}),{},origins);
        assert.equal(await page.evaluate(origins=>chrome.permissions.contains({origins}),origins),true);
      }
      await page.waitForFunction(() => ['Rendered'].includes(document.querySelector('#status')?.textContent) || /Error|failed|invalidated/.test(document.querySelector('#status')?.textContent));
      assert.equal(await status(), 'Rendered');
    };
    const approve = async suffix => {
      const url = await page.evaluate(suffix => [...document.querySelectorAll('#resources button[data-url]')].find(b => b.dataset.url.endsWith(suffix))?.dataset.url, suffix);
      assert.ok(url, `Resource button for ${suffix}`);
      const origins = /^https?:/.test(url) ? [`${new URL(url).protocol}//${new URL(url).hostname}/*`] : [];
      const needsPermission = origins.length && !await page.evaluate(origins => chrome.permissions.contains({origins}),origins);
      if(needsPermission) await preparePermission(session,name);
      await page.click(`#resources button[data-url=${JSON.stringify(url)}]`);
      if(needsPermission) {
        await nativePermission(session,name);
        await page.waitForFunction(async origins=>await chrome.permissions.contains({origins}),{},origins);
        assert.equal(await page.evaluate(origins=>chrome.permissions.contains({origins}),origins),true);
      }
    };
    await check('opaque packaged renderer loads', async () => {
      await waitStatus('Sandbox ready');
      const isolation = (await facts()).isolation;
      assert.equal(isolation.parentDOM, false); assert.equal(isolation.extensionAPI, false);
      return isolation;
    });
    if (engineOnly || readerOnly) {
      await fileAccess(session, name, true); page = session.page;
      const localPage = await browser.newPage(); await localPage.goto(fixture.fileURL);
      await open(fixture.fileURL);
      if (readerOnly) {
        await approve('sibling.png');
        await readerRegressions({ name, page, sourcePage: localPage, fixture, check, facts, waitStatus });
      } else {
        await engineRegressions({ name, page, fixture, check, waitStatus, facts });
        await mermaidRegressions({ name, page, browser, fixture, check, waitStatus, facts });
      }
      continue;
    }
    const sourcePage = await browser.newPage();
    await sourcePage.goto(`${fixture.base}/login`);
    await sourcePage.goto(`${fixture.base}/doc.md`);
    await check('denying browser site permission acquires no source or resources', async () => {
      await page.evaluate(url=>{document.querySelector('#source').value=url;},`${fixture.base}/doc.md`);
      await preparePermission(session,name); await page.click('#open');
      await nativePermission(session,name,false);
      await page.waitForFunction(()=>/permission denied/.test(document.querySelector('#status').textContent));
      assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),'');
      assert.equal(fixture.requests.filter(r=>r.path==='/doc.md').length,1);
      assert.deepEqual((await facts()).grants,[]);
    });
    await check('extension action opens the actual raw source tab without a pasted URL', async () => {
      const actionPage=await actionReader(session,name,sourcePage);
      try {
        await actionPage.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
        assert.equal(await actionPage.evaluate(()=>document.querySelector('#raw').textContent),fixture.content());
        const permissions=await actionPage.evaluate(()=>chrome.permissions.getAll());
        assert.equal(permissions.origins.some(origin=>/^https?:/.test(origin)),false);
      } finally { await actionPage.close(); }
    });
    await check('authenticated source capture without credential extraction', async () => {
      await open(`${fixture.base}/doc.md`);
      const frame = await page.renderer();
      assert.match(await frame.evaluate(() => document.body.textContent), /Authenticated synthetic document/);
      assert.match(await frame.evaluate(() => document.body.textContent), /Café 日本語/);
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), fixture.content());
      assert.equal((await facts()).workerExtensionAPI, false);
      assert.equal(fixture.requests.filter(r => r.path === '/doc.md').length, 1);
      assert.equal(fixture.requests.find(r => r.path === '/doc.md').cookie, true);
      assert.equal(fixture.requests.filter(r => /\.png|leak|html-image/.test(r.path)).length, 0);
      return (await facts()).source;
    });
    await check('exact query-sensitive anonymous resource grant', async () => {
      const notice = await page.evaluate(() => document.querySelector('#resources button[data-url$="image.png?version=1"]').parentElement.textContent);
      assert.match(notice, /network address.*PNG URL.*query parameters.*No cookies or referrer/);
      assert.ok(notice.includes(`${fixture.base}/image.png?version=1`));
      await approve('/image.png?version=1');
      await waitStatus('Rendered');
      const frame = await page.renderer();
      await frame.waitForFunction(() => [...document.images].some(img => img.naturalWidth === 1));
      const hits = fixture.requests.filter(r => r.path.includes('image.png'));
      assert.equal(hits.length, 1); assert.equal(hits[0].path, '/image.png?version=1');
      assert.equal(hits[0].cookie, false); assert.equal(hits[0].authorization, false); assert.equal(hits[0].referer, null);
      return hits;
    });
    await check('cross-origin resources still require their own anonymous grant', async () => {
      assert.equal(fixture.requests.some(r => r.path === '/cross.png'), false);
      await approve('/cross.png'); await waitStatus('Rendered');
      const hit = fixture.requests.find(r => r.path === '/cross.png');
      assert.ok(hit); assert.equal(hit.cookie, false); assert.equal(hit.referer, null);
      assert.ok(hit.host.startsWith('localhost:'));
    });
    await check('denied and redirect resources do not widen authority', async () => {
      await approve('/redirect.png');
      await page.waitForFunction(() => /Error|failed/.test(document.querySelector('#status').textContent));
      assert.equal(fixture.requests.filter(r => r.path === '/unapproved.png').length, 0);
      await approve('/denied.png');
      await page.waitForFunction(() => /HTTP 401.*remains blocked/.test(document.querySelector('#status').textContent));
      assert.equal(fixture.requests.filter(r => r.path === '/denied.png').length, 1);
      assert.equal(fixture.requests.find(r => r.path === '/denied.png').cookie, false);
    });
    await check('revocation aborts a slow request and removes displayed bytes', async () => {
      await approve('/slow.png');
      for (let i = 0; i < 50 && !fixture.requests.some(r => r.path === '/slow.png'); i++) await delay(20);
      assert.ok(fixture.requests.some(r => r.path === '/slow.png'));
      await page.click('#revoke'); await delay(1500);
      assert.deepEqual((await facts()).grants, []);
      const frame = await page.renderer();
      assert.equal(await frame.evaluate(() => document.querySelectorAll('img[src]').length), 0);
      assert.match(await status(), /revoked/);
    });
    await check('forged window messages cannot approve or replace state', async () => {
      const before = fixture.requests.length;
      const snapshot = (await facts()).stamp;
      const frame = await page.renderer();
      await frame.evaluate((stamp, url) => {
        parent.postMessage({ kind: 'rendered', stamp, refs: [url] }, '*');
        parent.postMessage({ kind: 'approve', stamp, url }, '*');
        parent.postMessage({ kind: 'rendered', stamp: { ...stamp, revision: 0 }, refs: [url] }, '*');
      }, snapshot, `${fixture.base}/forged.png`);
      await delay(150);
      assert.equal(fixture.requests.length, before); assert.deepEqual((await facts()).grants, []);
    });
    await check('late results on the genuine port are rejected after revocation', async () => {
      const frame = await page.renderer();
      await frame.evaluate(url => {
        const send = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function(message, ...args) {
          send.call(this, message, ...args);
          if (message.kind === 'rendered') {
            MessagePort.prototype.postMessage = send;
            setTimeout(() => send.call(this, { kind: 'rendered', stamp: message.stamp, refs: [url] }), 500);
          }
        };
      }, `${fixture.base}/stale.png`);
      await page.click('#refresh'); await waitStatus('Rendered');
      const rejected = (await facts()).rejectedStale ?? 0;
      await page.click('#revoke'); await delay(800); await page.click('#ping');
      assert.ok((await facts()).rejectedStale > rejected);
      assert.equal(await page.evaluate(() => document.querySelector('#resources').textContent.includes('stale.png')), false);
      assert.equal(fixture.requests.some(r => r.path === '/stale.png'), false);
    });
    await check('CSP blocks direct renderer network and active markup', async () => {
      const frame = await page.renderer();
      const before = fixture.requests.length;
      const blocked = await frame.evaluate(async url => {
        let blocked = false;
        try { await fetch(url + '/frame-fetch'); } catch { blocked = true; }
        const image = document.createElement('img'); image.id = 'network-probe-image'; image.src = url + '/frame-image'; document.body.append(image);
        const style = document.createElement('style'); style.id = 'network-probe-style'; style.textContent = `body{background:url('${url}/frame-css')}`; document.head.append(style);
        return blocked;
      }, fixture.base);
      assert.equal(blocked, true); await delay(200); assert.equal(fixture.requests.length, before);
      await frame.evaluate(() => { document.querySelector('#network-probe-image').remove(); document.querySelector('#network-probe-style').remove(); });
    });
    await check('blob worker inherits deny-network CSP', async () => {
      const frame = await page.renderer();
      const before = fixture.requests.length;
      const blocked = await frame.evaluate(async url => {
        const code = `fetch(${JSON.stringify(url + '/worker-leak')}).then(()=>postMessage(false),()=>postMessage(true))`;
        const handle = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        const worker = new Worker(handle);
        try { return await new Promise((resolve, reject) => { worker.onmessage = event => resolve(event.data); worker.onerror = () => reject(new Error('Probe worker did not execute')); setTimeout(() => reject(new Error('Worker probe timeout')), 2000); }); }
        finally { worker.terminate(); URL.revokeObjectURL(handle); }
      }, fixture.base);
      assert.equal(blocked, true); assert.equal(fixture.requests.length, before);
    });
    await check('nonterminating worker can be cancelled while controls respond', async () => {
      const frame = await page.renderer();
      await frame.evaluate(() => {
        window.workerTicks = 0;
        const OriginalWorker = Worker;
        window.Worker = class extends OriginalWorker {
          constructor(...args) { super(...args); this.addEventListener('message', e => { if (e.data.kind === 'heartbeat') window.workerTicks++; }); }
        };
      });
      await page.click('#stall'); await waitStatus('Worker started');
      await frame.waitForFunction(() => window.workerTicks >= 3);
      const count = (await facts()).controls;
      await page.click('#ping'); assert.equal((await facts()).controls, count + 1);
      const start = performance.now();
      await page.click('#cancel'); await waitStatus('Rendering cancelled');
      await delay(100);
      const stoppedAt = await frame.evaluate(() => window.workerTicks);
      await delay(250); assert.equal(await frame.evaluate(() => window.workerTicks), stoppedAt);
      await page.click('#refresh'); await waitStatus('Rendered');
      return { cancelAndRerenderIncluding350msObservation: Math.round(performance.now() - start), observedWorkerTicks: stoppedAt, ticksAfterCancellation: 0 };
    });
    await check('worker deadline terminates pathological work', async () => {
      await page.click('#stall'); await waitStatus('Worker started');
      await waitStatus('Render deadline exceeded; worker terminated');
      await page.click('#refresh'); await waitStatus('Rendered');
    });
    await check('source navigation revokes authorization', async () => {
      await sourcePage.goto(`${fixture.base}/app`);
      await page.waitForFunction(() => /invalidated/.test(document.querySelector('#status').textContent));
      await page.click('#refresh');
      await page.waitForFunction(() => /Error/.test(document.querySelector('#status').textContent));
      assert.deepEqual((await facts()).grants, []);
      await page.evaluate(url => { document.querySelector('#source').value = url; }, `${fixture.base}/app`);
      await page.click('#open'); await page.waitForFunction(() => /Error|failed/.test(document.querySelector('#status').textContent));
      assert.notEqual(await status(), 'Rendered');
    });
    await check('browser decoding preserves non-UTF-8 text', async () => {
      await sourcePage.goto(`${fixture.base}/latin.md`); await open(`${fixture.base}/latin.md`);
      const frame = await page.renderer(); assert.match(await frame.evaluate(() => document.body.textContent), /Café/);
      return (await facts()).source;
    });
    await check('explicitly refreshed authenticated source requires a new open action', async () => {
      fixture.setContent(() => '# Refreshed authenticated snapshot\n');
      await sourcePage.goto(`${fixture.base}/doc.md`);
      await page.waitForFunction(() => /invalidated/.test(document.querySelector('#status').textContent));
      await open(`${fixture.base}/doc.md`);
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), fixture.content());
      assert.equal(fixture.requests.filter(r => r.path === '/doc.md').length, 2);
      assert.equal(fixture.requests.filter(r => r.path === '/doc.md').every(r => r.cookie), true);
    });
    await regressions({ page, sourcePage, fixture, check, open, approve, waitStatus, facts });
    await launchRegressions({ session, name, page, sourcePage, fixture, check });
    await fileAccess(session, name, false);
    page = session.page;
    await sourcePage.goto(fixture.fileURL);
    await check('file URL acquisition requires explicit browser file permission', async () => {
        await page.evaluate(url => { document.querySelector('#source').value = url; }, fixture.fileURL);
        await page.click('#open');
        await page.waitForFunction(() => /Local file permission is off/.test(document.querySelector('#status').textContent));
        await fileAccess(session, name, true);
        page = session.page;
        await page.evaluate(url => { document.querySelector('#source').value = url; }, fixture.fileURL);
        assert.equal(await page.evaluate(() => chrome.extension.isAllowedFileSchemeAccess()), true);
      });
    await check('cancel during file-permission lookup cannot resume capture', async () => {
      const before = await page.evaluate(() => document.querySelector('#raw').textContent);
      await page.evaluate(() => {
        const allowed = chrome.extension.isAllowedFileSchemeAccess.bind(chrome.extension);
        chrome.extension.isAllowedFileSchemeAccess = async () => {
          const result = await allowed(); chrome.extension.isAllowedFileSchemeAccess = allowed;
          window.permissionPending = true;
          return new Promise(resolve => { window.releasePermission = () => resolve(result); });
        };
      });
      await page.click('#open'); await page.waitForFunction(() => window.permissionPending);
      await page.click('#cancel');
      await page.evaluate(() => { window.releasePermission(); delete window.releasePermission; delete window.permissionPending; });
      await delay(150);
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), before);
      assert.equal(await status(), 'Rendering cancelled');
    });
    await check('local source capture through the extension action', async () => {
      const old=page;
      page=await actionReader(session,name,sourcePage); session.page=page;
      await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
      await old.close();
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), fixture.localText);
      return (await facts()).source;
    });
    await check('repeat direct local read and changed source', async () => {
      await writeFile(fixture.file, fixture.localText.replace('revision one', 'revision two'));
      await page.click('#local');
      const frame = await page.renderer(); await frame.waitForFunction(() => document.body.textContent.includes('revision two'));
      assert.equal(await status(), 'Rendered');
      assert.match(await frame.evaluate(() => document.body.textContent), /revision two/);
    });
    await check('local sibling and parent-relative resources need exact grants', async () => {
      await approve('/sibling.png'); await waitStatus('Rendered');
      const frame = await page.renderer(); await frame.waitForFunction(() => document.querySelector('img')?.naturalWidth === 1);
      assert.equal(await frame.evaluate(() => document.querySelectorAll('img[src]').length), 1);
      await approve('/parent.png'); await waitStatus('Rendered');
      await frame.waitForFunction(() => document.querySelectorAll('img[src]').length === 2);
      assert.equal(await frame.evaluate(() => document.querySelectorAll('img[src]').length), 2);
    });
    await readerRegressions({ name, page, sourcePage, fixture, check, waitStatus, facts });
    await engineRegressions({ name, page, fixture, check, waitStatus, facts });
    await mermaidRegressions({ name, page, browser, fixture, check, waitStatus, facts });
    await localRegressions({ name, page, fixture, check, waitStatus, facts });
    await check('file permission removal invalidates source and exact grants', async () => {
      await fileAccess(session, name, false);
      page = session.page;
      if (name === 'firefox') await page.waitForFunction(() => /permission removed/.test(document.querySelector('#status').textContent));
      assert.deepEqual((await facts()).grants, []);
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), '');
      await page.click('#local');
      await page.waitForFunction(() => /Error/.test(document.querySelector('#status').textContent));
    });
    await check('explicit single-file selection and reselect refresh', async () => {
      await page.selectFile('#file', fixture.file);
      const frame = await page.renderer(); await frame.waitForFunction(() => document.body.textContent.includes('Local revision'));
      await writeFile(fixture.file, fixture.localText.replace('revision one', 'revision three'));
      await page.selectFile('#file', fixture.file);
      await frame.waitForFunction(() => document.body.textContent.includes('revision three'));
      assert.equal((await facts()).source.kind, 'selected');
      await page.click('#local'); await page.waitForFunction(() => /snapshots/.test(document.querySelector('#status').textContent));
    });
    await check('Keep blocked discards a pending selected PNG without granting or displaying it', async () => {
      await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function() {
          File.prototype.arrayBuffer = read;
          const bytes = await read.call(this);
          return new Promise(resolve => { window.finishChosenPNG = () => resolve(bytes); });
        };
      });
      await page.selectFile('#resources input[data-url$="/sibling.png"]', join(dirname(fixture.file), 'sibling.png'));
      await page.waitForFunction(() => !!window.finishChosenPNG);
      await page.click('#resources button[data-deny-url$="/sibling.png"]');
      await page.evaluate(() => { window.finishChosenPNG(); delete window.finishChosenPNG; });
      await waitStatus('Resource kept blocked.'); assert.deepEqual((await facts()).grants,[]);
      assert.equal(await (await page.renderer()).evaluate(() => !!document.querySelector('img[src]')),false);
    });
    await check('selected relative resources require individual file selection', async () => {
      const frame = await page.renderer();
      assert.equal(await frame.evaluate(() => document.querySelectorAll('img[src]').length), 0);
      await page.selectFile('#resources input[data-url$="/sibling.png"]', join(dirname(fixture.file), 'sibling.png'));
      await frame.waitForFunction(() => document.querySelectorAll('img[src]').length === 1 && document.querySelector('img').naturalWidth === 1);
      await page.selectFile('#resources input[data-url$="/parent.png"]', join(dirname(fixture.file), '..', 'parent.png'));
      await frame.waitForFunction(() => document.querySelectorAll('img[src]').length === 2);
      assert.equal((await facts()).grants.length, 2);
    });
    await check('oversized and invalid UTF-8 files fail without replacing the last snapshot', async () => {
      const before=await page.evaluate(()=>document.querySelector('#raw').textContent);
      await writeFile(fixture.file,Buffer.alloc(1024*1024+1,65));
      await page.selectFile('#file',fixture.file);
      await page.waitForFunction(()=>/exceeds 1 MiB/.test(document.querySelector('#status').textContent));
      assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),before);
      await writeFile(fixture.file,Buffer.from([255]));
      await page.selectFile('#file',fixture.file);
      await page.waitForFunction(()=>/TypeError/.test(document.querySelector('#status').textContent));
      assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),before);
      await writeFile(fixture.file,fixture.localText);
    });
    await check('revoke and close remove displayed resources and clear document authority', async () => {
      await page.click('#revoke');
      const frame=await page.renderer();
      await frame.waitForFunction(()=>document.querySelectorAll('img[src]').length===0);
      assert.deepEqual((await facts()).grants,[]);
      await page.click('#close');
      assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),'');
      assert.equal((await facts()).source,undefined);
      assert.equal(await page.evaluate(()=>document.querySelector('#navigation').hidden),true);
    });
    await page.screenshot({ path: `test-results/${name}.png` });
    await check('browser-level permission removal clears the authorized source', async () => {
      await sourcePage.goto(`${fixture.base}/doc.md`); await open(`${fixture.base}/doc.md`);
      if (name === 'chrome') {
        const settings = await browser.newPage(); await settings.goto('chrome://extensions/');
        await settings.evaluate(id => new Promise((resolve, reject) => {
          chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, hostAccess: 'ON_CLICK' }, () => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve());
        }), id);
        await settings.close();
      } else assert.equal(await page.evaluate(() => chrome.permissions.remove({ origins: ['https://127.0.0.1/*'] })), true);
      await waitStatus('Browser permission removed');
      assert.deepEqual((await facts()).grants, []);
      assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), '');
      const before = fixture.requests.length;
      await page.click('#refresh'); await page.waitForFunction(() => /Error/.test(document.querySelector('#status').textContent));
      assert.equal(fixture.requests.length, before);
    });
  } catch (error) {
    failures++; report.error = String(error); console.error(name, error);
    if (session) {
      report.page = await session.page.content().catch(() => 'unavailable');
      report.frame = await session.page.renderer().then(frame => frame.evaluate(() => ({ html: document.body.innerHTML, images: [...document.images].map(i => ({ src: i.src, width: i.naturalWidth, complete: i.complete })) }))).catch(() => 'unavailable');
      report.fileFetchProbe = await session.page.evaluate(async url => { try { const r = await fetch(url); return { ok: r.ok, status: r.status, text: await r.text() }; } catch (e) { return String(e); } }, fixture.fileURL).catch(String);
      await session.page.screenshot({ path: `test-results/${name}-failure.png` }).catch(() => {});
    }
  } finally {
    try { await session?.browser.close(); }
    finally { await fixture.close(); }
    await writeFile(`test-results/${name}${readerOnly ? '-reader' : engineOnly ? '-engines' : ''}.json`, JSON.stringify(report, null, 2) + '\n');
  }
}
if (failures) process.exitCode = 1;
