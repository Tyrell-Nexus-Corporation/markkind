// A per-tab toolbar offer is UI, not source authority. Its URL has only opaque IDs.
export type SourceIdentity = { tabId: number; documentId: string; url: string; navigation: number };
export function readerURL(id: SourceIdentity): string {
  const url = new URL(chrome.runtime.getURL('reader.html'));
  url.search = new URLSearchParams({tab:String(id.tabId), document:id.documentId, source:id.url, navigation:String(id.navigation)}).toString();
  return url.href;
}
const base = chrome.runtime.getURL('fallback.html');
export function offerURL(documentId: string, ticket: string): string { return `${base}#${documentId}/${ticket}`; }
export async function setOffer(tabId: number, popup: string): Promise<void> {
  await Promise.all([
    chrome.action.setPopup({tabId, popup}),
    chrome.action.setBadgeText({tabId, text:popup ? '!' : ''}),
    chrome.action.setTitle({tabId, title:popup ? 'Markkind: in-tab preview unavailable. Open reader options.' : 'View as Markdown'})
  ]);
}
// Serialize publish, navigation cleanup and consumption across the popup and background.
export function toolbarChange<T>(tabId: number, work: () => Promise<T>): Promise<T> {
  return navigator.locks.request(`markkind-toolbar-${tabId}`, work);
}
export async function clearOffer(tabId: number): Promise<void> {
  await toolbarChange(tabId, async () => {
    const popup = await chrome.action.getPopup({tabId});
    if (popup.startsWith(base + '#')) await setOffer(tabId, '');
  });
}
