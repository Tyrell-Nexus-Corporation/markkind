// Exercise the same local guide in the installed preview and toolbar reader.
import assert from 'node:assert/strict';
import { Key } from 'selenium-webdriver';
import { contrast, defaults } from '../src/theme.ts';

export async function setMode(page, mode) {
  await page.evaluate(mode => { const el=document.querySelector('#theme'); el.value=mode; el.dispatchEvent(new Event('change')); },mode);
}
export async function swatch(page, field, color, event='change') {
  await page.evaluate((field,color,event) => { const el=document.querySelector(`#theme-${field}`); el.value=color; el.dispatchEvent(new Event(event)); },field,color,event);
}
export async function compareModes({page,evaluate,wait,name,view,report}) {
  assert.deepEqual(await page.evaluate(() => Array.from(document.querySelector('#theme').options,o=>o.value)), ['light','dark']);
  for (const mode of ['light','dark']) {
    await setMode(page,mode);
    await wait(mode==='light' ? () => document.querySelector('.mermaid-image')?.dataset.mermaidTheme==='light' && document.querySelector('.mermaid-image').naturalWidth>0 : () => document.querySelector('.mermaid-image')?.dataset.mermaidTheme==='dark' && document.querySelector('.mermaid-image').naturalWidth>0);
    const sample = await evaluate(() => {
      const css = s=>getComputedStyle(document.querySelector(s));
      return { paper:css('body').backgroundColor, ink:css('p').color, accent:css('a').color, code:css('pre').backgroundColor, codeInk:css('code').color, table:css('th').backgroundColor, edge:css('td').borderColor, math:css('math').color, formulaWidth:document.querySelector('math').getBoundingClientRect().width, diagramWidth:document.querySelector('.mermaid-image').naturalWidth };
    });
    const hex = rgb => { const channels=rgb.match(/^rgb\((\d+), (\d+), (\d+)\)$/); assert.ok(channels,rgb); return '#'+channels.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''); };
    const ratio = (a,b)=>Number(contrast(hex(a),hex(b)).toFixed(2));
    assert.equal(hex(sample.paper),defaults[mode].paper); assert.equal(hex(sample.ink),defaults[mode].ink); assert.equal(hex(sample.accent),defaults[mode].accent);
    assert.notEqual(sample.code,sample.paper); assert.equal(sample.code,sample.table); assert.notEqual(sample.edge,sample.table); assert.equal(sample.math,sample.ink); assert.ok(sample.formulaWidth>0);
    if (name==='chrome') await page.bringToFront(); else await page.focus();
    await page.evaluate(()=>document.querySelector('#theme').focus());
    if (name==='chrome') await page.keyboard.press('Tab'); else await page.driver.actions().sendKeys(Key.TAB).perform();
    const focus=await page.evaluate(()=>{ const node=document.activeElement, css=getComputedStyle(node); return {label:node.textContent,outline:css.outlineColor,width:css.outlineWidth, visible:node.matches(':focus-visible'),ground:css.backgroundColor}; });
    assert.equal(focus.label,'Colors'); assert.ok(focus.visible); assert.equal(focus.width,'3px'); assert.equal(focus.outline,sample.accent);
    const ratios={text:ratio(sample.ink,sample.paper),link:ratio(sample.accent,sample.paper),code:ratio(sample.codeInk,sample.code),focus:ratio(focus.outline,focus.ground)};
    for (const value of Object.values(ratios)) assert.ok(value>=4.5);
    const path=`test-results/${name}-r1-${view}-${mode}.png`; await page.screenshot({path});
    (report.comparisons??=[]).push({view,mode,ratios,path,sample});
  }
}
