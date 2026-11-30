// Recognition only decides presentation. It never grants access or initiates a read.
import { MAX_BYTES } from './policy';
const markdownTypes = ['text/markdown', 'text/x-markdown'];
const explicitOnly = ['text/x-log', 'text/x-python']; // Displayed as raw text in both installed browsers.
export const PREVIEW_TYPES = ['text/plain', ...markdownTypes];
export const RAW_TYPES = [...PREVIEW_TYPES, ...explicitOnly];
export type Recognition = 'markdown' | 'ambiguous' | 'blocked';
export function classify({ mime, name, text, source }: { mime: string; name: string; text: string; source: 'file' | 'response' }): Recognition {
  if (!RAW_TYPES.includes(mime) || text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) return 'blocked';
  text = text.replace(/^\uFEFF/, ''); // Ignore the encoding marker, not bytes in the acquired source.
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ufffd]/u.test(text) || /^(?:%PDF-|GIF8[79]a|Rar!|!<arch>)/.test(text)) return 'blocked';
  // Reject document markup even when served as plain text. A comment can precede the root.
  let start = text.trimStart();
  while (start.startsWith('<!--')) {
    const end = start.indexOf('-->', 4);
    if (end < 0) return 'blocked';
    start = start.slice(end + 3).trimStart();
  }
  const leadingMarkup = /^<(?:!doctype\b|\?xml\b|\/?[a-z][\w:-]*(?:\s|\/?>))/i.test(start);
  if (leadingMarkup) {
    // Inspect the markup preamble, not HTML examples later in a Markdown guide.
    const firstBlock = start.search(/^ {0,3}(?:#{1,6}[ \t]|`{3,}|~{3,})/m);
    const preamble = firstBlock < 0 ? start : start.slice(0, firstBlock);
    if (/<(?:!doctype\b|\?xml\b|(?:html|head|body|form|input|script|iframe|svg)(?:\s|\/?>))/i.test(preamble)) return 'blocked';
  }
  const sample = text.slice(0, 16 * 1024);
  const cues = [
    /^ {0,3}#{1,6}[ \t]+\S/m,
    /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+\S/m,
    /^ {0,3}(?:`{3,}|~{3,})[^\n]*$/m,
    /^ {0,3}>[ \t]+\S/m,
    /\[[^\]\n]{1,160}\]\([^()\s]{1,512}\)/,
    /^\|?[ \t]*:?-{3,}:?[ \t]*\|[ \t]*:?-{3,}/m,
  ].filter(cue => cue.test(sample)).length;
  if (leadingMarkup && !cues) return 'blocked';
  if (explicitOnly.includes(mime)) return 'ambiguous';
  // Local MIME may be inferred from the suffix. Only a web declaration is independent evidence.
  if (source === 'response' && markdownTypes.includes(mime)) return 'markdown';
  const hint = /^(?:readme|.+\.(?:md|markdown))$/i.test(name);
  return cues >= 2 || (hint && cues >= 1) ? 'markdown' : 'ambiguous';
}

// Also serialized by scripting.executeScript. Keep this function closure-free.
export function displayedText(expectedURL: string, types: string[], limit: number, requireComplete: boolean) {
  const url = location.href, type = document.contentType;
  if (requireComplete && document.readyState !== 'complete') return { url, error: 'Source changed before capture' };
  if (self !== top || url !== expectedURL || document.documentURI !== url || !types.includes(type) || !document.body) {
    return { url, error: `Unsupported source content type or document: ${type}. Open a displayed raw text file.` };
  }
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let length = 0;
  while (nodes.nextNode()) {
    if (nodes.currentNode instanceof Text) length += nodes.currentNode.length;
    if (length > limit) return { url, error: 'Source exceeds 1 MiB' };
  }
  return { url, type, text: document.body.textContent, encoding: document.characterSet, navigation: performance.timeOrigin };
}
