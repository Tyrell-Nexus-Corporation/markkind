// Fresh sanitized output and deliberate semantic corruption; installed suites own paint acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { mermaidPatches } from '../scripts/mermaid-compat-patch.mjs';
import { inventory, syntax } from './mermaid-qualification-cases.mjs';
import { inspectDiagramSVG, semanticVerdict } from './mermaid-semantics.mjs';

const families=['mindmap','requirement','cynefin'];
const curveBoundCases=['c4-container-elements','c4-component-elements'];
const M='mindmap-shapes-hierarchy',R='requirement-kinds-fields-relations',C='cynefin-domains-transitions-accessibility';
const one=(items,fn)=>{const matches=items.filter(fn);assert.equal(matches.length,1,'Mutation target must be unique');return matches[0];};
const text=(d,name)=>one(d.texts,t=>t.text===name);
const outline=(d,name)=>{const t=text(d,name);return one(d.shapes,s=>s.group===t.group&&s.box&&s.fill!=='none');};
const remove=(d,shape)=>{assert.ok(shape);d.shapes.splice(d.shapes.indexOf(shape),1);};
const mutations=[];
const rejects=(name,id,change)=>mutations.push({name,id,change});
rejects('mindmap child reparented',M,(c)=>{c.mindmapNodes.find(n=>n.id==='berth').parent='root';});
rejects('mindmap rounded node made square',M,(_,d)=>{outline(d,'Rounded').a.rx='0';});
rejects('mindmap cloud declared bang',M,c=>{c.mindmapNodes.find(n=>n.id==='cloud').shape='bang';});
rejects('mindmap bang declared cloud',M,c=>{c.mindmapNodes.find(n=>n.id==='bang').shape='cloud';});
rejects('mindmap circle declared square',M,c=>{c.mindmapNodes.find(n=>n.id==='circle').shape='rect';});
rejects('mindmap default underline missing',M,(_,d)=>{const t=text(d,'bare');remove(d,one(d.shapes,s=>s.group===t.group&&s.tag==='line'));});
rejects('mindmap connector detached',M,(_,d)=>{d.shapes.find(s=>s.tag==='path'&&s.fill==='none').endpoints[0][0]+=15;});
rejects('mindmap extra connector',M,(_,d)=>{d.shapes.push(structuredClone(d.shapes.find(s=>s.tag==='path'&&s.fill==='none')));});
rejects('mindmap label has another owner',M,(_,d)=>{text(d,'Berth').group=text(d,'Square').group;});
rejects('requirement wrong field',R,c=>{c.requirements[0].id='99';});
rejects('requirement wrong kind',R,c=>{c.requirements[0].kind='physicalRequirement';});
rejects('requirement field assigned elsewhere',R,(_,d)=>{text(d,'ID: 1').group=text(d,'sail').group;});
rejects('requirement divider missing',R,(_,d)=>{const n=outline(d,'core');remove(d,one(d.shapes,s=>s.tag==='path'&&s.parent===n.group));});
rejects('requirement relation loses dash',R,(_,d)=>{delete d.shapes.find(s=>s.tag==='path'&&s.a['stroke-dasharray']).a['stroke-dasharray'];});
rejects('requirement open chevron missing',R,(_,d)=>{remove(d,d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLML'&&s.parent===-1));});
rejects('requirement contains cross missing',R,(_,d)=>{remove(d,d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLML'&&s.parent!==-1));});
rejects('requirement contains circle detached',R,(_,d)=>{d.shapes.find(s=>s.tag==='circle').box.x+=20;});
rejects('requirement relation reversed',R,c=>{[c.requirementRelations[1].from,c.requirementRelations[1].to]=[c.requirementRelations[1].to,c.requirementRelations[1].from];});
rejects('requirement relation mislabeled',R,c=>{c.requirementRelations[1].kind='derives';});
rejects('requirement extra arrow',R,(_,d)=>{d.shapes.push(structuredClone(d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLML'&&s.parent===-1)));});
for(const [id,wrong] of [['requirement-direction-tb','BT'],['requirement-direction-bt','TB'],['requirement-direction-rl','LR']])rejects(id+' reversed',id,c=>{c.direction=wrong;});
rejects('cynefin missing confusion ellipse',C,(_,d)=>{remove(d,one(d.shapes,s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MAAZ'));});
rejects('cynefin item in wrong domain',C,c=>{c.domains.find(d=>d.domain==='confusion').items=[];c.domains.find(d=>d.domain==='clear').items.push('Triage');});
rejects('cynefin missing item badge',C,(_,d)=>{remove(d,outline(d,'Probe'));});
rejects('cynefin transition reversed',C,c=>{[c.transitions[0].from,c.transitions[0].to]=[c.transitions[0].to,c.transitions[0].from];});
rejects('cynefin transition label swapped',C,c=>{[c.transitions[0].label,c.transitions[1].label]=[c.transitions[1].label,c.transitions[0].label];});
rejects('cynefin transition label detached',C,(_,d)=>{text(d,'Pattern found').box.x+=40;});
rejects('cynefin arrow missing',C,(_,d)=>{remove(d,d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ'));});
rejects('cynefin arrow reversed',C,(_,d)=>{const s=d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ'),pivot=s.endpoints[1];s.endpoints=s.endpoints.map(p=>p.map((v,i)=>2*pivot[i]-v));});
rejects('cynefin subtitle removed',C,(_,d)=>{d.texts=d.texts.filter(t=>t.text!=='Disorder');});
rejects('cynefin extra transition',C,(_,d)=>{d.shapes.push(structuredClone(d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MQ')));});
rejects('cynefin detached boundary',C,(_,d)=>{d.shapes.find(s=>s.tag==='path'&&s.commands.some(k=>k.op==='C')).endpoints[0][1]+=20;});
rejects('cynefin boundary made solid',C,(_,d)=>{delete d.shapes.find(s=>s.tag==='path'&&s.commands.some(k=>k.op==='C')).a['stroke-dasharray'];});
for(const id of curveBoundCases)rejects(id+' detached arrow',id,(_,d)=>{
  const head=d.shapes.find(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ');
  assert.ok(head);head.endpoints=head.endpoints.map(([x,y])=>[x+15,y+15]);
});

test('mindmap, requirement and Cynefin use shape and ownership contracts', {timeout:180000},async t=>{
  const cases=[...inventory,...syntax].filter(c=>(families.includes(c.family)||curveBoundCases.includes(c.id))&&c.expected==='rendered');
  assert.ok(cases.some(c=>c.id===M)&&cases.some(c=>c.id===R)&&cases.some(c=>c.id===C));
  const buildOne=(contents,options)=>build({stdin:{contents,resolveDir:process.cwd()},write:false,bundle:true,platform:'browser',...options});
  const [worker,sanitizer]=await Promise.all([
    buildOne("export {renderMermaid} from './src/mermaid';",{format:'esm',plugins:mermaidPatches}),
    buildOne("export {sanitizeDiagram} from './src/svg';",{format:'iife',globalName:'MarkkindSVG'})
  ]);
  const {renderMermaid}=await import('data:text/javascript;base64,'+Buffer.from(worker.outputFiles[0].contents).toString('base64'));
  const profile=await mkdtemp(join(tmpdir(),'markkind-mindmap-requirement-cynefin-'));
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN??'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    const page=await browser.newPage();
    await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    const inspect=async raw=>page.evaluate(inspectDiagramSVG,await page.evaluate(raw=>{
      const {src}=MarkkindSVG.sanitizeDiagram(raw);return decodeURIComponent(src.slice(src.indexOf(',')+1));
    },raw));
    await t.test('native arc bounds include extrema and leave no SVG in the page',async()=>{
      const data=await inspect('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(10 40)"><path d="M0,0 A30,20 0 1,0 60,0 A30,20 0 1,0 0,0 Z"/></g></svg>');
      assert.deepEqual(data.shapes[0].box,{x:10,y:20,w:60,h:40});
      const rotated=await inspect('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path transform="translate(30 30) rotate(45)" d="M0,0 L10,0 L0,10 Z"/></svg>');
      const side=10*Math.SQRT1_2,box=rotated.shapes[0].box;
      for(const [key,value] of Object.entries({x:30-side,y:30,w:2*side,h:side}))assert.ok(Math.abs(box[key]-value)<.0001,'Rotated path bounds '+key);
      assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0);
    });
    await t.test('curve samples use painted dash centers in transformed coordinates',async()=>{
      const data=await inspect('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(10 20) scale(0.5)"><path d="M0,0 C30,0 60,0 100,0" fill="none" stroke="#000000" stroke-dasharray="6 3"/></g></svg>');
      const points=data.shapes[0].strokeSamples;
      assert.equal(points.length,2);assert.ok(points[0][0]<35&&points[1][0]>35,'Samples must cover both halves');
      for(const [x,y] of points){assert.ok(Math.abs(y-20)<.005);assert.ok(Math.abs(((x-10)/.5)%9-3)<.005,'Sample must be at the center of a painted dash');}
      assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0);
    });
    const geometry=new Map();
    for(const c of cases)await t.test('fresh '+c.id,async()=>{
      const [result]=await renderMermaid([c.source]);assert.equal(result.kind,'svg',result.message);
      for(const palette of ['light','dark']){
        const data=await inspect(result[palette]);
        if(palette==='light')geometry.set(c.id,data);
        const marks=semanticVerdict(c,data);
        assert.ok(marks.length>0,'No semantic marks for '+c.id);
        assert.ok(marks.every(m=>m.point?.length===2&&m.point.every(Number.isFinite)));
      }
    });
    for(const {name,id,change} of mutations)await t.test('rejects '+name,()=>{
      const c=structuredClone(cases.find(c=>c.id===id)),data=structuredClone(geometry.get(id));
      assert.ok(c&&data,'Missing fresh mutation control');change(c,data);
      assert.throws(()=>semanticVerdict(c,data),/mindmap|requirement|cynefin|C4/i);
    });
  }finally{
    try{await browser?.close();}finally{await rm(profile,{recursive:true,force:true});}
  }
});
