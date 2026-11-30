// Sanitize fresh bundled Mermaid renders before checking authored semantic contracts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { mermaidPatches } from '../scripts/mermaid-compat-patch.mjs';
import { inventory, syntax } from './mermaid-qualification-cases.mjs';
import { inspectDiagramSVG, semanticVerdict } from './mermaid-semantics.mjs';

const prefixes={usecase:'use-case',ishikawa:'ishikawa',railroad:'railroad'};
const aliasIDs=['ishikawa','ishikawa-beta','railroad-abnf-beta','railroad-beta','railroad-ebnf-beta','railroad-peg-beta','usecase-beta'];
const aliasMarks={
  usecase:['use-case actor Customer','use-case rect Login','use-case point marker','use-case relation Customer -> Login'],
  ishikawa:['ishikawa effect head','ishikawa spine','ishikawa cause Cause A'],
  railroad:['railroad start digit','railroad terminal 0','railroad end digit']
};
const mutations=[];
const rejects=(name,id,change,pattern)=>mutations.push({name,id,change,pattern});

const find=(items,pred,name)=>{const found=items.find(pred);assert.ok(found,'Mutation target missing: '+name);return found;};
const drop=(d,pred)=>d.shapes.splice(d.shapes.indexOf(find(d.shapes,pred,'shape')),1);
const textOf=(d,s)=>find(d.texts,t=>t.text===s,s);
const around=(d,s,tag)=>{const t=textOf(d,s);return find(d.shapes,g=>g.tag===tag&&g.group===t.group,s+' outline');};
const rectAround=(d,s)=>around(d,s,'rect');
const middle=r=>[r.x+r.w/2,r.y+r.h/2];
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const closest=(items,score,name)=>find(items.toSorted((a,b)=>score(a)-score(b)),()=>true,name);
const xs=s=>s.endpoints.map(p=>p[0]),ys=s=>s.endpoints.map(p=>p[1]),tree=(c,rule)=>c.railroadRules.find(r=>r.name===rule).tree;
const samePoint=(a,b)=>gap(a,b)<1;
const wrappedTrack=(d,label,above)=>{
  const r=rectAround(d,label).box,cy=middle(r)[1];
  drop(d,s=>s.tag==='path'&&s.commands.some(c=>c.op==='A')&&Math.abs(s.endpoints[0][1]-cy)<1&&Math.abs(s.endpoints.at(-1)[1]-cy)<1&&Math.min(...xs(s))<r.x+1&&Math.max(...xs(s))>r.x+r.w-1&&(above?Math.min(...ys(s))<r.y-1:Math.max(...ys(s))>r.y+r.h+1));
};
const loopUnder=(d,label)=>wrappedTrack(d,label,false);
const IR='railroad-ir-expressions-accessibility',EBNF='railroad-ebnf-expressions-accessibility',ABNF='railroad-abnf-expressions-accessibility',PEG='railroad-peg-expressions-accessibility';
const sequenceJoin=d=>{
  const r=rectAround(d,'begin').box;
  return find(d.shapes,s=>s.tag==='path'&&s.commands.length===2&&samePoint(s.endpoints[0],[r.x+r.w,middle(r)[1]]),'sequence join');
};
rejects('railroad optional without bypass',IR,{data:d=>wrappedTrack(d,'maybe',true)},/bypass/);
rejects('railroad oneOrMore without loop',IR,{data:d=>loopUnder(d,'one')},/loop/);
rejects('railroad zeroOrMore without bypass',IR,{data:d=>wrappedTrack(d,'rest',true)},/bypass/);
rejects('railroad choice branches in reversed order',IR,{meta:c=>{const ch=tree(c,'start')[2];ch.splice(1,2,ch[2],ch[1]);}},/stacked/);
rejects('railroad terminal drawn square',IR,{data:d=>{rectAround(d,'begin').a.rx='0';}},/drawn as a terminal/);
rejects('railroad special drawn solid',IR,{data:d=>{delete rectAround(d,'? any text ?').a['stroke-dasharray'];}},/drawn as a special/);
rejects('railroad broken sequence join',IR,{data:d=>drop(d,s=>s===sequenceJoin(d))},/sequence is broken/);
rejects('railroad extra track',IR,{data:d=>d.shapes.push(structuredClone(sequenceJoin(d)))},/Unexpected railroad track/);
rejects('railroad missing end circle',IR,{data:d=>{
  const r=rectAround(d,'begin'),ends=d.shapes.filter(s=>s.tag==='circle'&&r.ancestors.includes(s.parent));
  assert.equal(ends.length,2);
  drop(d,s=>s===ends.toSorted((a,b)=>b.box.x-a.box.x)[0]);
}},/start\/end/);
rejects('railroad tree drifts from declared operations',IR,{meta:c=>{tree(c,'loops')[1][1]=0;}},/declared operation oneOrMore/);
rejects('railroad EBNF alternatives reordered',EBNF,{meta:c=>{const ch=tree(c,'choice');ch.splice(1,2,ch[2],ch[1]);}},/declared alternatives/);
// The next negative tests metadata consistency, not the visible numeric repetition key.
rejects('railroad ABNF range drifts from declared bounds',ABNF,{meta:c=>{tree(c,'repeats').at(-1)[2]=null;}},/repetition 2\*3/);
rejects('railroad ABNF exact repetition without loop',ABNF,{data:d=>loopUnder(d,'exact')},/loop/);
rejects('railroad PEG predicate drawn solid',PEG,{data:d=>{const t=d.texts.find(t=>t.text==='? &"look" ?');delete d.shapes.find(g=>g.tag==='rect'&&g.group===t.group).a['stroke-dasharray'];}},/drawn as a special/);
const isTriangle=s=>s.tag==='path'&&s.commands.at(-1)?.op==='Z'&&s.endpoints.length===3;
const boneFor=(d,label)=>{
  const text=textOf(d,label),frame=d.shapes.find(s=>s.tag==='rect'&&s.group===text.group)?.box??text.box;
  const ends=d.shapes.filter(s=>s.tag==='line').flatMap(line=>line.points.map((far,i)=>({line,far,near:line.points[1-i],nearIndex:1-i})));
  return closest(ends,e=>gap(e.far,middle(frame)),label+' bone');
};
const dropBoneHead=(d,label)=>{
  const {near,far}=boneFor(d,label),len=gap(near,far),ahead=near.map((v,i)=>v+5*(far[i]-v)/len);
  const center=s=>s.endpoints.reduce(([x,y],[a,b])=>[x+a/3,y+b/3],[0,0]);
  const arrow=closest(d.shapes.filter(s=>isTriangle(s)&&s.endpoints.some(p=>samePoint(p,near))),s=>gap(center(s),ahead),label+' arrowhead');
  drop(d,s=>s===arrow);
};
rejects('ishikawa shared junction arrowhead removed','ishikawa-nested-causes-linebreak',{data:d=>dropBoneHead(d,'Weather')},/arrowhead for Weather/);
const ARROWS='usecase-arrow-markers',LABELS='usecase-labelled-and-typed-relations',ELEMENTS='usecase-elements-boundary-metadata-json';
const rel=(c,to)=>c.usecaseRelations.find(r=>r.to===to),actor=(c,id)=>c.actors.find(a=>a.id===id),uc=(c,id)=>c.useCases.find(u=>u.id===id);
rejects('use-case point declared reversed',ARROWS,{meta:c=>{rel(c,'L01').arrowType='reversedPoint';}},/marker/);
rejects('use-case reversed point declared forward',ARROWS,{meta:c=>{rel(c,'L02').arrowType='point';}},/marker/);
rejects('use-case reversed circle declared forward',ARROWS,{meta:c=>{rel(c,'L06').arrowType='circle';}},/marker/);
rejects('use-case circle declared cross',ARROWS,{meta:c=>{rel(c,'L05').arrowType='cross';}},/marker/);
rejects('use-case reversed cross declared plain',ARROWS,{meta:c=>{rel(c,'L08').arrowType='line';}},/marker/);
const moveCount=(s,n)=>s.tag==='path'&&s.commands.filter(k=>k.op==='M').length===n;
const nearestShape=(d,label,tag,pred)=>{
  const center=middle(around(d,label,tag).box);
  return closest(d.shapes.filter(pred),s=>Math.min(...s.endpoints.map(p=>gap(p,center))),label+' path');
};
rejects('use-case missing cross marker',ARROWS,{data:d=>{
  const marker=nearestShape(d,'Cross','ellipse',s=>moveCount(s,2));
  drop(d,s=>s===marker);
}},/marker for A -> L07|relation A -> L07 is missing or ambiguous/);
rejects('use-case plain line gains a marker',ARROWS,{data:d=>{
  const head=nearestShape(d,'Forward','ellipse',isTriangle),line=nearestShape(d,'Plain','ellipse',s=>moveCount(s,1)&&s.commands.at(-1)?.op!=='Z');
  const end=closest([line.endpoints[0],line.endpoints.at(-1)],p=>gap(p,middle(around(d,'Plain','ellipse').box)),'plain line endpoint');
  const copy=structuredClone(head),[dx,dy]=end.map((v,i)=>v-head.endpoints[0][i]);
  copy.group=line.group;
  copy.endpoints=copy.endpoints.map(([x,y])=>[x+dx,y+dy]);
  copy.box.x+=dx;copy.box.y+=dy;d.shapes.push(copy);
}},/end marker for A -> L03/);
rejects('use-case minlen swapped',ARROWS,{meta:c=>{rel(c,'L03').minlen=2;rel(c,'L04').minlen=1;}},/minlen/);
for(const [id,wrong] of [['usecase-direction-tb','BT'],['usecase-direction-td','LR'],['usecase-direction-bt','TB'],['usecase-direction-rl','LR']])rejects(id+' declared '+wrong,id,{meta:c=>{c.direction=wrong;}},/direction/);
rejects('use-case hollow actor declared normal',ELEMENTS,{meta:c=>{actor(c,'Plain').type='normal';}},/actor glyph/);
rejects('use-case awesome actor declared hollow',ELEMENTS,{meta:c=>{actor(c,'Awesome').type='hollow';}},/actor glyph/);
rejects('use-case normal actor declared awesome',ELEMENTS,{meta:c=>{actor(c,'Admin').type='awesome';}},/actor glyph/);
rejects('use-case business actor declared plain',ELEMENTS,{meta:c=>{delete actor(c,'BusinessActor').business;}},/business marker/);
rejects('use-case business stroke removed',ELEMENTS,{data:d=>{const t=textOf(d,'BusinessActor');drop(d,s=>s.tag==='path'&&s.commands.length===2&&s.ancestors.includes(t.group));}},/business marker/);
rejects('use-case stereotype changed',ELEMENTS,{meta:c=>{actor(c,'Customer').stereotype='Robot';}},/stereotype/);
rejects('use-case stereotype added',ELEMENTS,{meta:c=>{uc(c,'Logout').stereotype='service';}},/stereotype/);
rejects('use-case rect declared ellipse',ELEMENTS,{meta:c=>{uc(c,'Logout').shape='ellipse';}},/shape/);
rejects('use-case ellipse declared rect',ELEMENTS,{meta:c=>{uc(c,'Login').shape='rect';}},/shape/);
rejects('use-case business ellipse declared plain',ELEMENTS,{meta:c=>{delete uc(c,'BusinessCase').business;}},/business marker/);
rejects('use-case boundary member moved',ELEMENTS,{meta:c=>{c.boundaries[0].members=['Clerk'];c.boundaries[1].members=['Guide','Cart'];uc(c,'Cart').parent='Documentation';}},/membership/);
rejects('use-case package declared plain boundary',ELEMENTS,{meta:c=>{c.boundaries[0].type='rect';}},/boundary form/);
rejects('use-case note connector removed',ELEMENTS,{data:d=>drop(d,s=>s.tag==='path'&&s.a['stroke-dasharray'])},/note/);
rejects('use-case note retargeted',ELEMENTS,{meta:c=>{c.usecaseNotes[0].for='Logout';}},/note/);
rejects('use-case JSON values swapped',ELEMENTS,{meta:c=>{const r=c.jsonTables[0].rows;[r[0].value,r[1].value]=[r[1].value,r[0].value];}},/JSON row/);
rejects('use-case JSON empty key filled',ELEMENTS,{meta:c=>{c.jsonTables[0].rows[3].key='modes';}},/JSON row/);
rejects('use-case relation retargeted',ELEMENTS,{meta:c=>{c.usecaseRelations[0].to='Logout';}},/missing or ambiguous/);
rejects('use-case LR declared RL',ELEMENTS,{meta:c=>{c.direction='RL';}},/direction/);
rejects('use-case include drawn solid',LABELS,{data:d=>{delete nearestShape(d,'Included','ellipse',s=>moveCount(s,1)&&s.a['stroke-dasharray']).a['stroke-dasharray'];}},/line pattern/);
rejects('use-case generalization declared association',LABELS,{meta:c=>{delete c.usecaseRelations.find(r=>r.type==='generalization').type;}},/end marker/);
rejects('use-case include reversed',LABELS,{meta:c=>{const r=c.usecaseRelations.find(r=>r.type==='include');[r.from,r.to]=[r.to,r.from];}},/start marker/);
rejects('use-case relation label moved to another relation',LABELS,{data:d=>{const a=textOf(d,'forward label'),b=textOf(d,'cross label');for(const k of ['x','y','box'])[a[k],b[k]]=[b[k],a[k]];}},/label/);
rejects('use-case extend declared include',LABELS,{meta:c=>{const r=c.usecaseRelations.find(r=>r.type==='extend');r.type='include';r.label='include';}},/label|relation/);
const NEST='ishikawa-nested-causes-linebreak',BETA='ishikawa-beta-causes',cause=(c,l)=>c.causes.find(k=>k.label===l);
rejects('ishikawa nested cause attached to grandparent',NEST,{meta:c=>{cause(c,'Equipment').children.push('Worn belt');cause(c,'Engine').children=[];cause(c,'Worn belt').parent='Equipment';}},/not attached to Equipment/);
rejects('ishikawa child moved to a sibling',NEST,{meta:c=>{cause(c,'Weather').children=[];cause(c,'Staffing').children.push('Crosswind');}},/not attached to Staffing/);
rejects('ishikawa child promoted to the spine',BETA,{meta:c=>{cause(c,'Detail B').parent=null;cause(c,'Cause A').children=[];}},/not attached to the spine/);
rejects('ishikawa effect lines reordered',NEST,{meta:c=>{c.effect.lines=['ferry','Late'];}},/effect text/);
rejects('ishikawa effect escapes the head',BETA,{data:d=>{textOf(d,'Delay').x+=200;}},/escaped its head/);
rejects('ishikawa missing arrowhead',BETA,{data:d=>dropBoneHead(d,'Detail B')},/arrowhead for Detail B/);
rejects('ishikawa bone detached from parent',BETA,{data:d=>{
  const {line,near,nearIndex}=boneFor(d,'Detail B'),host=boneFor(d,'Cause A');
  const [dx,dy]=host.far.map((v,i)=>v-host.near[i]),len=Math.hypot(dx,dy);
  line.points[nearIndex]=[near[0]-15*dy/len,near[1]+15*dx/len];
}},/Detail B is not attached to Cause A/);
rejects('ishikawa spine removed',BETA,{data:d=>{
  const head=find(d.shapes,s=>s.tag==='path'&&s.commands.some(c=>c.op==='Q'),'effect head');
  const [a,b]=head.endpoints;
  drop(d,s=>s.tag==='line'&&Math.abs(s.points[0][1]-s.points[1][1])<1&&s.points.some(p=>Math.abs(p[0]-a[0])<1&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1])));
}},/spine/);
// Keep the old missing-metadata negatives without loading a second copy of the corpus.
rejects('railroad missing its complete contract',IR,{meta:c=>{delete c.railroadRules;}},/no independent rule contract/);
rejects('use-case missing its complete contract',ARROWS,{meta:c=>{delete c.actors;delete c.useCases;delete c.usecaseRelations;}},/no independent element contract/);
rejects('ishikawa missing its complete contract',BETA,{meta:c=>{delete c.effect;delete c.causes;}},/no independent cause contract/);
rejects('railroad rule without its expression tree',IR,{meta:c=>{delete c.railroadRules[0].tree;}},/expression tree/);
rejects('use-case connectors without authored endpoints',ARROWS,{meta:c=>{delete c.actors;delete c.useCases;}},/Undeclared use-case endpoint/);
rejects('use-case boundary without its declared member and note',ELEMENTS,{meta:c=>{c.useCases=c.useCases.filter(u=>u.id!=='Guide');delete c.usecaseNotes;}},/Unexpected use-case connector|Undeclared boundary member/);

// These three small diagrams are drawn by hand, independently of Mermaid layout.
const controls=[
  {
    fixture:{family:'usecase',labels:['Source','Destination'],direction:'LR',useCases:[{id:'src',label:'Source',shape:'rect'},{id:'dst',label:'Destination',shape:'rect'}],usecaseRelations:[{from:'src',to:'dst',arrowType:'point'}]},
    body:`<g><rect fill="#ddeeff" stroke="#233445" x="25" y="25" width="60" height="30"/><text x="55" y="44">Source</text></g>
      <g><rect fill="#ddeeff" stroke="#233445" x="180" y="25" width="100" height="30"/><text x="230" y="44">Destination</text></g>
      <g><path d="M85,40 L169,40" fill="none" stroke="#223344"/><path d="M178,40 L169,36 L169,44 Z"/></g>`,
    marks:['use-case rect src','use-case rect dst','use-case point marker','use-case relation src -> dst'],
    breakTrack:['M85,40 L169,40','M100,40 L169,40'],error:/relation src -> dst is missing or ambiguous/
  },
  {
    fixture:{family:'ishikawa',labels:['Delay','Wind','Gust'],effect:{label:'Delay'},causes:[{label:'Wind',parent:null,children:['Gust']},{label:'Gust',parent:'Wind',children:[]}]},
    body:`<g><path d="M240,50 L240,110 Q340,80 240,50 Z" fill="#ddeeff"/><text x="262" y="84">Delay</text></g>
      <g stroke="#223344"><line x1="35" y1="80" x2="240" y2="80"/><line x1="110" y1="80" x2="65" y2="25"/>
      <line x1="45" y1="52.5" x2="87.5" y2="52.5"/><path d="M110,80 L100,75 L108,69 Z"/><path d="M87.5,52.5 L81,49 L81,56 Z"/></g>
      <g><rect fill="#ddeeff" stroke="#233445" x="12" y="5" width="53" height="30"/><text x="40" y="24">Wind</text></g>
      <g><rect fill="#ddeeff" stroke="#233445" x="5" y="42" width="40" height="22"/><text x="25" y="56">Gust</text></g>`,
    marks:['ishikawa effect head','ishikawa spine','ishikawa cause Wind','ishikawa cause Gust'],
    breakTrack:['x2="87.5" y2="52.5"','x2="93.5" y2="52.5"'],error:/Gust is not attached to Wind/
  },
  {
    fixture:{family:'railroad',labels:['row','yes','other'],railroadRules:[{name:'row',tree:['sequence',['terminal','yes'],['nonterminal','other']]}]},
    body:`<g><text x="24" y="50">row =</text><g><circle cx="55" cy="50" r="4"/><circle cx="215" cy="50" r="4"/></g>
      <g><rect fill="#ddeeff" stroke="#233445" x="72" y="34" width="50" height="32" rx="5"/><text x="97" y="50">yes</text></g>
      <g><rect fill="#ddeeff" stroke="#233445" x="148" y="34" width="50" height="32"/><text x="173" y="50">other</text></g>
      <g fill="none" stroke="#223344"><path d="M59,50 L72,50"/><path d="M122,50 L148,50"/><path d="M198,50 L211,50"/></g></g>`,
    marks:['railroad terminal yes','railroad nonterminal other','railroad start row','railroad end row'],
    breakTrack:['<path d="M122,50 L148,50"/>',''],error:/sequence is broken/
  }
];

test('Use-case, Ishikawa and Railroad contracts against fresh sanitized renders',async t=>{
  const aliases=inventory.filter(c=>Object.hasOwn(prefixes,c.family));
  const cases=syntax.filter(c=>Object.hasOwn(prefixes,c.family));
  assert.deepEqual(aliases.map(c=>c.id).sort(),aliasIDs);
  assert.equal(cases.length,14);
  assert.equal(cases.filter(c=>c.styleChecks).length,1);

  const resolveDir=fileURLToPath(new URL('..',import.meta.url));
  const bundle=(contents,options)=>build({stdin:{contents,resolveDir},write:false,bundle:true,platform:'browser',...options});
  const [worker,sanitizer]=await Promise.all([
    bundle("export { renderMermaid } from './src/mermaid';",{format:'esm',plugins:mermaidPatches}),
    bundle("export { sanitizeDiagram } from './src/svg';",{format:'iife',globalName:'MarkkindSVG'})
  ]);
  // As in the worker, render without a DOM. Chrome runs the real sanitizer and text measurements.
  const {renderMermaid}=await import('data:text/javascript;base64,'+Buffer.from(worker.outputFiles[0].contents).toString('base64'));
  const profile=await mkdtemp(pathJoin(tmpdir(),'markkind-uc-ish-rr-'));
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN??'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    const page=await browser.newPage();
    await page.addScriptTag({content:sanitizer.outputFiles[0].text});
    const inspect=async raw=>{
      const svg=await page.evaluate(raw=>{
        const {src}=MarkkindSVG.sanitizeDiagram(raw);
        return decodeURIComponent(src.slice(src.indexOf(',')+1));
      },raw);
      return page.evaluate(inspectDiagramSVG,svg);
    };
    for(const {fixture,body,marks,breakTrack,error} of controls)await t.test('hand-written '+fixture.family+' geometry',async()=>{
      const svg=body=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 150" width="320" height="150" font-size="12" text-anchor="middle">${body}</svg>`;
      assert.deepEqual(semanticVerdict(fixture,await inspect(svg(body))).map(m=>m.kind),marks);
      assert.ok(body.includes(breakTrack[0]));
      const detached=await inspect(svg(body.replace(...breakTrack)));
      assert.throws(()=>semanticVerdict(fixture,detached),error);
    });
    const geometry=new Map();
    for(const c of [...aliases,...cases])await t.test('fresh '+c.id,async()=>{
      const [result]=await renderMermaid([c.source]);
      assert.equal(result.kind,'svg',result.message);
      const id=aliases.includes(c)?'inventory-'+c.id:c.id;
      const semanticCase={...c,id};
      for(const palette of ['light','dark']){
        const data=await inspect(result[palette]);
        data.repetitionKey=result.repetitionKey;
        if(palette==='light')geometry.set(c.id,data);
        const marks=semanticVerdict(semanticCase,data);
        if(c.styleChecks){
          assert.deepEqual(marks.filter(m=>m.kind.startsWith('authored style ')).map(m=>m.kind),c.styleChecks.map(x=>'authored style '+x.label),palette);
        }else{
          const family=marks.filter(m=>m.kind.startsWith(prefixes[c.family]));
          assert.ok(family.length>0,palette+' has no '+c.family+' marks');
          assert.ok(family.every(m=>m.point?.length===2&&m.point.every(Number.isFinite)),palette+' has a non-geometric mark');
          if(aliases.includes(c))assert.deepEqual(family.map(m=>m.kind).filter(kind=>kind!=='railroad track').sort(),[...aliasMarks[c.family]].sort(),palette);
        }
      }
    });
    const byID=new Map(cases.map(c=>[c.id,c]));
    for(const {name,id,change,pattern} of mutations)await t.test('rejects '+name,()=>{
      assert.ok(byID.has(id)&&geometry.has(id),'No fresh geometry for '+id);
      const c=structuredClone(byID.get(id)),data=structuredClone(geometry.get(id));
      change.meta?.(c);
      change.data?.(data);
      assert.throws(()=>semanticVerdict(c,data),pattern);
    });
  }finally{
    try{await browser?.close();}finally{await rm(profile,{recursive:true,force:true});}
  }
});
