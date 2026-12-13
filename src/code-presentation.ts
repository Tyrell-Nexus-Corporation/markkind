// Detached code presentation. Only exact source text and passive, fixed-color spans survive.
import DOMPurify from 'dompurify';
import { highlightLanguage, isHighlightResults, MAX_HIGHLIGHTS, MAX_HIGHLIGHT_SOURCE, MAX_HIGHLIGHT_TOTAL, type HighlightSource } from './highlight-policy';
type CodeSlot = { node: Element; source: HighlightSource };
export function codeSlots(fragment: DocumentFragment): CodeSlot[] {
  const slots: CodeSlot[] = [];
  let remaining = MAX_HIGHLIGHT_TOTAL;
  for (const node of fragment.querySelectorAll('pre > code')) {
    const label = /^language-([a-zA-Z0-9_+-]{1,32})$/.exec(node.className)?.[1];
    const language = label ? highlightLanguage(label) : undefined;
    const text = node.textContent ?? '';
    if (!language || !text || text.length > MAX_HIGHLIGHT_SOURCE || text.length > remaining) continue;
    slots.push({ node, source: { text, language } }); remaining -= text.length;
    if (slots.length === MAX_HIGHLIGHTS) break;
  }
  return slots;
}
const scopes = new Map([
  ['keyword','keyword'], ['literal','keyword'], ['built_in','keyword'], ['type','keyword'],
  ['string','string'], ['regexp','string'], ['addition','string'],
  ['number','number'], ['symbol','number'], ['bullet','number'],
  ['comment','comment'], ['quote','comment'],
  ['title','name'], ['attr','name'], ['attribute','name'], ['selector-tag','name'], ['selector-class','name'], ['name','name'],
  ['meta','meta'], ['deletion','meta'], ['section','meta']
]);
export function applyHighlights(slots: CodeSlot[], value: unknown): void {
  if (!isHighlightResults(value, slots.length)) return;
  for (const [index, slot] of slots.entries()) {
    const html = value[index];
    if (typeof html !== 'string') continue;
    const fragment = DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true
    });
    // A null fragment means the sanitizer could not parse the input; the code stays plain text.
    if (!fragment || fragment.textContent !== slot.source.text || fragment.querySelectorAll('*').length > 4096) continue;
    for (const span of fragment.querySelectorAll('span')) {
      const color = [...span.classList].map(name => scopes.get(name.replace(/^hljs-/, ''))).find(Boolean);
      if (color) span.className = 'syntax-' + color;
      else span.removeAttribute('class');
    }
    slot.node.replaceChildren(fragment);
  }
}
