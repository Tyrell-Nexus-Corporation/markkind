// Browser regressions for the independent review's concrete findings.
import assert from 'node:assert/strict';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function regressions({ page, sourcePage, fixture, check, open, approve, waitStatus, facts }) {
  await check('Keep blocked wins over an earlier resource permission reply; a fresh approval still works', async () => {
    const path = '/choice.png?view=west';
    await sourcePage.evaluate(path => { document.body.textContent = `# Harbor lights\n\n![West](${path})\n`; }, path);
    await page.click('#refresh'); await page.waitForFunction(() => !!document.querySelector('#resources button[data-deny-url$="choice.png?view=west"]'));
    // Hold the result of the real, already-granted host check, not the user decision or fetch.
    await page.evaluate(() => {
      const request = chrome.permissions.request.bind(chrome.permissions);
      chrome.permissions.request = async value => {
        chrome.permissions.request = request;
        const allowed = await request(value);
        return new Promise(resolve => { window.finishChoicePermission = () => resolve(allowed); });
      };
    });
    await page.click(`#resources button[data-url$="${path}"]`);
    await page.waitForFunction(() => !!window.finishChoicePermission);
    await page.click(`#resources button[data-deny-url$="${path}"]`);
    await page.evaluate(() => { window.finishChoicePermission(); delete window.finishChoicePermission; });
    await waitStatus('Resource kept blocked.');
    const frame = await page.renderer();
    assert.equal((await facts()).grants.includes(fixture.base+path),false);
    assert.equal(await frame.evaluate(() => !!document.querySelector('img[src]')),false);
    assert.equal(fixture.requests.some(r => r.path===path),false);
    await approve(path);
    await frame.waitForFunction(() => document.querySelector('img[src]')?.naturalWidth===1);
    const hits = fixture.requests.filter(r => r.path===path);
    assert.equal(hits.length,1); assert.equal(hits[0].cookie,false); assert.equal(hits[0].authorization,false); assert.equal(hits[0].referer,null);
    await page.click('#revoke');
  });
  await check('review: concurrent grants finish independently', async () => {
    await sourcePage.evaluate(() => { document.body.textContent = '# Image mapping\n\n![A](image.png?review=A)\n![B](slow.png?review=B)\n'; });
    await page.click('#refresh'); await waitStatus('Rendered');
    await approve('/slow.png?review=B'); await approve('/image.png?review=A');
    const frame = await page.renderer();
    await frame.waitForFunction(() => document.querySelectorAll('#document img[src]').length === 2);
    assert.equal(fixture.requests.filter(r => r.path === '/slow.png?review=B').length, 1);
    assert.equal(fixture.requests.filter(r => r.path === '/image.png?review=A').length, 1);
    assert.equal((await facts()).grants.length, 2);
  });
  await check('review: changed and reordered references never inherit old indices', async () => {
    await sourcePage.evaluate(() => { document.body.textContent = '# Changed mapping\n\n![C](image.png?review=C)\n![B](slow.png?review=B)\n![A](image.png?review=A)\n'; });
    await page.click('#refresh'); await waitStatus('Rendered');
    const frame = await page.renderer();
    const result = await frame.evaluate(() => [...document.querySelectorAll('#document img')].map(img => ({ alt: img.alt, approved: img.getAttribute('data-approved-url'), loaded: img.hasAttribute('src') })));
    assert.equal(result[0].loaded, false); assert.equal(result[0].approved, null);
    assert.ok(result[1].approved.endsWith('/slow.png?review=B'));
    assert.ok(result[2].approved.endsWith('/image.png?review=A'));
    assert.equal(fixture.requests.some(r => r.path === '/image.png?review=C'), false);
  });
  await check('review: delayed previous result cannot clear a newer job deadline', async () => {
    const frame = await page.renderer();
    await frame.evaluate(() => {
      const send = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(message, ...args) {
        send.call(this, message, ...args);
        if (message.kind === 'rendered') {
          MessagePort.prototype.postMessage = send;
          window.deliverOldResult = () => send.call(this, message);
        }
      };
    });
    await page.click('#refresh'); await waitStatus('Rendered');
    await page.click('#stall'); await waitStatus('Worker started');
    await frame.evaluate(() => { window.deliverOldResult(); delete window.deliverOldResult; });
    await waitStatus('Render deadline exceeded; worker terminated');
  });
  await check('review: initial capture is invalidated by same-URL navigation', async () => {
    await sourcePage.goto(`${fixture.base}/app`);
    await sourcePage.goto(`${fixture.base}/doc.md`);
    await page.evaluate(() => {
      const execute = chrome.scripting.executeScript.bind(chrome.scripting);
      chrome.scripting.executeScript = async (...args) => {
        const result = await execute(...args);
        chrome.scripting.executeScript = execute;
        window.capturePending = true;
        return new Promise(resolve => { window.releaseCapture = () => resolve(result); });
      };
    });
    await page.click('#open'); await page.waitForFunction(() => window.capturePending === true);
    await sourcePage.goto(`${fixture.base}/doc.md`);
    await page.waitForFunction(() => /invalidated/.test(document.querySelector('#status').textContent));
    await page.evaluate(() => { window.releaseCapture(); delete window.releaseCapture; delete window.capturePending; });
    await delay(150);
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), '');
    assert.match(await page.evaluate(() => document.querySelector('#status').textContent), /invalidated/);
    await open(`${fixture.base}/doc.md`);
  });
  await check('review: revocation cancels a pending selected-file snapshot', async () => {
    const before = await page.evaluate(() => document.querySelector('#raw').textContent);
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = async function() {
        const data = await read.call(this);
        Blob.prototype.arrayBuffer = read;
        window.filePending = true;
        return new Promise(resolve => { window.releaseFile = () => resolve(data); });
      };
    });
    await page.selectFile('#file', fixture.file); await page.waitForFunction(() => window.filePending === true);
    await page.click('#revoke');
    await page.evaluate(() => { window.releaseFile(); delete window.releaseFile; delete window.filePending; });
    await delay(150);
    assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), before);
    assert.deepEqual((await facts()).grants, []);
  });
}
