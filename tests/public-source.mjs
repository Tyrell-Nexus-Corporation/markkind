// Optional live-network smoke, separate from the deterministic fixture suite.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { launch, actionReader } from './launch.mjs';
import { nativePermission, preparePermission } from './native-permissions.mjs';
import { publicReadmeURL as url } from './fixtures.mjs';
const results=[];
for(const name of process.argv.slice(2).length?process.argv.slice(2):['chrome','firefox']){
  const session=await launch(name);
  try{
    await session.page.waitForFunction(()=>document.querySelector('#status').textContent==='Sandbox ready');
    const source=await session.browser.newPage();await source.goto(url);
    const text=await source.evaluate(()=>document.body.textContent);
    assert.ok(text.length>100 && text.includes('marked'),'Expected a real raw Markdown README');
    await preparePermission(session,name);
    await session.page.evaluate(url=>{document.querySelector('#source').value=url;},url);
    await session.page.click('#open');await nativePermission(session,name,true);
    await session.page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
    assert.equal(await session.page.evaluate(()=>document.querySelector('#raw').textContent),text);
    assert.equal(await session.page.evaluate(()=>chrome.permissions.contains({origins:['https://raw.githubusercontent.com/*']})),true);
    const reader=await actionReader(session,name,source);
    await reader.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
    assert.equal(await reader.evaluate(()=>document.querySelector('#raw').textContent),text);
    const revision=await reader.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent).stamp.revision);
    await reader.click('#refresh');
    await reader.waitForFunction(revision=>document.querySelector('#status').textContent==='Rendered'&&JSON.parse(document.querySelector('#diagnostics').textContent).stamp.revision>revision,{},revision);
    assert.equal(await reader.evaluate(()=>document.querySelector('#raw').textContent),text);
    const frame=await reader.renderer();
    assert.ok(await frame.evaluate(()=>document.querySelector('#document').textContent.length)>100);
    await reader.screenshot({path:`test-results/${name}-public-reader.png`});
    await reader.click('#close');assert.equal(await reader.evaluate(()=>document.querySelector('#raw').textContent),'');
    results.push({browser:name,version:await session.browser.version(),source:url,sourceSHA256:createHash('sha256').update(text).digest('hex'),characters:text.length,result:'pass',checks:['native HTTPS host permission','complete browser-decoded source equality','extension action','manual refresh','rendered text','close']});
    console.log(name,'PASS public HTTPS raw Markdown, native host consent, action, refresh and close');
  }finally{await session.browser.close();}
}
await writeFile('test-results/public-sources.json',JSON.stringify(results,null,2)+'\n');
