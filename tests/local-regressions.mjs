// Instrument the real Firefox isolated-world transport to prove active abort.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
export async function localRegressions({ name, page, fixture, check, waitStatus, facts }) {
  await check('pause during final permission verification prevents a local commit',async()=>{
    const before=await page.evaluate(()=>document.querySelector('#raw').textContent);
    await page.evaluate(()=>{
      const allowed=chrome.extension.isAllowedFileSchemeAccess.bind(chrome.extension);
      chrome.extension.isAllowedFileSchemeAccess=async()=>{
        const stack=new Error().stack;const result=await allowed();
        if(stack.includes('localRead')&&!stack.includes('localBytes')){
          chrome.extension.isAllowedFileSchemeAccess=allowed;window.finalPermissionPending=true;
          return new Promise(resolve=>{window.releaseFinalPermission=()=>resolve(result);});
        }
        return result;
      };
    });
    await writeFile(fixture.file,fixture.localText.replace('revision one','permission race'));
    await page.click('#local');await page.waitForFunction(()=>window.finalPermissionPending);
    await page.click('#pause');
    await page.evaluate(()=>{window.releaseFinalPermission();delete window.releaseFinalPermission;delete window.finalPermissionPending;});
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),before);
    await writeFile(fixture.file,fixture.localText.replace('revision one','revision two'));
    await page.click('#refresh');await waitStatus('Rendered');
  });
  if (name !== 'firefox') return;
  const probe = fn => page.evaluate(async code => {
    const source = JSON.parse(document.querySelector('#diagnostics').textContent).source;
    const result = await chrome.scripting.executeScript({ target: { tabId: source.tabId, frameIds: [0] }, func: code === 'install' ? () => {
      const native = fetch;
      globalThis.localProbe = { started: false, aborted: false };
      globalThis.fetch = (url, options) => {
        globalThis.fetch = native;
        globalThis.localProbe.started = true;
        return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => {
          globalThis.localProbe.aborted = true; reject(new DOMException('Cancelled', 'AbortError'));
        }, { once: true }));
      };
    } : () => globalThis.localProbe });
    return result[0].result;
  }, fn);
  await check('Firefox local read disconnect aborts in the source tab and recovers', async () => {
    const before = await page.evaluate(() => document.querySelector('#raw').textContent);
    await probe('install'); await page.click('#local');
    for (let i=0; i<30 && !(await probe('state')).started; i++) await new Promise(r=>setTimeout(r,20));
    assert.equal((await probe('state')).started, true);
    await page.click('#cancel');
    for (let i=0; i<30 && !(await probe('state')).aborted; i++) await new Promise(r=>setTimeout(r,20));
    assert.equal((await probe('state')).aborted, true);
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), before);
    await page.click('#local'); await waitStatus('Rendered');
    assert.ok((await facts()).source.url.startsWith('file:'));
  });
  await check('reopening while a local read is pending starts the new source session', async () => {
    const before=(await facts()).stamp.session;
    await probe('install'); await page.click('#local');
    for(let i=0;i<30 && !(await probe('state')).started;i++) await new Promise(r=>setTimeout(r,20));
    assert.equal((await probe('state')).started,true);
    await page.click('#open'); await waitStatus('Rendered');
    assert.notEqual((await facts()).stamp.session,before);
    assert.equal((await probe('state')).aborted,true);
    assert.match(await page.evaluate(()=>document.querySelector('#raw').textContent),/Local revision two/);
  });
}
