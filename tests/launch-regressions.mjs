// Launch identity and cancellation races against the installed controller.
import assert from 'node:assert/strict';
import { actionReader } from './launch.mjs';
async function backgroundCapture(session,name,action){
  const target=name==='chrome'?await session.browser.waitForTarget(target=>target.type()==='service_worker'&&target.url().endsWith('/background.js')):undefined;
  const context=target?await target.worker():session.page;
  return context.evaluate(async action=>{
    const host=typeof window==='undefined'?globalThis:await chrome.runtime.getBackgroundPage();
    if(action==='arm'){
      const execute=host.chrome.scripting.executeScript.bind(host.chrome.scripting);
      host.chrome.scripting.executeScript=(...args)=>{
        host.chrome.scripting.executeScript=execute;host.launchReadPending=true;
        return new Promise(resolve=>{host.releaseLaunchRead=()=>resolve(execute(...args));});
      };
    }else if(action==='release'){host.releaseLaunchRead();delete host.releaseLaunchRead;delete host.launchReadPending;}
    else return host.launchReadPending;
  },action);
}
export async function launchRegressions({ session, name, page, sourcePage, fixture, check }) {
  await check('stale action identity rejects same-URL replacement before source acquisition',async()=>{
    const identity=await page.evaluate(async url=>{
      const tab=(await chrome.tabs.query({})).find(tab=>tab.url===url);
      const results=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:()=>({url:location.href,navigation:performance.timeOrigin})});
      return {tab:tab.id,...results[0].result,documentId:results[0].documentId};
    },`${fixture.base}/doc.md`);
    await sourcePage.goto(`${fixture.base}/doc.md`);
    const launch=new URL(session.url);
    launch.searchParams.set('tab',String(identity.tab));launch.searchParams.set('source',identity.url);
    launch.searchParams.set('navigation',String(identity.navigation));launch.searchParams.set('document',identity.documentId);
    const stale=await session.browser.newPage();
    try{
      await stale.goto(launch.href);
      await stale.waitForFunction(()=>/Error|invalidated|changed|document/i.test(document.querySelector('#status').textContent) && document.querySelector('#status').textContent!=='Sandbox ready');
      assert.equal(await stale.evaluate(()=>document.querySelector('#raw').textContent),'');
      assert.equal(await stale.evaluate(()=>location.search),'');
    }finally{await stale.close();}
  });
  await check('navigation during the background action identity lookup cannot authorize its replacement',async()=>{
    await backgroundCapture(session,name,'arm');
    let signalTriggered;
    const triggered=new Promise(resolve=>{signalTriggered=resolve;});
    const launched=actionReader(session,name,sourcePage,signalTriggered);
    await triggered;
    const deadline=Date.now()+5000;
    while(!await backgroundCapture(session,name,'pending')){
      if(Date.now()>deadline)throw new Error('Background action did not reach the held lookup');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    await sourcePage.goto(`${fixture.base}/doc.md`);
    await backgroundCapture(session,name,'release');
    const rejected=await launched;
    try{
      await rejected.waitForFunction(()=>/Source changed during the open action/.test(document.querySelector('#status').textContent));
      assert.equal(await rejected.evaluate(()=>document.querySelector('#raw').textContent),'');
    }finally{await rejected.close();}
  });
  await check('close during pending launch acquisition cannot reopen the document',async()=>{
    await page.evaluate(url=>{
      document.querySelector('#source').value=url;
      const query=chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query=async(...args)=>{const tabs=await query(...args);chrome.tabs.query=query;window.queryPending=true;return new Promise(resolve=>{window.releaseQuery=()=>resolve(tabs);});};
    },`${fixture.base}/doc.md`);
    await page.click('#open');await page.waitForFunction(()=>window.queryPending);
    await page.click('#close');
    await page.evaluate(()=>{window.releaseQuery();delete window.releaseQuery;delete window.queryPending;});
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(await page.evaluate(()=>document.querySelector('#raw').textContent),'');
    assert.match(await page.evaluate(()=>document.querySelector('#status').textContent),/closed/);
  });
  await check('extension action diagnoses HTML applications instead of rendering them as Markdown',async()=>{
    await sourcePage.goto(`${fixture.base}/app`);
    const unsupported=await actionReader(session,name,sourcePage);
    try{
      await unsupported.waitForFunction(()=>/Unsupported source content type/.test(document.querySelector('#status').textContent));
      assert.equal(await unsupported.evaluate(()=>document.querySelector('#raw').textContent),'');
    }finally{await unsupported.close();}
  });
}
