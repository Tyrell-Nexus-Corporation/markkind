// Pinned upstream inputs shared by the offline comparison and installed-reader checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const dir = fileURLToPath(new URL('./upstream/', import.meta.url));
export const cmSHA = 'd431b29d97b6f73e69d547109cf5081578fac931e72afe95639ebe766c1b2a20';
export const gfmSHA = '7d8e5814befec287ac116786d81ff14e0adc9b13295b4494649e995408fd871c';
export const normSHA = '6fb1dac11284c1ec9e527aaa9a03b02e53d6f64be0034315f2e6a32de7f3a034';
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function pinned(name, hash) {
  const bytes = await readFile(dir + name);
  assert.equal(sha(bytes), hash, `Wrong upstream bytes: ${name}`);
  return bytes.toString('utf8');
}
function gfmExamples(spec) {
  const rows = [], fence = '`'.repeat(32);
  let row, section = '', field = 'markdown';
  for (const line of spec.match(/[^\n]*\n|[^\n]+$/g)) {
    const marker = line.trim();
    if (marker.startsWith(fence + ' example')) {
      assert.ok(!row, 'Nested example fence');
      const extensions = marker.slice(fence.length + ' example'.length).trim().split(/\s+/).filter(Boolean);
      row = { example: rows.length + 1, section, extensions, markdown: '', html: '' }; field = 'markdown';
    } else if (row && marker === '.') { assert.equal(field, 'markdown'); field = 'html'; }
    else if (row && marker === fence) { assert.equal(field, 'html'); rows.push(row); row = undefined; }
    else if (row) row[field] += line.replaceAll('→', '\t');
    else if (/^#+ /.test(line)) section = line.replace(/^#+ /, '').trim();
  }
  assert.ok(!row, 'Unclosed example fence');
  return rows;
}
export const cm = JSON.parse(await pinned('commonmark-0.31.2.json', cmSHA));
export const gfm = gfmExamples(await pinned('cmark-gfm-0.29.0.gfm.13.txt', gfmSHA));
assert.equal(cm.length, 652); assert.equal(gfm.length, 672);
assert.deepEqual(gfm.filter(row => row.extensions.includes('disabled')).map(row => row.example), [279, 280]);
