// Pure authorization rules, independent of browser automation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resourceURL, hostPattern, sameStamp, sameSnapshot, isStamp, boundedBytes, MAX_BYTES, pngData } from '../src/policy.ts';
test('browser host permission excludes ports without weakening exact resource identity', () => {
  assert.equal(hostPattern('https://example.org:8443/a.md'), 'https://example.org/*');
  assert.equal(hostPattern('http://[::1]:8080/a.md'), 'http://[::1]/*');
  assert.notEqual(resourceURL('https://example.org:8443/x.png','https://example.org/a.md'),resourceURL('https://example.org/x.png','https://example.org/a.md'));
  for(const url of ['file:///a.md','https://user:password@example.org/a.md','javascript:alert(1)']) assert.throws(()=>hostPattern(url));
});
test('URL identity keeps queries, normalizes paths and drops fragments', () => {
  assert.equal(resourceURL('../image.png?a=1#x', 'https://example.org/docs/a.md'), 'https://example.org/image.png?a=1');
  assert.notEqual(resourceURL('x.png?a=1', 'https://example.org/a.md'), resourceURL('x.png?a=2', 'https://example.org/a.md'));
  assert.equal(resourceURL('%69mage.png', 'https://example.org/a.md'), 'https://example.org/%69mage.png');
});
test('unsupported schemes, credentials, web-to-local and downgrade fail closed', () => {
  for (const url of ['file:///secret', 'javascript:alert(1)', 'data:image/png;base64,aaa', 'blob:https://example.org/a', 'chrome-extension://id/a', 'https://user:password@example.org/a', 'http://example.org/a']) {
    assert.throws(() => resourceURL(url, 'https://example.org/a.md'));
  }
  assert.throws(() => resourceURL('file://remote/share/image.png', 'file:///home/a.md'));
});
test('every identity component is required for accepting a result', () => {
  const a = { session: 'one', revision: 2, generation: 3, job: 4 };
  assert.ok(sameStamp(a, {...a}));
  for (const b of [{...a,session:'two'}, {...a,revision:1}, {...a,generation:2}, {...a,job:3}]) assert.equal(sameStamp(a,b),false);
  assert.equal(sameSnapshot(a, {...a,job:5}), true);
  for (const b of [null, {}, {...a,revision:-1}, {...a,generation:NaN}, {...a,revision:1.5}]) assert.equal(isStamp(b),false);
});
test('byte limit and abort are enforced while streaming', async () => {
  const abort = new AbortController();
  assert.deepEqual(await boundedBytes(new Response(new Uint8Array([1,2])), abort.signal), new Uint8Array([1,2]));
  await assert.rejects(boundedBytes(new Response(new Uint8Array(MAX_BYTES+1)), abort.signal), /exceeds/);
  abort.abort(); await assert.rejects(boundedBytes(new Response('abc'), abort.signal));
  assert.throws(() => pngData(new Uint8Array([1,2,3])), /PNG/);
});
