import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { firstReading, ocr, ocrScales } from './ocr.mjs';

test('a match stops at the first size that reads it and reports every reading', () => {
  const seen = { 200: 'Along note', 300: 'A long note', 250: 'unused' };
  const r = firstReading(scale => seen[scale], s => /A long note/.test(s));
  assert.deepEqual(r, { pass: true, scale: 300, seen: 'A long note', readings: [{ scale: 200, seen: 'Along note' }, { scale: 300, seen: 'A long note' }] });
});

test('a label no size can read fails with all readings', () => {
  const r = firstReading(() => 'Along note', s => /A long note/.test(s));
  assert.equal(r.pass, false); assert.deepEqual(r.readings.map(x => x.scale), ocrScales);
});

test('trying more sizes does not accept a painted label that is really wrong', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'markkind-ocr-')), path = join(dir, 'label.png');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage(); await page.setViewport({ width: 500, height: 40 });
  const read = async label => {
    await page.setContent('<body style="margin:0;background:#fcfbf8;color:#222;font:16px sans-serif"><span style="position:absolute;left:10px;top:10px;white-space:pre"></span>');
    await page.evaluate(label => { document.querySelector('span').textContent = label; }, label);
    await page.screenshot({ path });
    return scale => ocr(path, '500x40+0+0', { psm: 7, scale }).replace(/\s+/g, ' ').trim();
  };
  for (const [right, wrong] of [['A long explanatory note', 'Along explanatory note'], ['erDiagram', 'exrDiagram'], ['Markkind', 'Markind']]) {
    const accept = seen => seen.includes(right);
    assert.equal(firstReading(await read(right), accept).pass, true, right);
    assert.equal(firstReading(await read(wrong), accept).pass, false, wrong);
  }
});
