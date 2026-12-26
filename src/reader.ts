// The trusted reader exclusively owns source identity, grants and cancellation.
import { MAX_BYTES, FINISH_AFTER_MS, RENDER_LIMIT_MS, boundedBytes, hostPattern, isProfile, isRecord, isStamp, pngData, navigationURL, resourceURL, sameStamp, sameSnapshot, type Profile, type Source, type Stamp } from './policy';
import { localBytes } from './local-reader';
import { classify, displayedText, RAW_TYPES } from './recognition';
import { themeEditor } from './theme-editor';
import { previewSettings } from './preview-settings';
previewSettings();
function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing ${id}`);
  return node;
}
const frame = element('renderer');
const input = element('source');
if (!(frame instanceof HTMLIFrameElement) || !(input instanceof HTMLInputElement)) throw new Error('Invalid reader UI');
const renderer = frame;
const sourceInput = input;
const status = element('status');
const diagnostics = element('diagnostics');
const resourceUI = element('resources');
let stamp: Stamp = { session: crypto.randomUUID(), revision: 0, generation: 0, job: 0 };
let source: Source | undefined;
let text = '';
let profile: Profile = 'github';
let refs: string[] = [];
let port: MessagePort | undefined;
const appearance = themeEditor(element('theme-editor'), document.documentElement, theme => port?.postMessage({ kind: 'presentation', ...theme }));
let acquisition = 0;
let pendingTab: { attempt: number; tabId: number } | undefined;
let controls = 0;
let renderTimer: ReturnType<typeof setTimeout> | undefined;
let finishTimer: ReturnType<typeof setTimeout> | undefined;
let localTimer: ReturnType<typeof setTimeout> | undefined;
let sourceRead: AbortController | undefined;
let livePaused = false;
let failures = 0;
let renderNeeded = true;
let rawPending = false;
let rawSession = stamp.session;
let rendererPending = false;
type Launch = { tabId: number; url: string; navigation: number; documentId: string };
let opening: Launch | undefined;
const parameters = new URL(location.href).searchParams;
let startupError = parameters.get('error')?.slice(0, 1024);
const initialTab = parameters.get('tab');
const initialSource = parameters.get('source');
const initialNavigation = parameters.get('navigation');
const initialDocument = parameters.get('document');
if (initialTab && /^\d+$/.test(initialTab) && Number.isSafeInteger(Number(initialTab)) && initialSource && initialSource.length <= 4096 && initialNavigation && Number.isFinite(Number(initialNavigation)) && initialDocument && initialDocument.length <= 128) {
  try { if (navigationURL(initialSource, initialSource) === initialSource) opening = { tabId: Number(initialTab), url: initialSource, navigation: Number(initialNavigation), documentId: initialDocument }; }
  catch { startupError = 'Invalid source launch identity. Use the extension action again.'; }
}
// The launch URL is transient transport, not a second document identity in history.
history.replaceState(null, '', location.pathname);
const grants = new Set<string>();
// A choice is not a grant. A later refusal invalidates only this URL's pending approval.
const resourceChoices = new Map<string, symbol | 'blocked'>();
const images = new Map<string, string>();
const reads = new Set<AbortController>();
const facts: Record<string, unknown> = {};
function show(message: string): void {
  status.textContent = message;
  element('document-name').textContent = source ? (source.kind === 'selected' ? source.file.name : source.url) : 'Open a Markdown source tab with the extension action, or choose a file.';
  element('pause').hidden = source?.kind !== 'file';
  element('pause').textContent = livePaused ? 'Resume live reload' : 'Pause live reload';
  element('reload-status').textContent = source?.kind === 'file' ? (livePaused ? 'Live reload paused.' : 'Local live reload while visible. One check per second after each read.') : source?.kind === 'selected' ? 'Selected snapshot. Reselect the file to refresh.' : source ? 'Manual source-tab refresh. No background authenticated polling.' : '';
  diagnostics.textContent = JSON.stringify({ ...facts, stamp, grants: [...grants], controls }, null, 2);
}
function interrupt(clear = true): void {
  stopRender(clear);
  for (const read of reads) read.abort();
  reads.clear();
  sourceRead = undefined;
  for (const url of grants) if (!images.has(url)) grants.delete(url);
}
function stopRender(clear = false): void {
  clearTimeout(renderTimer); renderTimer = undefined; clearTimeout(finishTimer);
  if (clear) { renderNeeded = true; rawPending = false; rendererPending = false; element('apply-update').hidden = true; }
  port?.postMessage({ kind: 'stop', stamp, clear });
}
function failRender(message: string): void {
  livePaused = true; clearTimeout(localTimer);
  stamp = { ...stamp, revision: stamp.revision + 1 };
  interrupt(); show(message);
}
function revoke(message: string): void {
  acquisition++; pendingTab = undefined; opening = undefined;
  element('navigation').hidden = true;
  element('confirm-link').removeAttribute('href');
  livePaused = true; clearTimeout(localTimer);
  stamp = { ...stamp, generation: stamp.generation + 1 };
  grants.clear(); images.clear(); resourceChoices.clear(); interrupt();
  show(message);
  listResources();
}
function loseSource(reason: string): void {
  acquisition++;
  clearTimeout(localTimer);
  element('navigation').hidden = true;
  source = undefined;
  resetProfile();
  delete facts.source;
  refs = []; text = '';
  element('raw').textContent = '';
  revoke(reason);
}
function render(stall = false): void {
  if (!source || !port) throw new Error('Open a source after the sandbox is ready');
  stopRender();
  stamp = { ...stamp, job: stamp.job + 1 };
  renderNeeded = false;
  const sameDocument = rawSession === stamp.session; rawSession = stamp.session;
  if (sameDocument && getSelection()?.toString() && element('raw').contains(getSelection()?.anchorNode ?? null)) {
    rawPending = true; element('apply-update').hidden = false;
  } else {
    const rawPanel = element('raw-panel'); const offset = rawPanel.scrollTop;
    element('raw').textContent = text; rawPanel.scrollTop = offset;
  }
  const snapshot = { ...stamp };
  const supplied = [...images].filter(([url]) => grants.has(url)).map(([url, data]) => ({ url, data }));
  port.postMessage({ kind: 'render', stamp: snapshot, text, profile, base: source.url, images: supplied, stall });
  show(stall ? 'Pathological worker starting' : 'Rendering');
  finishTimer = setTimeout(() => port?.postMessage({ kind: 'finish', stamp: snapshot }), FINISH_AFTER_MS);
  renderTimer = setTimeout(() => {
    if (!sameStamp(stamp, snapshot)) return;
    failRender('Render deadline exceeded; worker terminated');
  }, RENDER_LIMIT_MS);
}
function beginResourceChoice(url: string): () => boolean {
  const choice = Symbol(); resourceChoices.set(url, choice);
  return () => resourceChoices.get(url) === choice;
}
function listResources(): void {
  resourceUI.replaceChildren();
  element('resource-count').textContent = refs.length ? `(${new Set(refs).size} referenced; ${images.size} loaded)` : '(none)';
  if (!source) return;
  const listed = new Set<string>();
  for (const ref of new Set(refs)) {
    const row = document.createElement('p');
    try {
      const url = resourceURL(ref, source.url);
      listed.add(url);
      row.textContent = url.startsWith('file:')
        ? `Local PNG only: ${url} `
        : `The server sees your network address and this exact PNG URL, including query parameters. No cookies or referrer: ${url} `;
      const button = document.createElement('button');
      button.textContent = images.has(url) ? 'Loaded' : 'Approve exact resource';
      button.dataset.url = url;
      button.disabled = grants.has(url);
      button.onclick = () => { void approve(url).catch(error => show(String(error))); };
      if (source.kind === 'selected' && url.startsWith('file:')) {
        const picker = document.createElement('input'); picker.type = 'file'; picker.accept = 'image/png'; picker.dataset.url = url;
        picker.setAttribute('aria-label', `Select exactly this PNG resource: ${url}`);
        picker.onchange = () => {
          const file = picker.files?.[0]; const bound = source; const snapshot = { ...stamp };
          if (!file || !bound || bound.kind !== 'selected') return;
          const current = beginResourceChoice(url);
          void (async () => {
            if (file.size > MAX_BYTES || file.name !== decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '')) throw new Error('Select the displayed resource filename, at most 1 MiB');
            const data = pngData(new Uint8Array(await file.arrayBuffer()));
            if (source !== bound || !sameSnapshot(snapshot, stamp) || !current()) return;
            grants.add(url); images.set(url, data); render();
          })().catch(error => { if (current() && sameSnapshot(snapshot, stamp)) show(String(error)); });
        };
        row.append(picker);
      } else row.append(button);
      if (!grants.has(url)) {
        const deny = document.createElement('button'); deny.dataset.denyUrl = url;
        deny.disabled = resourceChoices.get(url) === 'blocked';
        deny.textContent = deny.disabled ? 'Kept blocked' : 'Keep blocked';
        deny.onclick = () => {
          if (!row.isConnected || grants.has(url)) return;
          resourceChoices.set(url, 'blocked'); listResources(); show('Resource kept blocked.');
        };
        row.append(deny);
      }
    } catch (error) { row.textContent = `Blocked ${ref}: ${String(error)}`; }
    resourceUI.append(row);
  }
  for (const url of resourceChoices.keys()) if (!listed.has(url)) resourceChoices.delete(url);
}
async function approve(url: string): Promise<void> {
  const bound = source;
  if (!bound || !refs.some(ref => { try { return resourceURL(ref, bound.url) === url; } catch { return false; } })) throw new Error('Not a current resource');
  if (grants.has(url)) return;
  const snapshot = { ...stamp };
  const current = beginResourceChoice(url);
  if (url.startsWith('https:')) {
    const allowed = await chrome.permissions.request({ origins: [hostPattern(url)] });
    if (!sameSnapshot(snapshot, stamp) || source !== bound || !current()) return;
    if (!allowed) throw new Error('Browser site permission denied. Resource remains blocked.');
  }
  grants.add(url); listResources();
  show('Fetching exact resource');
  const abort = new AbortController(); reads.add(abort);
  const deadline = setTimeout(() => abort.abort(), 3000);
  try {
    let bytes: Uint8Array<ArrayBuffer>;
    if (url.startsWith('file:') && bound.kind === 'file') bytes = await localBytes(bound, url, abort.signal);
    else {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal: abort.signal });
      if (!response.ok) throw new Error(`Anonymous request failed (HTTP ${response.status}). Resource remains blocked.`);
      if (response.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error('Unexpected resource type');
      bytes = await boundedBytes(response, abort.signal);
    }
    const data = pngData(bytes);
    const allowed = bound.kind !== 'file' || await chrome.extension.isAllowedFileSchemeAccess();
    if (!sameSnapshot(snapshot, stamp) || source !== bound || !grants.has(url)) return;
    if (!allowed) { loseSource('Browser file permission removed'); return; }
    images.set(url, data);
    render();
  } catch (error) {
    if (!sameSnapshot(snapshot, stamp)) return;
    grants.delete(url); images.delete(url); listResources();
    throw error;
  } finally { clearTimeout(deadline); abort.abort(); reads.delete(abort); }
}
async function capture(repeat: boolean): Promise<void> {
  const attempt = ++acquisition;
  const launch = !repeat ? opening : undefined;
  const requested = navigationURL(sourceInput.value, sourceInput.value);
  if (requested.startsWith('file:')) {
    const allowed = await chrome.extension.isAllowedFileSchemeAccess();
    if (attempt !== acquisition) return;
    if (!allowed) throw new Error('Local file permission is off. Enable file access in the browser extension settings, or select a single file.');
  }
  const previous = source;
  if (repeat && (!previous || previous.kind === 'selected' || previous.url !== requested)) throw new Error('Source identity changed; open explicitly');
  show('Capturing source');
  const deadline = setTimeout(() => { if (attempt === acquisition) loseSource('Source capture deadline exceeded'); }, 3000);
  try {
  const tabs = await chrome.tabs.query({});
  if (attempt !== acquisition) return;
  const boundTab = repeat && previous && previous.kind !== 'selected' ? previous.tabId : launch?.tabId;
  const tab = tabs.find(candidate => candidate.url === requested && candidate.id !== undefined && (boundTab === undefined || candidate.id === boundTab));
  if (!tab?.id) throw new Error('Open that exact raw URL in another tab; browser host/file permission is required');
  pendingTab = { attempt, tabId: tab.id };
  opening = undefined;
  const results = await chrome.scripting.executeScript({
    target: launch ? { tabId: tab.id, documentIds: [launch.documentId] } : { tabId: tab.id, frameIds: [0] },
    args: [requested, RAW_TYPES, MAX_BYTES, true], func: displayedText
  });
  const result: unknown = results[0]?.result;
  const actualTab = await chrome.tabs.get(tab.id);
  if (attempt !== acquisition) return;
  if (actualTab.url === requested && results[0]?.frameId === 0 && isRecord(result) && result.url === requested && typeof result.error === 'string') throw new Error(result.error.slice(0, 512));
  if (actualTab.url !== requested || actualTab.status !== 'complete' || results[0]?.frameId !== 0 || !isRecord(result) || result.url !== requested || typeof result.text !== 'string' || typeof result.navigation !== 'number' || result.text.length > MAX_BYTES) throw new Error('Source changed or invalid source response');
  if (launch && (launch.url !== requested || launch.navigation !== result.navigation || launch.documentId !== results[0]?.documentId)) throw new Error('Action source identity changed. Use the extension action again.');
  if (repeat && previous && previous.kind !== 'selected' && (previous.tabId !== tab.id || previous.navigation !== result.navigation)) { loseSource('Source navigation identity changed'); throw new Error('Reopen this source explicitly'); }
  const recognition = typeof result.type === 'string' ? classify({ source: requested.startsWith('file:') ? 'file' : 'response', mime: result.type, name: new URL(requested).pathname.split('/').at(-1) ?? '', text: result.text }) : 'blocked';
  if (recognition === 'blocked') throw new Error('Unsupported source: not a bounded raw text document.');
  if (!repeat) {
    revoke('Opening source');
    resetProfile();
    livePaused = false; failures = 0; clearTimeout(localTimer);
    stamp = { session: crypto.randomUUID(), revision: 0, generation: 0, job: 0 };
    source = { kind: requested.startsWith('file:') ? 'file' : 'web', url: requested, tabId: tab.id, navigation: result.navigation };
    refs = [];
  }
  interrupt(!repeat); text = result.text;
  stamp = { ...stamp, revision: stamp.revision + 1 };
  facts.source = { url: requested, contentType: result.type, recognition, encoding: result.encoding, tabId: tab.id, navigation: result.navigation };
  if (source?.kind === 'file') await localRead().catch(error => show(String(error)));
  else render();
  } catch (error) { if (attempt === acquisition) throw error; }
  finally { clearTimeout(deadline); if (pendingTab?.attempt === attempt) pendingTab = undefined; }
}
function scheduleLocal(): void {
  clearTimeout(localTimer);
  if (source?.kind === 'file' && !livePaused && !document.hidden) localTimer = setTimeout(() => { void localRead(true); }, 1000);
}
async function localRead(automatic = false): Promise<void> {
  const bound = source;
  if (bound?.kind === 'selected') {
    throw new Error('Selected files are snapshots, not live file handles. Reselect the file to refresh.');
  }
  if (!bound || bound.kind !== 'file') throw new Error('Direct local reads require an explicitly opened local source');
  if (sourceRead) return;
  clearTimeout(localTimer);
  if (!automatic) { failures = 0; livePaused = false; show('Reading local source'); }
  facts.sourceReadCount = Number(facts.sourceReadCount ?? 0) + 1;
  const snapshot = { ...stamp };
  const abort = new AbortController(); reads.add(abort); sourceRead = abort;
  const deadline = setTimeout(() => abort.abort(), 10000);
  try {
    const bytes = await localBytes(bound, bound.url, abort.signal);
    const allowed = await chrome.extension.isAllowedFileSchemeAccess();
    abort.signal.throwIfAborted();
    if (!sameSnapshot(snapshot, stamp) || source !== bound) return;
    if (!allowed) { loseSource('Browser file permission removed'); return; }
    let decoded: string;
    try { decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { livePaused = true; show('Local file is no longer UTF-8 text. Live reload paused.'); return; }
    if (classify({ source: 'file', mime: 'text/plain', name: new URL(bound.url).pathname.split('/').at(-1) ?? '', text: decoded }) === 'blocked') {
      livePaused = true; show('Unsupported local file contents. Live reload paused.'); return;
    }
    failures = 0;
    if (decoded === text) { if (renderNeeded) render(); else if (renderTimer === undefined) show('Rendered'); return; }
    interrupt(false);
    text = decoded;
    stamp = { ...stamp, revision: stamp.revision + 1 };
    facts.directLocalRead = 'UTF-8 read succeeded'; render();
  } catch (error) {
    if (source === bound && sameSnapshot(snapshot, stamp) && !livePaused && !document.hidden) {
      failures++;
      if (failures >= 3) livePaused = true;
      show(`Stale. Last successful document retained. ${String(error)}${livePaused ? ' Live reload paused after three failures.' : ''}`);
    }
  } finally {
    clearTimeout(deadline); reads.delete(abort);
    if (sourceRead === abort) sourceRead = undefined;
    if (source === bound) scheduleLocal();
  }
}
renderer.addEventListener('load', () => {
  port?.close();
  const channel = new MessageChannel(); port = channel.port1;
  port.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (!isRecord(data)) return;
    if (data.kind === 'ready' && typeof data.parentDOM === 'boolean' && typeof data.extensionAPI === 'boolean') {
      appearance.send();
      facts.isolation = data; show(startupError ?? 'Sandbox ready');
      if (opening) {
        sourceInput.value = opening.url;
        void capture(false).catch(error => show(String(error)));
      }
      return;
    }
    if (!isStamp(data.stamp) || !sameStamp(data.stamp, stamp)) { facts.rejectedStale = Number(facts.rejectedStale ?? 0) + 1; return; }
    if (data.kind === 'updateAvailable' && typeof data.available === 'boolean') {
      rendererPending = data.available; element('apply-update').hidden = !rawPending && !rendererPending; return;
    }
    if (data.kind === 'navigate' && source && typeof data.reference === 'string' && data.reference.length <= 4096) {
      try {
        const resolved = new URL(data.reference, source.url);
        navigationURL(resolved.href, source.url);
        if (!['https:', 'http:'].includes(resolved.protocol)) throw new Error('Local document links are not opened automatically. Open the file with the browser or file picker.');
        const link = element('confirm-link');
        if (link instanceof HTMLAnchorElement) link.href = resolved.href;
        element('link-target').textContent = `Document requested this destination. Open only if you trust it: ${resolved.href}`;
        element('navigation').hidden = false;
      } catch (error) { show(String(error)); }
      return;
    }
    if (data.kind === 'started') { facts.workerExtensionAPI = data.extensionAPI; show('Worker started'); return; }
    if (data.kind === 'stopped') { facts.workerStopped = true; return; }
    if (data.kind === 'rendered' && Array.isArray(data.refs) && data.refs.length <= 128 && data.refs.every((ref: unknown) => typeof ref === 'string' && ref.length <= 4096)) {
      clearTimeout(renderTimer); renderTimer = undefined; clearTimeout(finishTimer); refs = data.refs; listResources(); show('Rendered');
    }
    if (data.kind === 'error') failRender('Renderer worker failed');
  };
  renderer.contentWindow?.postMessage({ kind: 'connect' }, '*', [channel.port2]);
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (opening?.tabId === tabId && (change.status === 'loading' || change.url)) { startupError = 'Action source invalidated by navigation. Use the extension action again.'; loseSource(startupError); return; }
  if (pendingTab?.tabId === tabId && (change.status === 'loading' || change.url)) { loseSource('Pending source capture invalidated by navigation'); return; }
  if (source && source.kind !== 'selected' && source.tabId === tabId && (change.status === 'loading' || (change.url && change.url !== source.url))) loseSource('Source authorization invalidated by navigation');
});
chrome.tabs.onRemoved.addListener(tabId => { if (opening?.tabId === tabId || pendingTab?.tabId === tabId || (source && source.kind !== 'selected' && source.tabId === tabId)) loseSource('Source tab closed'); });
chrome.permissions.onRemoved.addListener(() => loseSource('Browser permission removed'));
// Firefox's internal file toggle does not emit permissions.onRemoved.
const permissionWatch = setInterval(() => {
  const bound = source;
  if (bound?.kind === 'file') void chrome.extension.isAllowedFileSchemeAccess().then(allowed => {
    if (!allowed && source === bound) loseSource('Browser file permission removed');
  });
}, 500);
document.addEventListener('visibilitychange', () => {
  clearTimeout(localTimer);
  if (document.hidden) sourceRead?.abort(); else if (!livePaused && source?.kind === 'file') void localRead(true);
});
window.addEventListener('pagehide', () => { clearInterval(permissionWatch); clearTimeout(localTimer); interrupt(); port?.close(); });
function action(id: string, fn: () => void | Promise<void>): void {
  element(id).onclick = () => { try { void Promise.resolve(fn()).catch(error => show(String(error))); } catch (error) { show(String(error)); } };
}
action('open', () => {
  const entered = sourceInput.value;
  const requested = navigationURL(entered, entered);
  if (requested.startsWith('file:')) return capture(false);
  const attempt = ++acquisition;
  return chrome.permissions.request({ origins: [hostPattern(requested)] }).then(allowed => {
    if (attempt !== acquisition || sourceInput.value !== entered) return;
    if (!allowed) throw new Error('Browser site permission denied. No source acquired.');
    sourceInput.value = requested;
    return capture(false);
  });
});
action('refresh', () => source?.kind === 'file' ? localRead() : source?.kind === 'selected' ? show('Selected files are snapshots. Use Open file to reselect and refresh.') : capture(true));
action('local', () => localRead());
action('revoke', () => revoke('Resources revoked. Previously saved copies cannot be recalled.'));
action('cancel', () => { acquisition++; opening = undefined; pendingTab = undefined; livePaused = true; clearTimeout(localTimer); stamp = { ...stamp, revision: stamp.revision + 1 }; interrupt(); listResources(); show('Rendering cancelled'); });
action('close', () => loseSource('Document closed. Session grants cleared.'));
action('pause', () => { livePaused = !livePaused; clearTimeout(localTimer); if (livePaused) sourceRead?.abort(); else scheduleLocal(); show(livePaused ? 'Live reload paused' : 'Live reload resumed'); });
action('raw-toggle', () => {
  const raw = element('raw-panel'); raw.hidden = !raw.hidden; renderer.hidden = !raw.hidden;
  element('raw-toggle').setAttribute('aria-pressed', String(!raw.hidden));
});
action('apply-update', () => {
  getSelection()?.removeAllRanges();
  const rawPanel = element('raw-panel'); const offset = rawPanel.scrollTop;
  element('raw').textContent = text; rawPanel.scrollTop = offset; rawPending = false;
  port?.postMessage({ kind: 'apply', stamp });
  element('apply-update').hidden = !rendererPending;
});
action('dismiss-link', () => { element('navigation').hidden = true; });

function resetProfile(): void {
  profile = 'github';
  const select = element('profile');
  if (select instanceof HTMLSelectElement) select.value = profile;
}
element('profile').onchange = event => {
  if (!(event.target instanceof HTMLSelectElement) || !isProfile(event.target.value)) return;
  profile = event.target.value;
  if (source) render();
};
action('stall', () => render(true));
action('ping', () => { controls++; show('Trusted controls responsive'); });
element('file').onchange = event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const file = input.files?.[0]; input.value = '';
  if (!file) return;
  const attempt = ++acquisition;
  void (async () => {
    if (file.size > MAX_BYTES) throw new Error('Selected file exceeds 1 MiB');
    const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    if (attempt !== acquisition) return;
    // File.type is guessed from the name. For a selected snapshot inspect the decoded bytes instead.
    const recognition = classify({ source: 'file', mime: 'text/plain', name: file.name, text: decoded });
    if (recognition === 'blocked') throw new Error('Unsupported selected file. Choose a UTF-8 text snapshot, not HTML or binary data.');
    revoke('Opening selected file');
    resetProfile();
    livePaused = true; clearTimeout(localTimer); failures = 0;
    stamp = { session: crypto.randomUUID(), revision: 1, generation: 0, job: 0 };
    source = { kind: 'selected', url: `file:///selected/${encodeURIComponent(file.name)}`, file };
    text = decoded; refs = [];
    facts.source = { kind: 'selected', name: file.name, recognition, repeatReads: 'Explicit reselect only; no filesystem path or directory authority' };
    render();
  })().catch(error => show(String(error)));
};
