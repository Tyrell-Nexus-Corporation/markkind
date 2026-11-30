// Independent expectations for the worker's inert HTML and its out-of-band resource list.
// parse5 builds an HTML5 tree in Node. It cannot run scripts or load the corpus URLs.
import assert from 'node:assert/strict';
import { parseFragment } from 'parse5';

// These published examples run with the autolink extension off. The installed GitHub-style
// profile enables it. Supply the expected links, not an exemption from comparison.
const profileAutolinks = new Map([
  ['<http://foo.bar/baz bim>\n', '<p>&lt;<a href="http://foo.bar/baz">http://foo.bar/baz</a> bim&gt;</p>'],
  ['< http://foo.bar >\n', '<p>&lt; <a href="http://foo.bar">http://foo.bar</a> &gt;</p>'],
  ['http://example.com\n', '<p><a href="http://example.com">http://example.com</a></p>'],
  ['foo@bar.example.com\n', '<p><a href="mailto:foo@bar.example.com">foo@bar.example.com</a></p>'],
]);

// Compare the URL a reader would actually resolve, not a lossy URL decode. A second
// document base distinguishes an accidentally absolute destination from a relative one.
function destinations(value) {
  return ['https://first.invalid/notes/doc.md', 'https://second.invalid/a/b/readme'].map(base => {
    try { return new URL(value, base).href; } catch { return { invalid: value }; }
  });
}

const blocks = new Set('p h1 h2 h3 h4 h5 h6 pre blockquote ul ol li hr br table thead tbody tr th td div'.split(' '));
const block = child => Array.isArray(child) && blocks.has(child[0]);
function dom(html, projection) {
  function tree(node, preserve = false) {
    if (node.nodeName === '#text') return node.value;
    if (node.nodeName === '#comment') return ['#comment', {}, node.data];
    const tag = node.tagName ?? node.nodeName;
    const attrs = Object.fromEntries((node.attrs ?? []).map(a => [a.name, a.value]));
    preserve ||= tag === 'pre' || tag === 'code';
    const children = (node.childNodes ?? []).map(n => tree(n, preserve));
    if (!preserve) {
      for (const [i, value] of children.entries()) {
        if (typeof value !== 'string') continue;
        let text = value.replace(/[\t\n\f\r ]+/g, ' ');
        if (block(children[i-1]) || (i === 0 && (blocks.has(tag) || tag === '#document-fragment'))) text = text.replace(/^ /, '');
        if (block(children[i+1]) || (i === children.length-1 && (blocks.has(tag) || tag === '#document-fragment'))) text = text.replace(/ $/, '');
        children[i] = text;
      }
    }
    if (projection && tag === 'a') {
      assert.ok(Object.hasOwn(attrs, 'href'));
      projection.policies.add('linkIntent');
      attrs['data-link'] = attrs.href;
      delete attrs.href; delete attrs.title; // the trusted prompt offers a URL, not the author's title
    } else if (projection && tag === 'img') {
      assert.ok(Object.hasOwn(attrs, 'src') && Object.hasOwn(attrs, 'alt'));
      projection.policies.add('blockedImage');
      const slot = projection.refs.push(attrs.src) - 1;
      return ['span', {class:'blocked-image'}, ['img', {alt:attrs.alt, 'data-resource':String(slot)}],
        ['span', {class:'resource-note'}, `Image blocked: ${attrs.alt || attrs.src}. Review its exact URL in Resources.`]];
    } else if (projection && tag === 'input') {
      assert.ok(attrs.type === 'checkbox' && Object.hasOwn(attrs, 'disabled'));
      projection.policies.add('inertCheckbox');
      const checked = Object.hasOwn(attrs, 'checked');
      return ['span', {role:'checkbox','aria-checked':String(checked),'aria-disabled':'true'}, checked ? '☑' : '☐'];
    } else if (projection && (tag === 'th' || tag === 'td') && attrs.align) {
      assert.ok(['left','center','right'].includes(attrs.align));
      projection.policies.add('tableAlignment');
      attrs.class = 'table-' + attrs.align; delete attrs.align;
    }
    if (Object.hasOwn(attrs, 'data-link')) {
      const ref = attrs['data-link'];
      attrs['data-link'] = { fragmentOnly: ref.startsWith('#'), destinations: destinations(ref) };
    }
    return [tag, attrs, ...children.filter(c => c !== '')];
  }
  return tree(parseFragment(html));
}

export function expectedReader(row, profile, literalHTML) {
  const refs = [], policies = new Set();
  const autolink = profile === 'github' && !row.extensions?.length ? profileAutolinks.get(row.markdown) : undefined;
  if (autolink) policies.add('profileAutolink');
  if (literalHTML !== row.html) policies.add('literalHTML');
  const document = dom(autolink ?? literalHTML, { refs, policies });
  return { output: { document, refs: refs.map(destinations), math: [], mermaid: [] }, policies };
}

export function observedReader(parsed) {
  return { document: dom(parsed.html), refs: parsed.refs.map(destinations), math: parsed.math, mermaid: parsed.mermaid };
}
