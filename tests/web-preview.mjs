// Real browser shortcut on a displayed web response; the server counts reads and assets.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fixtures } from './fixtures.mjs';
import { launch, triggerAction, actionReader } from './launch.mjs';
import { nativePermission, preparePermission } from './native-permissions.mjs';
import { clickFallback } from './fallback-popup.mjs';

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['chrome','firefox']) {
  const f = await fixtures(); let s;
  const report = { checks: [], artifact: JSON.parse(await readFile(`dist/${name}-identity.json`)) };
  try {
    s = await launch(name); report.version = await s.browser.version();
    const page = await s.browser.newPage(), url = f.base + '/raw/README';
    const tabs = () => s.page.evaluate(async () => (await chrome.tabs.query({})).map(t => t.id).sort());
    const before = await tabs(); await page.goto(url);
    const raw = await page.evaluate(() => document.body.textContent);

    async function shortcut(key) {
      if (name === 'chrome') await page.bringToFront(); else await page.focus();
      await preparePermission(s, name); execFileSync('xdotool', ['key',key]);
    }
    async function heading() {
      await page.waitForFunction(() => document.body.hidden, {timeout:8000,polling:50});
      if (name === 'chrome') return (await page.waitForFrame(frame => frame.url().startsWith('data:text/html'))).evaluate(() => document.querySelector('h1')?.textContent);
      await page.focus(); await page.driver.switchTo().frame(0); await page.driver.switchTo().frame(0); return page.driver.executeScript("return document.querySelector('h1')?.textContent");
    }
    await shortcut('alt+shift+m'); assert.equal(await heading(), 'Trail notes');
    assert.equal(await page.evaluate(() => location.href), url); assert.deepEqual(await tabs(), before);
    await page.click('#markkind-preview button'); assert.equal(await page.evaluate(() => !document.body.hidden && document.body.textContent), raw);
    report.sourceGets = f.requests.filter(r => r.path === '/raw/README' && r.method === 'GET').length;
    report.imageRequests = f.requests.filter(r => r.path.endsWith('map.png')).length;
    assert.equal(report.sourceGets, 1); assert.equal(report.imageRequests, 0);
    report.checks.push('Native Preview this tab once renders extensionless README in original tab and URL; Show raw file restores complete text; one GET and no image');
    const settings = s.page;
    const siteKey = 'preview:' + f.base;
    const request = async (selector, allow) => { if (name === 'chrome') await settings.bringToFront(); await preparePermission(s,name); await settings.click(selector); await nativePermission(s,name,allow); };
    const native = () => page.evaluate(() => !document.body.hidden && !document.querySelector('#markkind-preview'));
    const broad = () => settings.evaluate(() => chrome.permissions.contains({origins:['http://*/*','https://*/*']}));
    assert.equal(await broad(),false);
    await settings.evaluate(base => { document.querySelector('#preview-site').value=base; }, f.base);
    await request('#preview-add',false); await settings.waitForFunction(() => /denied/.test(document.querySelector('#preview-status').textContent));
    assert.equal(await settings.evaluate(async k => (await chrome.storage.local.get(k))[k] ?? false,siteKey),false);
    await request('#preview-add',true); await settings.waitForFunction(() => !!document.querySelector('#preview-sites button'));
    await page.goto(f.base+'/latin.md'); assert.ok(await native()); await triggerAction(s,name,page); assert.equal(await heading(),'Café');
    assert.deepEqual(f.requests.filter(r=>r.path==='/latin.md').map(r=>r.method),['GET']);
    report.checks.push('Per-site native Deny/Allow; opening remains native until toolbar click; browser-decoded Windows-1252 heading');
    await page.goto(f.other+'/raw/README'); const otherReader=await actionReader(s,name,page);
    await otherReader.waitForFunction(() => document.querySelector('#status').textContent==='Rendered'); await otherReader.close();
    assert.ok(await native()); report.checks.push('Unrelated origin uses the separate reader, not the site rule');
    await page.goto(f.base+'/latin.md'); await triggerAction(s,name,page); assert.equal(await heading(),'Café');
    await settings.click('#preview-sites button'); await page.waitForFunction(() => !document.body.hidden && !document.querySelector('#markkind-preview'), {polling:50});
    const fallback = await actionReader(s,name,page); await fallback.waitForFunction(() => document.querySelector('#status').textContent==='Rendered'); await fallback.close();
    assert.ok(await native()); report.checks.push('Removing site restores raw; residual browser permission alone opens separate reader, not preview');
    await settings.click('#preview-add'); await settings.waitForFunction(() => !!document.querySelector('#preview-sites button'));
    await triggerAction(s,name,page); assert.equal(await heading(),'Café');
    assert.equal(await settings.evaluate(() => chrome.permissions.remove({origins:['http://127.0.0.1/*']})),true);
    await settings.waitForFunction(() => !document.querySelector('#preview-sites button'));
    await page.waitForFunction(() => !document.body.hidden && !document.querySelector('#markkind-preview'), {polling:50});
    report.checks.push('Browser permission removal forgets the site rule and restores the displayed raw text');
    // Hold the real positive permission result across revocation, before saving the rule.
    await settings.evaluate(() => {
      const contains = chrome.permissions.contains.bind(chrome.permissions);
      chrome.permissions.contains = async args => {
        chrome.permissions.contains = contains;
        const result = await contains(args);
        return new Promise(resolve => { window.releaseEnable = () => resolve(result); });
      };
    });
    await settings.click('#preview-add'); // The browser may remember an earlier Allow.
    if (name === 'firefox') await nativePermission(s,name,true);
    await settings.waitForFunction(() => !!window.releaseEnable);
    await settings.evaluate(async () => {
      await chrome.permissions.remove({origins:['http://127.0.0.1/*']});
      await new Promise(resolve => setTimeout(resolve,200)); window.releaseEnable();
    });
    await settings.waitForFunction(async k => {
      const locks = await navigator.locks.query();
      return !locks.held.some(x => x.name==='markkind-preview-rules') && (await chrome.storage.local.get(k))[k] === undefined;
    },{},siteKey);
    report.checks.push('A delayed positive permission check cannot leave a saved rule after browser revocation');
    await request('#preview-all',false); assert.equal(await broad(),false);
    await request('#preview-all',true); await settings.waitForFunction(() => !document.querySelector('#preview-all-off').hidden); assert.ok(await broad());
    await page.goto(f.other+'/raw/README'); assert.ok(await native()); await triggerAction(s,name,page); assert.equal(await heading(),'Trail notes');
    await page.goto(f.base+'/login'); await page.goto(f.base+'/doc.md'); assert.ok(await native());
    await triggerAction(s,name,page); assert.equal(await heading(),'Authenticated synthetic document');
    await page.goto(f.base+'/logout'); await triggerAction(s,name,page); await delay(300); assert.ok(await native());
    assert.equal(await page.evaluate(() => document.querySelector('form').textContent),'Sign in again');
    await page.goto(f.base+'/doc.md'); assert.ok(await native()); assert.match(await page.evaluate(() => document.body.textContent),/No synthetic session/);
    assert.deepEqual(f.requests.filter(r=>r.path==='/doc.md').map(r=>[r.method,r.cookie]),[['GET',true],['GET',false]]);
    assert.deepEqual(f.requests.filter(r=>r.path.endsWith('.png')),[]);
    report.checks.push('All-sites Deny/Allow; unrelated host works only on click; authenticated capture, logout and navigation do not replay or fetch assets');
    const lockedURL = f.base+'/locked.md';
    await page.goto(lockedURL); await triggerAction(s,name,page);
    const lockedTab = await settings.evaluate(async url => (await chrome.tabs.query({})).find(t=>t.url===url).id, lockedURL);
    const waitBadge = text => settings.waitForFunction(async (tabId,text) => await chrome.action.getBadgeText({tabId})===text, {polling:50}, lockedTab, text);
    await waitBadge('!'); assert.ok(await native(),'Strict page CSP must leave source native');
    assert.deepEqual(f.requests.filter(r=>r.path==='/locked.md').map(r=>r.method),['GET']); report.checks.push('Restrictive page CSP leaves the raw response in place');
    assert.deepEqual(await tabs(), before); // Failure itself must not open a reader.
    assert.equal(await settings.evaluate(async () => chrome.action.getBadgeText({tabId:(await chrome.tabs.getCurrent()).id})),'');
    const clickReader = await actionReader(s,name,page,undefined,clickFallback);
    await clickReader.waitForFunction(() => document.querySelector('#status').textContent==='Rendered');
    assert.equal(await clickReader.evaluate(() => document.querySelector('#raw').textContent),'# Restricted\n\n- Raw text\n');
    await clickReader.close(); await waitBadge(''); assert.ok(await native());
    report.checks.push('Only failed source tab shows !; real toolbar popup button opens the separate reader on click and clears the offer');
    const restricted = await actionReader(s,name,page,undefined,() => shortcut('alt+shift+k'));
    await restricted.waitForFunction(() => document.querySelector('#status').textContent==='Rendered');
    assert.equal(await restricted.evaluate(() => document.querySelector('#raw').textContent),'# Restricted\n\n- Raw text\n'); await restricted.close();
    assert.equal(f.requests.filter(r=>r.path==='/locked.md').length,1); report.checks.push('Separate-reader shortcut captures the CSP-restricted source without reloading it');
    await shortcut('alt+shift+m'); await waitBadge('!'); await page.goto(lockedURL); await waitBadge('');
    assert.ok(await native()); assert.deepEqual(await tabs(), before);
    report.checks.push('Same-URL replacement clears the one-time failure offer without opening or capturing the new document');
    await page.goto(f.other+'/latin.md'); await triggerAction(s,name,page); assert.equal(await heading(),'Café');
    await settings.click('#preview-all-off'); await settings.waitForFunction(() => /All-sites preview is off/.test(document.querySelector('#preview-status').textContent));
    assert.equal(await broad(),false); await page.waitForFunction(() => !document.body.hidden && !document.querySelector('#markkind-preview'), {polling:50});
    assert.deepEqual(Object.keys(await settings.evaluate(() => chrome.storage.local.get(null))).filter(k=>k!=='mode'),[]);
    report.checks.push('All-sites off removes broad browser permission, restores native text, no document URLs or bytes in local storage');
  } catch (e) {
    if (s && name==='firefox') {
      const driver=s.page.driver; await driver.setContext('chrome');
      try { console.error(await driver.executeScript(`return Services.console.getMessageArray().slice(-50).map(m=>m.errorMessage??m.message).filter(Boolean)`)); } finally { await driver.setContext('content'); }
    }
    report.error = String(e); console.error(name,e); process.exitCode=1;
  }
  finally { if(s) await s.browser.close(); await f.close(); await writeFile(`test-results/${name}-web-preview.json`,JSON.stringify(report,null,2)+'\n'); console.log(name,report.checks); }
}
