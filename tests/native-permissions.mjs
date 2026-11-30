// Native consent in disposable browsers. Never sends OS keys on the user's display.
import { execFileSync } from 'node:child_process';
export async function preparePermission(session, name) {
  if (process.env.MARKKIND_VIRTUAL_DISPLAY !== '1' || !process.env.DISPLAY) throw new Error('Chrome native consent tests require the isolated Xvfb runner');
  const pid=name==='chrome' ? session.browser.process().pid : (await session.page.driver.getCapabilities()).get('moz:processID');
  const windows = execFileSync('xdotool', ['search', '--onlyvisible', '--pid', String(pid), '--class', name==='chrome' ? 'google-chrome' : 'firefox'], { encoding:'utf8' }).trim().split(/\s+/);
  if (windows.length !== 1) throw new Error(`Expected one disposable Chrome window, found ${windows.length}`);
  execFileSync('xdotool', ['windowfocus', windows[0]]);
}
export async function nativePermission(session, name, allowed = true) {
  if (name === 'firefox') {
    const driver=session.page.driver;
    await driver.setContext('chrome');
    try {
      await driver.wait(() => driver.executeScript('return document.getElementById("addon-webext-permissions-notification")?.getAttribute("buttonlabel") === "Allow"'), 5000);
      const selector=allowed ? '.popup-notification-primary-button' : '.popup-notification-secondary-button';
      await driver.executeScript('document.querySelector(arguments[0]).click()',`#addon-webext-permissions-notification ${selector}`);
    } finally { await driver.setContext('content'); }
  } else {
    await preparePermission(session,name);
    // Chrome initially focuses Deny. Tab selects Allow. This is a native prompt,
    // not an extension API override. Callers verify the resulting browser grant.
    await new Promise(resolve=>setTimeout(resolve,1000));
    execFileSync('xdotool', ['key', ...(allowed ? ['Tab'] : []), 'Return']);
  }
}
