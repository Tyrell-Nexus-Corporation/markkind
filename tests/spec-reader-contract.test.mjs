// Check that the corpus comparison sees reader regressions, not just spelling changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedReader, observedReader } from './spec-reader-contract.mjs';

const expected = html => expectedReader({ markdown: '', html }, 'commonmark', html).output;
const actual = (html, refs = []) => observedReader({ html, refs, math: [], mermaid: [] });

test('reader comparison ignores HTML spelling, not text, emphasis or preformatted spaces', () => {
  const reference = expected('<p><strong>trail &amp; map</strong></p>\n<pre><code>a  b\n</code></pre>');
  const html = '<p><strong>trail &#38; map</strong></p><pre><code>a  b\n</code></pre>';
  assert.deepEqual(actual(html), reference);
  for (const wrong of [html.replace('trail', 'road'), html.replaceAll('strong', 'em'), html.replace('a  b', 'a b')])
    assert.notDeepEqual(actual(wrong), reference);
});

test('reader comparison requires inert links with the specified destination and fragment behavior', () => {
  const reference = expected('<p><a href="foo%5Cbar">path</a> <a href="#top">up</a></p>');
  const html = '<p><a data-link="foo%5Cbar">path</a> <a data-link="#top">up</a></p>';
  assert.deepEqual(actual(html), reference);
  for (const wrong of [html.replace('%5C', '/'), html.replace('data-link', 'href'), html.replace('"#top"', '" #top"')])
    assert.notDeepEqual(actual(wrong), reference);
});

test('reader comparison checks the image slot, its exact reference and its blocked state', () => {
  const reference = expected('<p><img src="map.png" alt="Field map"></p>');
  const html = '<p><span class="blocked-image"><img data-resource="0" alt="Field map"><span class="resource-note">Image blocked: Field map. Review its exact URL in Resources.</span></span></p>';
  assert.deepEqual(actual(html, ['map.png']), reference);
  assert.notDeepEqual(actual(html, ['other.png']), reference);
  assert.notDeepEqual(actual(html.replace('data-resource="0"', 'data-resource="1"'), ['map.png']), reference);
  assert.notDeepEqual(actual(html.replace('<img ', '<img src="map.png" '), ['map.png']), reference);
});
