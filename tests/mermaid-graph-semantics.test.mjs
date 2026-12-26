// Exercise graph contracts against fresh sanitized output, then corrupt only the claimed feature.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {safeSyntax,syntax,inventory} from './mermaid-qualification-cases.mjs';
import {inspectDiagramSVG,semanticVerdict,paintedVerdict} from './mermaid-semantics.mjs';
import {sameWrappedLabel} from './mermaid-labels.mjs';

const mutations=[];
const rejects=(name,id,change)=>mutations.push({name,id,change});
const one=(xs,p)=>{const found=xs.filter(p);assert.equal(found.length,1,'Mutation target must be unique');return found[0];};
const text=(g,label)=>one(g.texts,t=>t.text===label);
for(const c of safeSyntax.filter(c=>c.nodeShapes||c.blockShapes)){
  const labels=c.nodeShapes?Object.keys(c.nodeShapes):c.blockShapes.map(s=>s.label);
  for(const label of labels)rejects(c.id+' missing shape '+label,c.id,(_,g)=>{
    const t=text(g,label),groups=t.ancestors??[t.group];
    const group=groups.find(id=>g.shapes.some(s=>s.group===id&&s.box));assert.notEqual(group,undefined);
    const shape=g.shapes.find(s=>s.group===group&&s.box);g.shapes.splice(g.shapes.indexOf(shape),1);
  });
  for(const label of labels)rejects(c.id+' wrong shape '+label,c.id,c=>{
    if(c.nodeShapes)c.nodeShapes[label]=['rect','vertex-with-props'].includes(c.nodeShapes[label])?'diamond':'rect';
    else{const n=c.blockShapes.find(s=>s.label===label);n.shape=n.shape==='square'||n.shape==='na'?'diamond':'square';}
  });
}
rejects('lost block span','block-shapes',c=>{c.blockShapes.find(n=>n.id==='square').span=3;});
for(const c of safeSyntax.filter(c=>c.family==='flowchart'&&c.direction))rejects(c.id+' reversed',c.id,c=>{c.direction={LR:'RL',RL:'LR',TB:'BT',BT:'TB'}[c.direction];});
rejects('missing subgraph boundary','flow-subgraphs-directions',(_,g)=>{
  const t=text(g,'Visible title'),s=one(g.shapes,s=>s.tag==='rect'&&s.group===t.group);g.shapes.splice(g.shapes.indexOf(s),1);
});
rejects('wrong subgraph ownership','flow-subgraphs-directions',c=>{[c.subgraphs[0].members[0],c.subgraphs[1].members[0]]=[c.subgraphs[1].members[0],c.subgraphs[0].members[0]];});
rejects('wrong nested direction','flow-subgraphs-directions',c=>{c.subgraphs[0].direction='RL';});
for(const label of ['Markdown label','Edge markdown'])rejects('lost bold '+label,'flow-text-string-forms',(_,g)=>{
  const parts=g.texts.filter(t=>sameWrappedLabel(t.labelParts??[t.text],[label]));
  assert.equal(new Set(parts.map(t=>t.index)).size,1,'Mutation needs one logical label');
  const runs=parts.flatMap(t=>t.runs);assert.ok(runs.some(r=>r.weight==='bold'||Number(r.weight)>=600));for(const r of runs)r.weight='normal';
});
rejects('edge labels exchanged','flow-chains-and-edge-text',(_,g)=>{
  const a=text(g,'Pipe label'),b=text(g,'Solid label');
  for(const key of ['text','rawText','labelText','labelParts','runs'])[a[key],b[key]]=[b[key],a[key]];
});
for(const item of safeSyntax.find(c=>c.id==='block-arrow-directions').blockArrows)rejects('wrong block-arrow orientation '+item.label,'block-arrow-directions',c=>{c.blockArrows.find(n=>n.id===item.id).directions=item.directions.includes('left')?['up']:['left'];});
for(const [i,edge] of safeSyntax.find(c=>c.id==='block-edge-variants').blockEdges.entries()){
  rejects('wrong block connector marker '+i,'block-edge-variants',c=>{c.blockEdges[i].marker=edge.marker==='none'?'point-end':'none';});
  rejects('wrong block connector style '+i,'block-edge-variants',c=>{c.blockEdges[i].line=edge.line==='thick'?'solid':'thick';});
}
rejects('missing state end dot','state-basic-ignored-accessibility',(_,g)=>{const s=one(g.shapes,s=>s.tag==='circle'&&s.box.w===5);g.shapes.splice(g.shapes.indexOf(s),1);});
rejects('wrong state terminal destination','state-basic-ignored-accessibility',c=>{c.stateTerminals[0].node='Done';});
rejects('wrong state transition label owner','state-basic-ignored-accessibility',(_,g)=>{text(g,'finish').group=-1;});
rejects('missing state composite','state-composites-descriptions-directions',(_,g)=>{const group=text(g,'RLGroup').group;g.shapes=g.shapes.filter(s=>s.group!==group);});
rejects('wrong concurrent region direction','state-composites-descriptions-directions',c=>{c.composites.find(g=>g.id==='Parallel').regionDirections[1]='BT';});
rejects('wrong state member owner','state-composites-descriptions-directions',c=>{c.composites.find(g=>g.id==='RLGroup').states[0]='B';});
rejects('missing concurrency divider','state-composites-descriptions-directions',(_,g)=>{const line=one(g.shapes,s=>s.tag==='line'&&s.a['stroke-dasharray']==='10 10');g.shapes.splice(g.shapes.indexOf(line),1);});
for(const c of syntax.filter(c=>c.swimlanes)){
  rejects(c.id+' missing lane body',c.id,(_,g)=>{const group=text(g,'Arrivals').group;const body=one(g.shapes,s=>s.group===group&&s.tag==='rect'&&s.fill==='none');g.shapes.splice(g.shapes.indexOf(body),1);});
  rejects(c.id+' wrong lane owner',c.id,c=>{c.swimlanes[0].members[0]='Check';});
  rejects(c.id+' wrong title rotation',c.id,(_,g)=>{text(g,'Arrivals').matrix=[-1,0,0,1,0,0];});
}
for(const c of syntax.filter(c=>c.curvedEdge))rejects(c.id+' wrong interpolation family',c.id,c=>{c.curvedEdge.curve=c.curvedEdge.curve==='linear'?'rounded':'linear';});
for(const c of syntax.filter(c=>c.curvedEdge?.curve.startsWith('step')))rejects(c.id+' diagonal step',c.id,(_,g)=>{
  const stem=one(g.shapes,s=>s.commands?.map(k=>k.op).join('')==='MLLLLL');
  stem.endpoints[2][0]+=3;
});
for(const c of syntax.filter(c=>c.id.startsWith('agentflow-symbol-')))rejects(c.id+' reversed direction',c.id,c=>{c.headerDirection={LR:'RL',RL:'LR',TB:'BT',BT:'TB'}[c.headerDirection];});

test('graph feature contracts reject semantic corruption',{timeout:180000},async t=>{
  const cases=[...inventory,...syntax].filter(c=>c.expected==='rendered'&&['flowchart','block','state','agentflow'].includes(c.family)&&(c.nodeShapes||c.blockShapes||c.direction||c.subgraphs||c.textForms||c.labelledEdges||c.blockArrows||c.blockItems||c.composites||c.stateTerminals||c.swimlanes||c.curvedEdge||c.id.startsWith('agentflow-symbol-')));
  assert.ok(cases.length>0);
  const bundle=(contents,options)=>build({stdin:{contents,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',...options});
  const [worker,sanitizer]=await Promise.all([bundle("import {renderMermaid} from './src/mermaid';self.onmessage=async({data})=>self.postMessage(await renderMermaid([data]));",{format:'iife'}),bundle("export {sanitizeDiagram} from './src/svg';",{format:'iife',globalName:'GraphSVG'})]);
  const profile=await mkdtemp(join(tmpdir(),'markkind-graph-contract-'));let browser;
  try{
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    const page=await browser.newPage();await page.setOfflineMode(true);await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    const geometry=new Map(),scenes=new Map();
    for(const c of cases)await t.test('fresh '+c.id,async()=>{
      const [result]=await page.evaluate((code,source)=>new Promise((resolve,reject)=>{
        const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=new Worker(url);
        const dispose=()=>{clearTimeout(timer);w.terminate();URL.revokeObjectURL(url);};
        const timer=setTimeout(()=>{dispose();reject(Error('Native graph worker deadline'));},10000);
        w.onmessage=e=>{dispose();resolve(e.data);};w.onerror=e=>{dispose();reject(Error(e.message));};w.postMessage(source);
      }),worker.outputFiles[0].text,c.source);assert.equal(result.kind,'svg',result.message);
      for(const palette of ['light','dark']){
        const svg=await page.evaluate(raw=>{const s=GraphSVG.sanitizeDiagram(raw);if(!s)throw Error('Unsafe SVG');return decodeURIComponent(s.src.slice(s.src.indexOf(',')+1));},result[palette]);
        const g=await page.evaluate(inspectDiagramSVG,svg);if(palette==='light')geometry.set(c.id,g);
        semanticVerdict(c,g);
        scenes.set(c.id+'/'+palette,{c,g,svg});
      }
    });
    for(const {name,id,change} of mutations)await t.test('rejects '+name,()=>{
      const c=structuredClone(cases.find(c=>c.id===id)),g=structuredClone(geometry.get(id));assert.ok(c&&g,'Missing mutation baseline');change(c,g);
      assert.throws(()=>semanticVerdict(c,g));
    });
    await mkdir('test-results',{recursive:true});const out=await mkdtemp('test-results/mermaid-graph-paint-');
    for(const [id,kind] of [['flow-bracket-shapes','Hexagon hexagon'],['block-shapes','Diamond diamond'],['block-arrow-directions','block arrow outline'],['flow-nonlinear-basis','flow interpolation basis'],['flow-nonlinear-step','flow interpolation step'],['flow-nonlinear-rounded','flow interpolation rounded'],['swimlane-lanes-LR','swimlane title band'],['swimlane-lanes-BT','swimlane body']]){
      for(const palette of ['light','dark'])for(const fraction of [.2,.7])await t.test(`paint and ablate ${id} ${palette} ${fraction}`,async()=>{
        const {c,g,svg}=scenes.get(id+'/'+palette),mark=semanticVerdict(c,g).find(m=>m.kind===kind);assert.ok(Number.isInteger(mark.strokeIndex));
        for(const hidden of [false,true]){
          const {png,box}=await page.evaluate(async({svg,palette,fraction,index,hidden})=>{
            const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
            if(hidden){const n=root.querySelectorAll('*')[index];if(!n)throw Error('Missing stroke ablation target');n.setAttribute('stroke-opacity','0');}
            const image=new Image();image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(root));await image.decode();
            const w=image.naturalWidth,h=image.naturalHeight,canvas=document.createElement('canvas');canvas.width=w+20;canvas.height=h+20;
            const ctx=canvas.getContext('2d');ctx.fillStyle=palette==='light'?'#fcfbf8':'#202123';ctx.fillRect(0,0,canvas.width,canvas.height);
            const box={x:8+fraction,y:9-fraction,w,h};ctx.drawImage(image,box.x,box.y,w,h);
            return {png:canvas.toDataURL(),box};
          },{svg,palette,fraction,index:mark.strokeIndex,hidden});
          const file=join(out,`${id}-${palette}-${fraction}-${hidden?'hidden':'original'}.png`);await writeFile(file,Buffer.from(png.split(',')[1],'base64'));
          if(hidden)assert.throws(()=>paintedVerdict(c,g,file,box),{message:'Unpainted '+kind});
          else assert.doesNotThrow(()=>paintedVerdict(c,g,file,box));
        }
      });
    }
    t.diagnostic(out+' native raster regressions, not installed acceptance');
  }finally{await browser?.close();await rm(profile,{recursive:true,force:true});}
});
