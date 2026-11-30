// Installed-reader checks for presentation and the local reload lifecycle.
import assert from 'node:assert/strict';
import { writeFile, unlink } from 'node:fs/promises';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function readerRegressions({ name, page, sourcePage, fixture, check, facts, waitStatus }) {
  const frame = await page.renderer();
  const documentText = title => `# ${title}\n\nCafé 日本語, مرحبا\n\n[Section](#section-12) and [web link](https://example.com/reading?q=1#part).\n\n![sibling](sibling.png)\n\n| Name | Value |\n| --- | --- |\n| Alpha | **bold** |\n\n- First\n- Second\n\n\`\`\`js\nconst inert = '<script>';\n\`\`\`\n\n` + Array.from({length:28},(_,i)=>`## Section ${i}\n\nParagraph ${i}. ${'Ordinary reading content. '.repeat(12)}\n`).join('\n');
  await check('reader typography, theme, raw mode, safe links and blocked formats', async () => {
    await writeFile(fixture.file, documentText('Reader fixture')+'\n![unsupported](vector.svg)\n');
    await page.click('#refresh'); await waitStatus('Rendered');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('table tbody tr').length), 1);
    assert.match(await frame.evaluate(() => document.querySelector('pre code').textContent), /const inert/);
    assert.match(await frame.evaluate(() => document.body.textContent), /مرحبا/);
    assert.match(await frame.evaluate(() => document.body.textContent), /Image blocked: unsupported/);
    await page.evaluate(() => { const theme=document.querySelector('#theme');theme.value='light';theme.dispatchEvent(new Event('change',{bubbles:true})); });
    await frame.waitForFunction(() => document.documentElement.dataset.theme==='light');
    const light=await frame.evaluate(()=>getComputedStyle(document.body).color);
    const prior=await facts(); assert.ok(prior.grants.some(url=>url.endsWith('sibling.png')));
    const y=await frame.evaluate(()=>{const heading=document.querySelector('#section-12'); heading.scrollIntoView(); getSelection().selectAllChildren(heading); return scrollY;});
    assert.ok(y>0);
    await page.evaluate(() => { const theme=document.querySelector('#theme');theme.value='dark';theme.dispatchEvent(new Event('change',{bubbles:true})); });
    await frame.waitForFunction(() => document.documentElement.dataset.theme==='dark');
    assert.notEqual(await frame.evaluate(()=>getComputedStyle(document.body).color),light);
    assert.equal(await frame.evaluate(()=>getSelection().toString()),'Section 12'); assert.equal(await frame.evaluate(()=>scrollY),y);
    const after=await facts(); assert.deepEqual(after.stamp,prior.stamp); assert.deepEqual(after.grants,prior.grants);
    assert.ok(await frame.evaluate(()=>document.querySelector('img[data-resource][src]')?.naturalWidth>0));
    await frame.evaluate(()=>getSelection().removeAllRanges());
    await page.click('#raw-toggle');
    assert.equal(await page.evaluate(() => document.querySelector('#raw-panel').hidden), false);
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), documentText('Reader fixture')+'\n![unsupported](vector.svg)\n');
    await page.click('#raw-toggle');
    const count = fixture.requests.length;
    await frame.evaluate(() => [...document.querySelectorAll('a')].find(a=>a.textContent==='Section').click());
    const anchor=await frame.evaluate(()=>{const heading=document.querySelector('#section-12');return {top:heading.getBoundingClientRect().top,margin:parseFloat(getComputedStyle(heading).scrollMarginTop),padding:parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||0,contentsBottom:document.querySelector('[id="reader:contents"]')?.getBoundingClientRect().bottom??0};});
    assert.ok(anchor.top>=anchor.contentsBottom-1&&Math.abs(anchor.top-anchor.margin-anchor.padding)<=1,JSON.stringify(anchor));
    await frame.evaluate(() => [...document.querySelectorAll('a')].find(a=>a.textContent==='web link').click());
    await page.waitForFunction(() => !document.querySelector('#navigation').hidden);
    assert.equal(await page.evaluate(() => document.querySelector('#confirm-link').href),'https://example.com/reading?q=1#part');
    assert.equal(fixture.requests.length,count);
    await page.click('#dismiss-link');
    await page.evaluate(()=>{document.querySelector('#advanced').open=false;document.querySelector('#resource-panel').open=false;scrollTo(0,0);});
    await frame.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:`test-results/${name}-reader.png`});
  });
  await check('unchanged local checks do not advance source revision or parse again', async () => {
    const before=(await facts()).stamp;
    await page.click('#local'); await delay(1200);
    const after=(await facts()).stamp;
    assert.equal(after.revision,before.revision);assert.equal(after.job,before.job);
  });
  await check('hidden reader stops source reads and resumes with one eligible check', async () => {
    await page.click('#refresh'); await waitStatus('Rendered');
    const before=(await facts()).sourceReadCount;
    if(name==='chrome') await sourcePage.bringToFront(); else await sourcePage.focus();
    await delay(1400);
    if(name==='chrome') await page.bringToFront(); else await page.focus();
    await delay(250);
    assert.equal((await facts()).sourceReadCount,before+1);
  });
  await check('local live reload preserves a surviving block, theme and trusted focus', async () => {
    await frame.evaluate(() => document.querySelector('#section-12').scrollIntoView());
    const before=await frame.evaluate(() => document.querySelector('#section-12').getBoundingClientRect().top);
    await page.evaluate(() => document.querySelector('#raw-toggle').focus());
    await writeFile(fixture.file,'Introductory paragraph.\n\n'+documentText('Reader fixture'));
    await frame.waitForFunction(() => document.querySelector('#document').textContent.startsWith('Introductory paragraph.'));
    assert.ok(Math.abs(await frame.evaluate(() => document.querySelector('#section-12').getBoundingClientRect().top)-before)<3);
    assert.equal(await page.evaluate(() => document.activeElement.id),'raw-toggle');
    assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme),'dark');
    assert.ok((await facts()).grants.some(url=>url.endsWith('sibling.png')));
  });
  await check('removed reading anchor falls back to proportional scroll position',async()=>{
    await frame.evaluate(()=>document.querySelector('#section-12').scrollIntoView());
    const ratio=await frame.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
    await writeFile(fixture.file,documentText('Fallback revision').replace('## Section 12\n\n',''));
    await frame.waitForFunction(()=>document.querySelector('h1').textContent==='Fallback revision');
    assert.equal(await frame.evaluate(()=>document.querySelector('#section-12')),null);
    assert.ok(Math.abs(await frame.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight))-ratio)<0.01);
    await writeFile(fixture.file,documentText('Reader fixture'));
    await frame.waitForFunction(()=>document.querySelector('h1').textContent==='Reader fixture'&&document.querySelector('#section-12'));
  });
  await check('selection holds replacement and applies only the newest snapshot', async () => {
    await frame.evaluate(() => {const range=document.createRange();range.selectNodeContents(document.querySelector('#section-12'));getSelection().removeAllRanges();getSelection().addRange(range);});
    await writeFile(fixture.file,documentText('Held revision A'));
    await page.waitForFunction(() => !document.querySelector('#apply-update').hidden);
    assert.equal(await frame.evaluate(() => document.querySelector('h1').textContent),'Reader fixture');
    await frame.evaluate(()=>{
      const Native=Worker;window.beforeHeldWorker=Native;window.holdNextResult=true;
      window.Worker=class extends Native { constructor(...args) { super(...args);this.addEventListener('message',event=>{
        if(event.data.kind==='result'&&window.holdNextResult){event.stopImmediatePropagation();window.holdNextResult=false;window.releaseHeldResult=()=>this.dispatchEvent(new MessageEvent('message',{data:event.data}));}
      });}};
    });
    await writeFile(fixture.file,documentText('Held revision B'));
    await page.waitForFunction(() => document.querySelector('#raw').textContent.includes('# Held revision B'));
    await frame.waitForFunction(()=>typeof window.releaseHeldResult==='function');
    await page.click('#apply-update');
    await frame.evaluate(()=>{window.releaseHeldResult();window.Worker=window.beforeHeldWorker;delete window.releaseHeldResult;delete window.beforeHeldWorker;});
    await frame.waitForFunction(() => document.querySelector('h1').textContent==='Held revision B');
    assert.equal(await frame.evaluate(() => getSelection().toString()),'');
  });
  await check('raw view mode and line position survive refresh', async () => {
    await page.click('#raw-toggle');
    await page.evaluate(()=>{document.querySelector('#raw-panel').scrollTop=500;document.querySelector('#raw-toggle').focus();});
    const before=await page.evaluate(()=>document.querySelector('#raw-panel').scrollTop);
    await writeFile(fixture.file,documentText('Raw revision'));
    await page.waitForFunction(()=>document.querySelector('#raw').textContent.includes('# Raw revision'));
    assert.equal(await page.evaluate(()=>document.querySelector('#raw-panel').hidden),false);
    assert.ok(Math.abs(await page.evaluate(()=>document.querySelector('#raw-panel').scrollTop)-before)<3);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'raw-toggle');
    await page.click('#raw-toggle');
    await frame.waitForFunction(()=>document.querySelector('h1').textContent==='Raw revision');
  });
  await check('missing file retains the last document, pauses after three failures and recovers', async () => {
    await unlink(fixture.file);
    await page.waitForFunction(() => /paused after three failures/.test(document.querySelector('#status').textContent),{timeout:15000});
    assert.equal(await frame.evaluate(() => document.querySelector('h1').textContent),'Raw revision');
    await writeFile(fixture.file,documentText('Recovered'));
    await page.click('#refresh');
    await frame.waitForFunction(() => document.querySelector('h1').textContent==='Recovered');
  });
  await check('paused reload does not acquire changed source until resumed', async () => {
    await page.click('#pause');
    const before=(await facts()).stamp.revision;
    await writeFile(fixture.file,documentText('Paused edit'));
    await delay(1300);
    assert.equal((await facts()).stamp.revision,before);
    await page.click('#pause');
    await frame.waitForFunction(() => document.querySelector('h1').textContent==='Paused edit');
  });
  await writeFile(fixture.file,fixture.localText.replace('revision one','revision two'));
  await page.click('#refresh');await waitStatus('Rendered');
}
