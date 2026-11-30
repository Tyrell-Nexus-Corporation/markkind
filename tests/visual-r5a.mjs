// Verify the same snapshot as literal CommonMark and as a painted GFM table.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { preparePermission } from './native-permissions.mjs';
import { chooseProfile, screenBox } from './r5a-display.mjs';

const doc = await readFile(new URL('./fixtures/r5a-profile.md',import.meta.url),'utf8');
export async function profileVisual({name,s,f,report}, {capture,check,text,wordBox,click,key}) {
  const page = s.page;
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sandbox ready');
  await writeFile(f.file,doc); await page.selectFile('#file',f.file);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
  const frame = await page.renderer();
  if(name==='chrome') await page.bringToFront(); else await page.focus();
  await preparePermission(s,name);
  const choose = value => chooseProfile(page,value,{click,key});
  await choose('commonmark');
  await frame.waitForFunction(()=>!document.querySelector('#document table') && document.querySelector('#document')?.textContent.includes('~~Retired~~'));
  const area=await screenBox(page,'#renderer'), paper=`${Math.floor(area.w)}x${Math.floor(area.h)}+${Math.floor(area.x)}+${Math.floor(area.y)}`;
  const literal=await capture('commonmark-literal'); text(literal,/Dispatch board/i,paper,6); text(literal,/Packed/i,paper,6);
  const plain=await frame.evaluate(()=>({text:document.querySelector('#document').textContent,
    marks:document.querySelectorAll('#document table,#document del,#document [role=checkbox],#document a').length,
    list:[...document.querySelectorAll('#document ol li')].map(n=>n.textContent),code:document.querySelector('#document pre code')?.textContent}));
  check('CommonMark keeps pipes, tildes, a task marker and the bare address literal',plain.marks===0 && ['| West | Center | East |','~~Retired~~','[x] Packed','www.example.org','*literal*'].every(t=>plain.text.includes(t)));
  assert.deepEqual(plain.list,['Inspect','Label']); assert.equal(plain.code,'~~still code~~\n');
  await choose('github');
  await frame.waitForFunction(()=>document.querySelector('#document tbody tr td')?.textContent==='Oak');
  const rich=await capture('github-table'); text(rich,/Dispatch board/i,paper,6);
  const state=await frame.evaluate(()=>{
    const q=s=>[...document.querySelectorAll('#document '+s)], box=n=>{const {x,y,width:w,height:h}=n.getBoundingClientRect();return {x,y,w,h};};
    const del=q('del')[0];
    return {cells:q('tr').slice(0,2).flatMap(r=>[...r.cells].map(n=>({word:n.textContent,...box(n)}))),
      strike:del && {text:del.textContent,...box(del)}, tasks:q('[role=checkbox]').map(n=>[n.getAttribute('aria-checked'),n.getAttribute('aria-disabled')]),
      inputs:q('input').length, links:q('a').map(n=>[n.textContent,n.getAttribute('data-link')]),
      list:q('ol li').map(n=>n.textContent),code:q('pre code')[0]?.textContent,plain:document.querySelector('#document').textContent};
  });
  assert.deepEqual(state.cells.map(c=>c.word),['West','Center','East','Oak','Elm','Ash']);
  assert.deepEqual(state.tasks,[['true','true'],['false','true']]);
  assert.deepEqual(state.links,[['www.example.org','http://www.example.org']]);
  check('GitHub-style presents task states without inputs, a link intent, and an unchanged list and fence',state.inputs===0 && state.code===plain.code && JSON.stringify(state.list)===JSON.stringify(plain.list) && state.plain.includes('*literal*'));
  assert.equal(state.strike?.text,'Retired');
  // A line through the word produces an ink row across the glyph gaps in its middle band.
  const d=state.strike, sw=Math.floor(d.w)-2, sh=Math.floor(d.h);
  const crop=`${sw}x${sh}+${Math.ceil(area.x+d.x)+1}+${Math.floor(area.y+d.y)}`;
  const pixels=execFileSync('magick',[rich,'-crop',crop,'+repage','-colorspace','gray','-depth','8','gray:-']);
  assert.equal(pixels.length,sw*sh);
  const paperGray=[...pixels].sort((a,b)=>a-b)[Math.floor(pixels.length/2)];
  let maxInk=0;
  for(let y=Math.floor(sh*.33);y<Math.ceil(sh*.70);y++) {
    const row=pixels.subarray(y*sw,(y+1)*sw); maxInk=Math.max(maxInk,row.filter(p=>Math.abs(p-paperGray)>45).length/sw);
  }
  check('the captured GitHub-style word has a painted strike through it',maxInk>.85,{maxInk});
  // The DOM locates each cell, but OCR measures the actual ink from the screenshot.
  const positions=state.cells.map(c=>{
    const x=Math.ceil(area.x+c.x)+3,y=Math.ceil(area.y+c.y)+3;
    const b=wordBox(rich,new RegExp(`^${c.word}$`,'i'),Math.floor(c.w)-6,Math.floor(c.h)-6,x,y,7);
    return {word:c.word,position:(b.x-area.x-c.x)/(c.w-b.width)};
  });
  report.alignment=positions;
  for(const [i,p] of positions.entries()) {
    const limits=[[0,.28],[.38,.62],[.72,1]][i%3];
    check(`painted ${p.word} is ${['left','center','right'][i%3]} aligned`,p.position>=limits[0] && p.position<=limits[1],p);
  }
  await choose('commonmark');
  await frame.waitForFunction(()=>!document.querySelector('#document table') && document.querySelector('#document')?.textContent.includes('~~Retired~~'));
  check('returning to CommonMark keeps the exact original snapshot',await page.evaluate(()=>document.querySelector('#raw').textContent)===doc);
}
