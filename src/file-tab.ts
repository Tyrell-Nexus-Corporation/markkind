// Read-only preview of the text already displayed in this tab. No file or asset fetches.
import { isLocalFileTab } from './file-url';
import { classify, displayedText, PREVIEW_TYPES } from './recognition';
import { themeEditor } from './theme-editor';
import controlsStyle from './theme-controls.css';
import rendererHTML from './renderer.html';
import { FINISH_AFTER_MS, isProfile, isRecord, isStamp, MAX_BYTES, RENDER_LIMIT_MS, sameStamp, type Stamp } from './policy';
async function allowed(): Promise<boolean> {
  try { return await chrome.runtime.sendMessage('file-preview-allowed') === true; } catch { return false; }
}
function preview(rule?: string | null, finished?: (unavailable: boolean) => void): void {
  const url = location.href;
  const web = /^https?:/.test(url);
  if ((web ? rule === undefined || new URL(url).username || new URL(url).password : !isLocalFileTab(url)) ||
      self !== top || document.documentURI !== url || !PREVIEW_TYPES.includes(document.contentType) || !document.body || document.querySelector('#markkind-preview')) { finished?.(false); return; }
  document.getElementById('markkind-fallback-hint')?.remove();
  const failed = (): void => {
    if (web) {
      // Outside the raw body: a separate reader must capture only the original response.
      const notice = document.createElement('aside');
      notice.id = 'markkind-fallback-hint'; notice.setAttribute('role','status');
      notice.textContent = 'Markkind could not preview this tab. Press Alt+Shift+K for the separate reader, or choose Markkind in Extensions.';
      notice.style.cssText = 'padding:.75em 1em;background:#f5f5fa;color:#202124;font:16px system-ui';
      document.documentElement.insertBefore(notice,document.body);
      addEventListener('pagehide', () => notice.remove(), {once:true});
    }
    finished?.(true);
  };
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,'0')).join('');
  const stamp: Stamp = { session: nonce, revision: 1, generation: 0, job: 1 };
  const permitted = async () => {
    if (!web) return allowed();
    try { return await chrome.runtime.sendMessage({kind:'web-preview-check', navigation:performance.timeOrigin, rule}) === true; } catch { return false; }
  };
  const panel = document.createElement('section');
  panel.id = 'markkind-preview';
  const style = document.createElement('style'); style.textContent = controlsStyle;
  const bar = document.createElement('header');
  const brand = document.createElement('strong'); brand.textContent = 'Markkind';
  const editor = document.createElement('div');
  const profileLabel = document.createElement('label'); profileLabel.textContent = 'Profile ';
  const profile = document.createElement('select'); profile.id = 'profile'; profile.disabled = true;
  for (const { value, text } of [{value:'github',text:'GitHub-style'},{value:'commonmark',text:'CommonMark'},{value:'technical',text:'Technical'}]) {
    const option = document.createElement('option'); option.value = value; option.textContent = text; profile.append(option);
  }
  profileLabel.append(profile);
  const raw = document.createElement('button'); raw.textContent = 'Show raw file';
  const hint = document.createElement('span'); hint.setAttribute('role', 'status');
  hint.textContent = web ? 'Web snapshot · Alt+Shift+K opens the separate reader for links and images.' : 'Local preview · Reload after edits. Use the toolbar reader for images and live reload.';
  const frame = document.createElement('iframe');
  frame.title = 'Markdown document'; frame.sandbox.add('allow-scripts'); frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = 'flex:1;min-height:0;width:100%;border:0';
  // Navigating straight to an extension URL can be exempt from the site's frame-src.
  // A data document also has to pass the site's frame-src (unlike srcdoc).
  const script = chrome.runtime.getURL('renderer.js');
  const hello = nonce.slice(0,24), proof = nonce.slice(24);
  const container = web ? 'data:text/html;charset=utf-8,' + encodeURIComponent(rendererHTML.replace("script-src 'self' blob:", `script-src ${script}`).replace('src="renderer.js"', `src="${script}"`)) : chrome.runtime.getURL('renderer.html');
  const endpointURL = `${container}#${hello}.${proof}`;
  // The web document's parser, not an extension principal, initiates the navigation.
  // The outer frame is opaque and contains only this fixed child (no source or scripts).
  if (web) {
    try { frame.srcdoc = `<!doctype html><html style="height:100%"><body style="margin:0;height:100%"><iframe title="Markdown document" sandbox="allow-scripts" referrerpolicy="no-referrer" style="display:block;border:0;width:100%;height:100%" src="${endpointURL}"></iframe></body></html>`; }
    catch { failed(); return; }
  } else frame.src = endpointURL;
  const channel = new MessageChannel();
  let appearance: ReturnType<typeof themeEditor> | undefined;
  let active = true, sent = false;
  const stop = (unavailable = false): void => {
    if (!active) return;
    active = false; clearTimeout(deadline); clearTimeout(finishTimer); clearInterval(watch);

    channel.port1.postMessage({ kind: 'stop', stamp }); channel.port1.close();
    panel.remove(); document.body.hidden = false;
    if (unavailable) failed(); else finished?.(false);
    window.removeEventListener('pagehide', dismiss);
    // Revoking file access in Chrome can invalidate this content script's extension APIs.
    if (chrome.runtime.id) appearance?.dispose();
  };
  const dismiss = (): void => stop();
  const unavailable = (): void => stop(true);
  let deadline = setTimeout(unavailable, 5000);
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  // Start both limits before any permission check, which spends the same time.
  const limitRender = (job: Stamp): void => {
    clearTimeout(deadline); clearTimeout(finishTimer);
    deadline = setTimeout(unavailable, RENDER_LIMIT_MS);
    finishTimer = setTimeout(() => channel.port1.postMessage({ kind: 'finish', stamp: job }), FINISH_AFTER_MS);
  };
  const watch = setInterval(async () => { if (location.href !== url || !await permitted()) stop(); }, 1000);
  channel.port1.onmessage = async ({ data }: MessageEvent<unknown>) => {
    if (!active || !isRecord(data)) return;
    if (data.kind === 'ready' && !sent) {
      if (data.preview !== proof || data.opaque !== true || data.parentDOM !== false || data.extensionAPI !== false) { unavailable(); return; }
      sent = true;
      if (!await permitted() || location.href !== url || !active) { stop(); return; }
      const snapshot = displayedText(url, PREVIEW_TYPES, MAX_BYTES, false);
      if (snapshot.text === undefined || classify({ source: web ? 'response' : 'file', mime: snapshot.type, name: location.pathname.split('/').at(-1) ?? '', text: snapshot.text }) !== 'markdown') { stop(); return; }
      limitRender({ ...stamp });
      appearance = themeEditor(editor, panel, theme => channel.port1.postMessage({ kind: 'presentation', ...theme }));
      editor.append(profileLabel);
      // Reuse the acquired snapshot. A profile change grants nothing and never rereads the tab.
      profile.onchange = async () => {
        const selected = profile.value;
        if (!active || !isProfile(selected)) return;
        stamp.generation++; stamp.job++;
        const current = { ...stamp };
        profile.setAttribute('aria-busy', 'true'); limitRender(current);
        const permittedNow = await permitted();
        if (!active || !sameStamp(stamp, current)) return;
        if (!permittedNow || location.href !== url) { stop(); return; }
        channel.port1.postMessage({ kind: 'render', stamp: current, text: snapshot.text, base: url, profile: selected, images: [] });
      };
      channel.port1.postMessage({ kind: 'render', stamp, text: snapshot.text, base: url, profile: 'github', images: [] });
    } else if (sent && isStamp(data.stamp) && sameStamp(stamp, data.stamp)) {
      if (data.kind === 'updateAvailable' && data.available === true) channel.port1.postMessage({ kind: 'apply', stamp });
      if (data.kind === 'rendered') { clearTimeout(deadline); clearTimeout(finishTimer); profile.disabled = false; profile.removeAttribute('aria-busy'); panel.style.display = 'flex'; document.body.hidden = true; finished?.(false); }
      if (data.kind === 'error') unavailable();
      if (data.kind === 'navigate') hint.textContent = 'Use the Markkind toolbar reader to review and open external links.';
    }
  };
  frame.addEventListener('load', () => {
    const endpoint = web ? frame.contentWindow?.frames[0] : frame.contentWindow;
    endpoint?.postMessage({ kind: 'connect', hello }, '*', [channel.port2]);
  }, { once: true });
  raw.onclick = dismiss;
  window.addEventListener('pagehide', dismiss, { once: true });
  const editorHost = document.createElement('span');
  if (web) {
    const shadow = editorHost.attachShadow({mode:'closed'});
    shadow.append(style.cloneNode(true), editor);
  }
  bar.append(brand, raw, web ? editorHost : editor, hint); panel.append(style, bar);
  if (web) {
    // Keep the capability-bearing frame URL out of the host page's DOM.
    const host = document.createElement('div'); host.style.cssText = 'display:flex;flex:1;min-height:0';
    host.attachShadow({mode:'closed'}).append(frame); panel.append(host);
  } else panel.append(frame);
  // Mount the hidden frame at document_end. A later frame load races Chrome toolbar capture.
  // Keep it outside the native body; send no text until consent, isolation and recognition pass.
  document.documentElement.append(panel);
}
if (isLocalFileTab(location.href)) {
  preview(); window.addEventListener('pageshow', event => { if (event.persisted) preview(); });
} else {
  window.markkindPreview = preview;
  addEventListener('pagehide', () => { delete window.markkindPreview; delete window.markkindFallback; }, {once:true});
}
