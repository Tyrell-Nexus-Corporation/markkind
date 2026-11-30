// R4 negative feasibility regression. A painted diagnostic is evidence of failure, not a chart.
import { readFile, writeFile } from 'node:fs/promises';
import { preparePermission } from './native-permissions.mjs';

const source = await readFile(new URL('./fixtures/mermaid-r4-xy.mmd',import.meta.url),'utf8');
export async function stableXYVisual({name,s,f,report}, {capture,check,text,click,key}) {
  const page=s.page, doc='# Harvest report\n\n```mermaid\n'+source+'```\n';
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sandbox ready');
  const frame=await page.renderer();
  // Selecting the file sets up the same snapshot in both profiles. Real keys on the profile
  // control below start the measured chart job; no evaluator calls Mermaid or draws the result.
  await writeFile(f.file,doc); await page.selectFile('#file',f.file);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
  if (name==='chrome') await page.bringToFront(); else await page.focus();
  await preparePermission(s,name);
  const box = sel => page.evaluate(sel=>{
    const r=document.querySelector(sel).getBoundingClientRect();
    const left=window.mozInnerScreenX??screenX, top=window.mozInnerScreenY??screenY+outerHeight-innerHeight;
    return {x:Math.floor(r.x+left),y:Math.floor(r.y+top),w:Math.floor(r.width),h:Math.floor(Math.min(r.height,innerHeight-r.y))};
  },sel);
  const profile = async value => {
    const b=await box('#profile'); click(b.x+b.w/2,b.y+b.h/2); key('Home');
    if(value==='commonmark') key('Down'); key('Return');
    await page.waitForFunction(v=>document.querySelector('#profile').value===v,{},value);
  };
  await profile('commonmark');
  await frame.waitForFunction(src=>!document.querySelector('#document figure') && document.querySelector('#document pre code')?.textContent===src,{},source);
  const {x,y,w,h}=await box('#renderer'), paper=`${w}x${h}+${x}+${y}`;
  const before=await capture('commonmark-source'); text(before,/Orchard harvest/i,paper,6);
  await frame.evaluate(()=>{
    const Original=Worker;
    window.Worker=class extends Original {
      constructor(...args) { super(...args); window.Worker=Original;
        this.addEventListener('message', e=>{if(e.data.kind==='r4-xy-observation') window.xyObservation=e.data;}); }
    };
  });
  await profile('github');
  await frame.waitForFunction(()=>!!window.xyObservation && !!document.querySelector('#document figure'));
  const shot=await capture('stable-xy-result');
  const observed=await frame.evaluate(()=>({engine:window.xyObservation,
    caption:document.querySelector('#document figcaption')?.textContent,source:document.querySelector('figure pre code')?.textContent,
    svgImages:document.querySelectorAll('figure img').length,inlineSVG:document.querySelectorAll('#document svg').length}));
  report.observed=observed;
  const e=observed.engine;
  check('official stable XY detector and numeric parser ran in the dedicated worker',e.detected==='xychart' && e.numericControl==='xychart' && e.worker && e.document==='undefined' && e.window==='undefined' && !e.extensionAPI);
  check('labelled parse reached the strict sanitizer',e.parseError?.name==='TypeError' && /addHook/.test(e.parseError.message),e.parseError);
  check('public render failed on the missing DOM, before any SVG',e.renderError?.name==='ReferenceError' && /document is not defined/i.test(e.renderError.message),e.renderError);
  check('reader retained the exact labelled fence with no inline SVG or image',observed.source===source && observed.svgImages===0 && observed.inlineSVG===0 && observed.caption.includes(e.renderError.message));
  text(shot,/document is not defined/i,paper,6); text(shot,/Source retained/i,paper,6); text(shot,/Orchard harvest/i,paper,6);
  check('no HTTP(S) worker resource timings or requests at the fixture server',e.httpResources.length===0 && f.requests.length===0,{worker:e.httpResources,server:f.requests});
  await profile('commonmark');
  await frame.waitForFunction(src=>!document.querySelector('#document figure') && document.querySelector('#document pre code')?.textContent===src,{},source);
  check('a fresh CommonMark job recovered the same snapshot',await page.evaluate(()=>document.querySelector('#raw').textContent)===doc);
  report.blockerReproduced=true; report.chartGate='blocked';
}
