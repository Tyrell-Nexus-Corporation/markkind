// The reference holds GitHub's rendered permalinks, not output from our slugger.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { headingIds } from '../src/headings.ts';

const source = await readFile(new URL('./fixtures/r5b-heading-anchors.md',import.meta.url),'utf8');
const reference = await readFile(new URL('./fixtures/upstream/r5b-github-heading-anchors.json',import.meta.url));
const headings = JSON.parse(reference).headings;

test('the synthetic heading sequence uses the pinned GitHub permalink destinations', () => {
  assert.equal(createHash('sha256').update(reference).digest('hex'),'adff45676915c3162a6cc667b21788950e7eaa97bb6e85ddbaa6ccaa1cbeb6f5');
  assert.deepEqual([...source.matchAll(/^(#{1,6}) (.+)$/gm)].map(m => [m[1].length,m[2]]),headings.map(h => [h.level,h.text]));
  for (const profile of ['github','technical']) {
    const id = headingIds(profile);
    assert.deepEqual(headings.map(h => '#'+id(h.text)),headings.map(h => h.href));
  }
});

test('CommonMark keeps compact reader IDs on the same heading text', () => {
  assert.deepEqual(headings.map(h => h.text).map(headingIds('commonmark')),
    ['a-heading-with-spaces','dès-la-matinée-ça-gït','this-is-a-duplicate','this-is-a-duplicate-1','this-is-a-duplicate-2']);
});

test('each presentation numbers collisions in order, even across explicit suffixes', () => {
  for (const profile of ['github','technical','commonmark']) {
    const id = headingIds(profile);
    assert.deepEqual(['Dock-1','Dock','Dock','Dock-2','Dock','Dock-1'].map(id),
      ['dock-1','dock','dock-2','dock-2-1','dock-3','dock-1-1']);
    assert.equal(headingIds(profile)('Dock'),'dock');
    assert.equal(id('fn:1'),'fn1'); // Heading text cannot generate a footnote destination.
  }
});

test('GitHub-style keeps combining marks, counts spaces around punctuation, and drops symbols', () => {
  const id = headingIds('github');
  assert.deepEqual(['Cafe\u0301','Café','Header & noise','MikroTik hAP ac²','😄 Wave','Урок 8.','CJK。'].map(id),
    ['cafe\u0301','café','header--noise','mikrotik-hap-ac','-wave','урок-8','cjk']);
});
