// Trusted reader controls. The native prompt is requested directly from the click.
import { allSites, changeRules, originsFor, prefix, siteOrigin } from './preview-rules';
export function previewSettings(): void {
  if (self !== top) return;
  const site = document.querySelector('#preview-site'), list = document.querySelector('#preview-sites');
  const status = document.querySelector('#preview-status'), add = document.querySelector('#preview-add');
  if (!(site instanceof HTMLInputElement) || !(list instanceof HTMLElement) || !status || !(add instanceof HTMLButtonElement)) return;
  async function enable(rule: string) {
    const origins = originsFor(rule);
    const decision = chrome.permissions.request({origins});
    return changeRules(async () => {
      if (!await decision || !await chrome.permissions.contains({origins})) return 'Browser access denied. Preview settings unchanged.';
      await chrome.storage.local.set({[prefix + rule]:true}); return 'Enabled. Click Markkind in the source tab to preview it.';
    });
  }
  add.onclick = async event => {
    if (!event.isTrusted) return;
    try {
      const origin = siteOrigin(site.value);
      if (site.value !== origin && site.value !== origin + '/') throw new Error('Enter the site origin only, without a document path, query or fragment.');
      status.textContent = await enable(origin);
    } catch (e) { status.textContent = String(e); }
  };
  const all = document.querySelector('#preview-all'), off = document.querySelector('#preview-all-off');
  if (!(all instanceof HTMLButtonElement) || !(off instanceof HTMLButtonElement)) return;
  all.onclick = async event => {
    if (event.isTrusted) try { status.textContent = await enable(allSites); } catch (e) { status.textContent = String(e); }
  };
  off.onclick = async event => {
    if (!event.isTrusted) return;
    try {
      await changeRules(async () => {
        await chrome.storage.local.remove(prefix + allSites);
        await chrome.permissions.remove({origins:originsFor(allSites)});
      });
      status.textContent = 'All-sites preview is off.';
    } catch { status.textContent = 'Preview is off. Check remaining access in browser extension settings.'; }
  };
  const update = async () => {
    const values = await chrome.storage.local.get(null);
    all.hidden = values[prefix + allSites] === true; off.hidden = !all.hidden;
    list.replaceChildren();
    for (const key of Object.keys(values).filter(k => k.startsWith(prefix) && k !== prefix + allSites && values[k] === true).sort()) {
      const rule = key.slice(prefix.length), row = document.createElement('li'), remove = document.createElement('button');
      row.append(rule + ' '); remove.textContent = 'Remove'; remove.onclick = async event => {
        if (event.isTrusted) { await changeRules(() => chrome.storage.local.remove(key)); status.textContent = 'Site rule removed.'; }
      }; row.append(remove); list.append(row);
    }
  };
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && Object.keys(changes).some(k => k.startsWith(prefix))) void update(); });
  void update();
}
