// The popup has no source. Only its trusted button may consume this document's offer.
import { readerURL, setOffer, toolbarChange } from './fallback-action';
import { matchingRule } from './preview-rules';
const button = document.querySelector('#separate'), status = document.querySelector('#status');
if (button instanceof HTMLButtonElement && status) button.onclick = async event => {
  if (!event.isTrusted || self !== top || button.disabled) return;
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    const [documentId, ticket] = location.hash.slice(1).split('/');
    if (tab?.id === undefined || !tab.url || !documentId || !ticket) throw new Error();
    const tabId = tab.id;
    const target = await toolbarChange(tabId, async () => {
      if (await chrome.action.getPopup({tabId}) !== location.href) throw new Error();
      try {
        const [r] = await chrome.scripting.executeScript({target:{tabId, documentIds:[documentId]}, args:[ticket], func:ticket => {
          const offer = window.markkindFallback;
          if (self !== top || !offer || offer.ticket !== ticket || offer.url !== location.href || document.documentURI !== location.href) return null;
          delete window.markkindFallback;
          return {url:location.href, navigation:performance.timeOrigin, rule:offer.rule};
        }});
        const id = r?.result;
        if (!id || r.frameId !== 0 || r.documentId !== documentId || id.url !== tab.url || (id.rule !== null && await matchingRule(id.url) !== id.rule)) throw new Error();
        return readerURL({...id,tabId,documentId});
      } finally { await setOffer(tabId, ''); }
    });
    await chrome.tabs.create({url:target});
    window.close();
  } catch { status.textContent = 'This offer has expired. Return to the source tab and click Markkind again.'; }
};
