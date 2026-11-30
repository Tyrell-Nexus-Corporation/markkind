// File transport only. The controller supplies an already-authorized exact URL.
import { boundedBytes, isRecord, MAX_BYTES, type Source } from './policy';
import { RAW_TYPES } from './recognition';
type FileSource = Extract<Source, { kind: 'file' | 'web' }>;
export async function localBytes(source: FileSource, url: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  signal.throwIfAborted();
  if (source.kind !== 'file' || new URL(url).protocol !== 'file:') throw new Error('Local transport requires a local source');
  if (!await chrome.extension.isAllowedFileSchemeAccess()) throw new Error('Local file permission is off. Enable file access in the browser extension settings.');
  signal.throwIfAborted();
  if (!chrome.runtime.getURL('').startsWith('moz-extension:')) {
    return boundedBytes(await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal }), signal);
  }
  // Firefox permits file reads from the authorized file tab, not the reader page.
  // A private runtime port gates the start and disconnect actively aborts the read.
  return new Promise((resolve, reject) => {
    const token = `markkind-file-${crypto.randomUUID()}`;
    let connection: chrome.runtime.Port | undefined;
    let settled = false;
    const finish = (error?: Error, bytes?: Uint8Array<ArrayBuffer>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      signal.removeEventListener('abort', cancel);
      chrome.runtime.onConnect.removeListener(connect);
      connection?.disconnect();
      if (error) reject(error);
      else if (bytes) resolve(bytes);
    };
    const cancel = (): void => finish(new Error('Local read cancelled'));
    const connect = (port: chrome.runtime.Port): void => {
      if (port.name !== token) return;
      if (connection || signal.aborted || port.sender?.id !== chrome.runtime.id || port.sender.tab?.id !== source.tabId || port.sender.frameId !== 0 || port.sender.url !== source.url) { port.disconnect(); return; }
      connection = port;
      port.onDisconnect.addListener(() => finish(new Error('Local source connection closed')));
      port.onMessage.addListener((value: unknown) => {
        if (isRecord(value) && Array.isArray(value.bytes) && value.bytes.length <= MAX_BYTES && value.bytes.every((byte: unknown) => Number.isInteger(byte) && Number(byte) >= 0 && Number(byte) <= 255)) {
          finish(undefined, new Uint8Array(value.bytes));
        } else finish(new Error(isRecord(value) && typeof value.error === 'string' ? value.error.slice(0, 512) : 'Invalid local source response'));
      });
      port.postMessage({ kind: 'start' });
    };
    const deadline = setTimeout(() => finish(new Error('Local read deadline exceeded')), 10000);
    chrome.runtime.onConnect.addListener(connect);
    signal.addEventListener('abort', cancel, { once: true });
    void chrome.scripting.executeScript({
      target: { tabId: source.tabId, frameIds: [0] },
      args: [source.url, source.navigation, url, token, RAW_TYPES],
      func: (expectedURL: string, navigation: number, targetURL: string, token: string, types: string[]) => {
        if (location.href !== expectedURL || performance.timeOrigin !== navigation || !types.includes(document.contentType)) throw new Error('Local source identity changed');
        const port = chrome.runtime.connect({ name: token });
        const abort = new AbortController();
        const timer = setTimeout(() => { abort.abort(); port.disconnect(); }, 10000);
        port.onDisconnect.addListener(() => { clearTimeout(timer); abort.abort(); });
        let started = false;
        port.onMessage.addListener((message: unknown) => {
          if (started || typeof message !== 'object' || message === null || !('kind' in message) || message.kind !== 'start') return;
          started = true;
          void (async () => {
            if (location.href !== expectedURL || performance.timeOrigin !== navigation) throw new Error('Local source identity changed');
            const response = await fetch(targetURL, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal: abort.signal });
            if (!response.ok || !response.body) throw new Error('Local file unavailable');
            const reader = response.body.getReader();
            const parts: Uint8Array[] = []; let size = 0;
            try {
              while (true) {
                abort.signal.throwIfAborted();
                const { value, done } = await reader.read();
                if (done) break;
                size += value.length;
                if (size > 1024 * 1024) throw new Error('Local file exceeds 1 MiB');
                parts.push(value);
              }
            } finally { await reader.cancel(); reader.releaseLock(); }
            abort.signal.throwIfAborted();
            const bytes = new Uint8Array(size); let offset = 0;
            for (const part of parts) { bytes.set(part, offset); offset += part.length; }
            port.postMessage({ bytes: Array.from(bytes) });
          })().catch(error => { if (!abort.signal.aborted) port.postMessage({ error: String(error) }); }).finally(() => { clearTimeout(timer); });
        });
      }
    }).catch(error => finish(new Error(String(error))));
  });
}
