// No document or permission state lives in the restartable background context.
import { isRecord } from './policy';
import { isLocalFileTab } from './file-url';
import { matchingRule, forgetRemoved, changeRules } from './preview-rules';
import { clearOffer, offerURL, readerURL, setOffer, toolbarChange } from './fallback-action';
// Read-only signal for the already displayed file. No caller-supplied URL or operation.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (message !== 'file-preview-allowed' || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.url || !isLocalFileTab(sender.url)) return;
  void chrome.extension.isAllowedFileSchemeAccess().then(reply, () => reply(false));
  return true;
});
// Only answers whether this sending document still has access; no read or URL supplied by it.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (!isRecord(message) || message.kind !== 'web-preview-check' || sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      !sender.url || sender.tab?.url !== sender.url || sender.tab.id === undefined || !sender.documentId || !/^https?:/.test(sender.url)) return;
  const {url, documentId} = sender, tabId = sender.tab.id;
  void (async () => {
    if (message.rule !== null && await matchingRule(url) !== message.rule) return false;
    const [result] = await chrome.scripting.executeScript({ target:{tabId,documentIds:[documentId]}, func:() => ({url:location.href, navigation:performance.timeOrigin}) });
    return result?.frameId === 0 && result.documentId === documentId && result.result?.url === url && result.result.navigation === message.navigation;
  })().then(reply, () => reply(false)); return true;
});
chrome.permissions.onRemoved.addListener(({origins}) => { if (origins?.length) void changeRules(() => forgetRemoved(origins)); });
chrome.action.onClicked.addListener(tab => { void openReader(tab, true); });
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading' || change.url) void clearOffer(tabId).catch(() => { /* Tab closed. */ });
});
async function identify(tab: chrome.tabs.Tab) {
  let invalidated = false;
  const changed = (id: number, change: chrome.tabs.OnUpdatedInfo): void => { if (id === tab.id && (change.status === 'loading' || change.url)) invalidated = true; };
  const removed = (id: number): void => { if (id === tab.id) invalidated = true; };
  chrome.tabs.onUpdated.addListener(changed);
  chrome.tabs.onRemoved.addListener(removed);
  try {
    if (tab.id !== undefined && tab.url && /^(https?|file):/.test(tab.url)) {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, frameIds: [0] }, args: [tab.url],
        func: (expected: string) => {
          if (self !== top || location.href !== expected || document.readyState !== 'complete') throw new Error('Source changed during the open action. Try again.');
          return { url: location.href, navigation: performance.timeOrigin };
        }
      });
      const result: unknown = results[0]?.result;
      const documentId = results[0]?.documentId;
      if (invalidated) throw new Error('Source changed during the open action. Try again.');
      if (!isRecord(result) || result.url !== tab.url || typeof result.navigation !== 'number' || typeof documentId !== 'string') throw new Error('Browser did not provide a source document identity');
      return { tabId: tab.id, documentId, url: tab.url, navigation: result.navigation };
    }
  } finally { chrome.tabs.onUpdated.removeListener(changed); chrome.tabs.onRemoved.removeListener(removed); }
}
type Identity = NonNullable<Awaited<ReturnType<typeof identify>>>;
async function openReader(tab: chrome.tabs.Tab, useRules = false): Promise<void> {
  const url = new URL(chrome.runtime.getURL('reader.html'));
  try {
    const id = await identify(tab);
    if (id) {
      if (useRules && /^https?:/.test(id.url)) {
        const rule = await matchingRule(id.url);
        if (rule) { await previewDocument(id, rule).catch(() => { /* Restricted or replaced tab: keep raw. */ }); return; }
      }
      if (!useRules) await clearOffer(id.tabId);
      url.href = readerURL(id);
    }
  } catch (error) { url.searchParams.set('error', `Cannot open source. Check browser site or local-file access, then use the action again. ${String(error).slice(0, 512)}`); }
  await chrome.tabs.create({ url: url.href });
}
chrome.runtime.onInstalled.addListener(() => { void chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') }); });
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-reader' && tab) void openReader(tab);
  if (command === 'preview-once' && tab?.url && /^https?:/.test(tab.url)) void identify(tab).then(id => id && previewDocument(id, null)).catch(() => { /* Restricted or replaced tab: leave native. */ });
});
async function previewDocument(id: Identity, rule: string | null): Promise<void> {
  const target = { tabId:id.tabId, documentIds:[id.documentId] };
  await clearOffer(id.tabId);
  // Both injections run in the extension's isolated world of this exact document.
  await chrome.scripting.executeScript({target, files:['file-tab.js']});
  const ticket = crypto.randomUUID();
  const [result] = await chrome.scripting.executeScript({target, args:[id.url, id.navigation, rule, ticket], func:async (url: string, navigation: number, rule: string | null, ticket: string) => {
    if (self !== top || location.href !== url || performance.timeOrigin !== navigation || !window.markkindPreview) return false;
    delete window.markkindFallback;
    const failed = await new Promise<boolean>(resolve => window.markkindPreview?.(rule, resolve));
    if (!failed || location.href !== url || !window.markkindPreview) return false;
    window.markkindFallback = {url, rule, ticket}; return true;
  }});
  if (result?.result !== true) return;
  await toolbarChange(id.tabId, async () => {
    if (rule !== null && await matchingRule(id.url) !== rule) return;
    const [current] = await chrome.scripting.executeScript({target, args:[ticket], func:ticket => window.markkindFallback?.ticket === ticket && window.markkindFallback.url === location.href});
    if (current?.result === true) await setOffer(id.tabId, offerURL(id.documentId, ticket));
  });
}
