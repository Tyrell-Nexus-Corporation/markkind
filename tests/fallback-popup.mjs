// Click the actual action popup, not a copy opened as a normal extension tab.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { triggerAction } from './launch.mjs';

export async function clickFallback(session, name, sourcePage) {
  await triggerAction(session, name, sourcePage);
  if (name === 'chrome') {
    const target = await session.browser.waitForTarget(t => t.url().startsWith(`chrome-extension://${session.id}/fallback.html#`), {timeout:5000});
    const popup = await target.asPage();
    await popup.waitForSelector('#separate', {visible:true});
    assert.equal(await popup.$eval('#separate', b => b.textContent), 'Open this document in the separate reader');
    await popup.click('#separate');
  } else {
    // Marionette doesn't expose a normal window handle for action popups. The single
    // primary button spans the bottom of the browser-owned panel in our isolated display.
    assert.equal(process.env.MARKKIND_VIRTUAL_DISPLAY,'1');
    const driver = sourcePage.driver;
    await driver.setContext('chrome');
    try {
      const point = await driver.wait(() => driver.executeScript(`
        const popup = [...document.querySelectorAll('browser')].find(b => b.currentURI?.spec.includes('/fallback.html#') && b.getBoundingClientRect().height > 90);
        if (!popup) return null;
        const r = popup.getBoundingClientRect();
        return [Math.round(window.mozInnerScreenX+r.x+r.width/2), Math.round(window.mozInnerScreenY+r.bottom-35)];`),5000,'Firefox toolbar popup did not appear');
      execFileSync('xdotool',['mousemove',...point.map(String),'click','1']);
    } finally { await driver.setContext('content'); }
  }
}
