// Locate content on the isolated display; only real input activates a control.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

export const screenBox = (page, selector) => page.evaluate(sel => {
  const el=document.querySelector(sel), r=el.getBoundingClientRect();
  return {x:(window.mozInnerScreenX??screenX)+r.x,
    y:(window.mozInnerScreenY??screenY+outerHeight-innerHeight)+r.y,w:r.width,h:r.height};
},selector);
export const crop = b => `${Math.floor(b.w)}x${Math.floor(b.h)}+${Math.floor(b.x)}+${Math.floor(b.y)}`;
export const ink = (file,region) => execFileSync('magick',[file,'-crop',region,'+repage','-alpha','off','-depth','8','rgb:-'],{maxBuffer:12000000});
// Repainting the same glyph can round an 8-bit color channel one level differently.
// Compare every pixel at the same position. No missing glyph or shifted ink is ignored.
export function maxChannelDelta(a,b) {
  assert.equal(a.length,b.length); let delta=0;
  for(let i=0;i<a.length;i++) delta=Math.max(delta,Math.abs(a[i]-b[i]));
  return delta;
}
export async function chooseProfile(page, value, {click,key}) {
  if (await page.evaluate(()=>document.querySelector('#profile').value) === value) return;
  const before = await page.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job);
  const b=await screenBox(page,'#profile'); click(b.x+b.w/2,b.y+b.h/2); key('Home');
  if(value==='commonmark') key('Down'); key('Return');
  await page.waitForFunction((v,job)=>document.querySelector('#profile').value===v && document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.job>job,{},value,before);
}
export function center(b,click) {
  assert.ok(b.w>0 && b.h>0 && b.y+b.h/2<1200 && b.x+b.w/2<1400 && b.y+b.h/2>=0 && b.x+b.w/2>=0,JSON.stringify(b));
  click(b.x+b.w/2,b.y+b.h/2);
}
