// Real browser binaries, fresh profiles, and native development-extension installation.
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';
import { Builder, By } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
class FirefoxPage {
  constructor(driver, handle, frame = false) { this.driver = driver; this.handle = handle; this.frame = frame; }
  async focus() { await this.driver.switchTo().window(this.handle); await this.driver.switchTo().defaultContent(); if (this.frame) await this.driver.switchTo().frame(await this.driver.findElement(By.id('renderer'))); }
  async evaluate(fn, ...args) {
    try { await this.focus(); return await this.driver.executeScript(`return (${fn.toString()})(...arguments)`, ...args); }
    catch (error) { error.message += `\nFirefox evaluation: ${fn.toString().slice(0, 400)}`; throw error; }
  }
  async goto(url) { await this.focus(); await this.driver.get(url); }
  async click(selector) { await this.evaluate(selector => { for (let node = document.querySelector(selector)?.parentElement; node; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true; }, selector); await this.focus(); await this.driver.findElement(By.css(selector)).click(); }
  async selectFile(selector, path) { await this.focus(); await this.driver.findElement(By.css(selector)).sendKeys(path); }
  async waitForFunction(fn, options = {}, ...args) { return this.driver.wait(() => this.evaluate(fn, ...args), options.timeout ?? 10000, `Firefox predicate: ${fn.toString()}`); }
  async screenshot({ path }) { await this.focus(); await writeFile(path, Buffer.from(await this.driver.takeScreenshot(), 'base64')); }
  async close() { await this.focus(); await this.driver.close(); }
  async content() { return this.evaluate(() => document.documentElement.outerHTML); }
  async renderer() { return new FirefoxPage(this.driver, this.handle, true); }
}
export async function launch(name, { downloadDir, nativeViewport = false, fixtureHome } = {}) {
  if (name === 'firefox') {
    const identity = JSON.parse(await readFile('dist/firefox-identity.json', 'utf8'));
    const bytes = await readFile('dist/markkind-firefox.xpi');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), identity.sha256);
    const zip = await JSZip.loadAsync(bytes);
    const manifestText = await zip.file('manifest.json').async('string');
    assert.equal(createHash('sha256').update(manifestText).digest('hex'), identity.files['manifest.json']);
    const manifest = JSON.parse(manifestText), addonID = manifest.browser_specific_settings.gecko.id;
    assert.equal(typeof addonID, 'string'); assert.ok(addonID.length);
    const options = new firefox.Options().setBinary('/usr/bin/firefox').addArguments(...(process.env.HEADED === '1' ? [] : ['-headless'])).setPreference('extensions.webextensions.uuids', JSON.stringify({ [addonID]: '9fdb64a1-51cf-4ae9-98e3-1f6ee3478ff4' }));
    if (fixtureHome) options.setProfile(resolve(fixtureHome, '.pki/nssdb')).setAcceptInsecureCerts(false);
    if (downloadDir) options.setPreference('browser.download.folderList', 2).setPreference('browser.download.dir', downloadDir);
    const driver = await new Builder().forBrowser('firefox').setFirefoxService(new firefox.ServiceBuilder().addArguments('--allow-system-access')).setFirefoxOptions(options).build();
    try {
      await driver.manage().setTimeouts({ script: 10000, pageLoad: 30000, implicit: 0 });
      const id = await driver.installAddon(resolve('dist/markkind-firefox.xpi'), true);
      assert.equal(id, addonID);
      await driver.manage().window().setRect({ width: 1280, height: 1000 });
      const browser = {
        close: () => driver.quit(),
        version: async () => `Firefox/${(await driver.getCapabilities()).get('browserVersion')}`,
        newPage: async () => {
          const handles = await driver.getAllWindowHandles();
          if (handles[0]) await driver.switchTo().window(handles[0]);
          await driver.switchTo().newWindow('tab');
          return new FirefoxPage(driver, await driver.getWindowHandle());
        }
      };
      const page = await browser.newPage();
      const url = 'moz-extension://9fdb64a1-51cf-4ae9-98e3-1f6ee3478ff4/reader.html';
      await page.goto(url);
      return { browser, page, id, url };
    } catch (error) { await driver.quit(); throw error; }
  }
  const browser = await puppeteer.launch({
    ...(fixtureHome ? { env: { ...process.env, HOME: fixtureHome, XDG_DATA_HOME: resolve(fixtureHome, '.local/share') } } : {}),
    browser: 'chrome', executablePath: '/usr/bin/google-chrome-stable',
    defaultViewport: nativeViewport ? null : { width: 1280, height: 1000 },
    headless: process.env.HEADED !== '1', pipe: true, enableExtensions: true,
    ...(downloadDir ? { downloadBehavior: { policy: 'allow', downloadPath: downloadDir } } : {}),
    args: ['--enable-unsafe-extension-debugging', ...(process.env.MARKKIND_VIRTUAL_DISPLAY === '1' ? ['--ozone-platform=x11'] : []),
      ...(nativeViewport ? ['--force-device-scale-factor=1','--window-size=1050,1000'] : [])]
  });
  try {
    const id = await browser.installExtension(resolve('dist/chrome'));
    const url = `chrome-extension://${id}/reader.html`;
    const page = await chromePage(browser, url);
    return { browser, page, id, url };
  } catch (error) { await browser.close(); throw error; }
}

async function chromePage(browser, url, existing) {
  const page = existing ?? await browser.newPage();
  if (!existing) await page.goto(url);
  const click = page.click.bind(page);
  page.click = async (selector, ...args) => { await page.bringToFront(); await page.evaluate(selector => { for (let node = document.querySelector(selector)?.parentElement; node; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true; }, selector); return click(selector, ...args); };
  page.selectFile = async (selector, path) => { await page.bringToFront(); await (await page.$(selector)).uploadFile(path); };
  const wait = page.waitForFunction.bind(page);
  page.waitForFunction = (fn, options, ...args) => wait(fn, { polling: 50, ...options }, ...args);
  page.renderer = async () => {
    const frame = page.frames().find(frame => frame.url().endsWith('/renderer.html'));
    if (!frame) throw new Error('Renderer frame unavailable');
    return { evaluate: frame.evaluate.bind(frame), waitForFunction: (fn, options, ...args) => frame.waitForFunction(fn, { polling: 50, ...options }, ...args) };
  };
  page.setDefaultTimeout(10000);
  return page;
}

// Exercise the real per-extension file-access setting, never a security pref.
export async function fileAccess(session, name, allowed) {
  const settings = await session.browser.newPage();
  try {
    if (name === 'chrome') {
      await settings.goto('chrome://extensions/');
      await settings.evaluate(() => new Promise(resolve => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve)));
      await settings.evaluate((id, allowed) => new Promise((resolve, reject) => {
        chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, fileAccess: allowed }, () => chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve());
      }), session.id, allowed);
      if (session.page.isClosed()) {
        session.page = await chromePage(session.browser, session.url);
        await session.page.waitForFunction(() => document.querySelector('#status').textContent === 'Sandbox ready');
      }
    } else {
      await settings.goto('about:addons');
      await settings.click('#category-extension');
      await settings.waitForFunction(() => document.querySelector('addon-card'));
      await settings.click(`addon-card[addon-id="${session.id}"] .addon-name-link`);
      await settings.waitForFunction(() => document.querySelector('addon-details'));
      await settings.click('#details-deck-button-permissions');
      const selector = '[permission-type="file_scheme_access"]';
      const current = await settings.evaluate(selector => document.querySelector(selector).pressed, selector);
      if (current !== allowed) await settings.click(selector);
    }
    await session.page.waitForFunction(async allowed => await chrome.extension.isAllowedFileSchemeAccess() === allowed, {}, allowed);
  } finally { await settings.close(); }
}

export async function triggerAction(session, name, sourcePage) {
  if (name === 'chrome') {
    await sourcePage.bringToFront();
    const extension = (await session.browser.extensions()).get(session.id);
    await sourcePage.triggerExtensionAction(extension);
    return;
  }
  await sourcePage.focus();
  const driver=sourcePage.driver;

  await driver.setContext('chrome');
  try {
    await driver.executeScript('document.getElementById("unified-extensions-button").click()');
    const selector=`.unified-extensions-item-action-button[data-extensionid="${session.id}"]`;
    await driver.wait(()=>driver.executeScript('return !!document.querySelector(arguments[0])',selector),5000);
    await driver.executeScript('document.querySelector(arguments[0]).click()',selector);
  } finally { await driver.setContext('content'); }
}
export async function actionReader(session, name, sourcePage, onTriggered, trigger = triggerAction) {
  const before = new Set(name === 'chrome' ? session.browser.targets() : await sourcePage.driver.getAllWindowHandles());
  await trigger(session, name, sourcePage); onTriggered?.();
  if (name === 'chrome') {
    const target = await session.browser.waitForTarget(t => !before.has(t) && t.type()==='page' && t.url().startsWith(session.url));
    return chromePage(session.browser, session.url, await target.page());
  }
  const driver = sourcePage.driver;
  const handle=await driver.wait(async()=> (await driver.getAllWindowHandles()).find(h=>!before.has(h)),5000);
  return new FirefoxPage(driver,handle);
}
// Reload a previewed tab and wait for the new document's preview. The old page also
// satisfies `body.hidden` until it unloads, and a new page briefly has no body.
export async function reloadPreview(page, reload) {
  await page.evaluate(() => { window.markkindBeforeReload = true; });
  reload();
  await page.waitForFunction(() => !window.markkindBeforeReload && !!document.body?.hidden);
}
