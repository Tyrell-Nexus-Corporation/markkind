// Hand-written geometry exercises the verifier independently of engine output snapshots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeSyntax } from './mermaid-qualification-cases.mjs';
import { semanticVerdict, isColorBlend, inspectDiagramSVG, architectureIconSVG, iconPixelVerdict } from './mermaid-semantics.mjs';
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const label=(text,x,y,group,color='#223344')=>({text,x,y,group,color,size:14,w:40,h:12,box:{x:x-20,y:y-12,w:40,h:12}});
const rect=(x,y,w,h,group)=>({tag:'rect',group,box:{x,y,w,h},fill:'#ddeeff',stroke:'#123456',strokeWidth:2,points:[],endpoints:[],commands:[]});
const path=(points,closed=false)=>({tag:'path',group:3,stroke:closed?'none':'#332211',strokeWidth:1,fill:closed?'#333333':'none',points:[],endpoints:points,commands:[...points.map((v,i)=>({op:i?'L':'M',v})),...(closed?[{op:'Z',v:[]}]:[])]});
const ganttCase=safeSyntax.find(c=>c.id==='gantt-bounded-today-marker');
const ganttGeometry=()=>({viewBox:[0,0,320,120],texts:[label('Marker color',160,20,8),label('Task',160,64,1)],shapes:[
  rect(0,48,320,24,0),rect(10,50,300,20,1),
  {tag:'line',group:2,points:[[110,25],[110,100]],endpoints:[],commands:[],stroke:'#2155aa',strokeWidth:3}
]});
const c4Case=safeSyntax.find(c=>c.id==='c4-bounded-style-rules');
const c4Geometry=()=>({viewBox:[0,0,350,90],texts:[label('Direct',60,40,1),label('Classed',290,40,2),label('connects',175,36,3,'#2155aa')],shapes:[
  rect(10,10,100,60,1),rect(240,10,100,60,2),
  path([[110,40],[230,40]]),path([[240,40],[230,45],[230,35]],true)
]});

test('authored-color pixels allow antialiasing but reject paper and a different hue',()=>{
  const blue=[33,85,170],paper=[252,251,248];
  for(const pixel of [blue,[60,105,180],[58,104,179]])assert.equal(isColorBlend(pixel,blue,paper),true);
  for(const pixel of [paper,[250,250,247],[170,85,33],[51,51,51]])assert.equal(isColorBlend(pixel,blue,paper),false);
  assert.equal(isColorBlend(paper,paper,paper),false);
});
test('today-marker verification accepts a labelled 20-pixel task bar, not its taller row background',()=>{
  assert.equal(semanticVerdict(ganttCase,ganttGeometry()).length,1);
});
for(const [name,mutate] of [
  ['missing task bar',g=>g.shapes.splice(1,1)],
  ['missing marker',g=>g.shapes.pop()],
  ['duplicated marker',g=>g.shapes.push(structuredClone(g.shapes[2]))],
  ['wrong marker color',g=>{g.shapes[2].stroke='#aa5521';}],
  ['wrong marker width',g=>{g.shapes[2].strokeWidth=1;}],
  ['marker outside its task',g=>{g.shapes[2].points=[[400,25],[400,100]];}],
  ['slanted marker',g=>{g.shapes[2].points[1][0]+=30;}],
  ['short marker',g=>{g.shapes[2].points=[[110,55],[110,65]];}]
])test('today-marker verifier rejects '+name,()=>{
  const data=ganttGeometry();mutate(data);assert.throws(()=>semanticVerdict(ganttCase,data));
});

test('C4 relation styles distinguish textColor from lineColor and include the attached arrowhead',()=>{
  assert.equal(c4Case.styledLinks[0].stroke,'#332211');
  assert.equal(c4Case.styledLinks[0].color,'#2155aa');
  assert.equal(semanticVerdict(c4Case,c4Geometry()).length,2);
});
for(const [name,mutate] of [
  ['missing stem',g=>g.shapes.splice(2,1)],
  ['missing arrowhead',g=>g.shapes.pop()],
  ['stem detached from source',g=>{g.shapes[2].endpoints[0]=[150,40];}],
  ['stem detached from head',g=>{g.shapes[2].endpoints[1]=[200,40];}],
  ['arrowhead detached from target',g=>{g.shapes[3].endpoints[0]=[220,40];}],
  ['reversed arrowhead',g=>{g.shapes[2].endpoints[1]=[250,40];g.shapes[3].endpoints=[[240,40],[250,45],[250,35]];}],
  ['wrong line color',g=>{g.shapes[2].stroke='#2155aa';}],
  ['wrong label color',g=>{g.texts[2].color='#332211';}],
  ['label on another relation',g=>{g.texts[2].group=17;}]
])test('styled-link verifier rejects '+name,()=>{
  const data=c4Geometry();mutate(data);assert.throws(()=>semanticVerdict(c4Case,data));
});

const blockGeometry=composite=>({viewBox:[0,0,300,120],texts:composite?
  [label('Group',94,28,1),label('Child',94,66,2),label('Peer',246,58,4)]:
  [label('Wide',94,58,1),label('Narrow',246,58,4)],shapes:[
  rect(10,10,168,90,1),rect(186,10,80,90,4),
  path([[178,55],[179,55]]),path([[186,55],[178,59],[178,51]],true),
  ...(composite?[rect(18,38,152,54,2)]:[])
]});
for(const [id,composite] of [['block-composite-span-with-header-edge',true],['block-sized-edge-chain',false]]){
  const fixture=safeSyntax.find(c=>c.id===id);
  test(id+' checks source IDs, spans, ownership and attached direction',()=>{
    assert.equal(semanticVerdict(fixture,blockGeometry(composite)).length,composite?4:3);
  });
  for(const [name,mutate] of [
    ['wrong label',g=>{g.texts[0].text='Wrong';}],
    ['lost span',g=>{g.shapes[0].box.w=80;g.texts[0]=label(composite?'Group':'Wide',50,28,1);}],
    ['missing stem',g=>g.shapes.splice(2,1)],
    ['missing arrowhead',g=>g.shapes.splice(3,1)],
    ['detached source',g=>{g.shapes[2].endpoints[0]=[181,55];}],
    ['detached head',g=>{g.shapes[2].endpoints[1]=[160,55];}],
    ['detached target',g=>{g.shapes[3].endpoints[0]=[182,55];}],
    ['wrong edge owner',g=>{g.shapes[3].group=99;}],
    ['reversed head',g=>{g.shapes[2].endpoints[1]=[190,55];g.shapes[3].endpoints=[[186,55],[194,59],[194,51]];}],
    ['wrong style',g=>{g.shapes[2].a={'stroke-dasharray':'3 3'};}],
    ...(composite?[
      ['escaped child',g=>{g.shapes[4].box.x+=200;g.texts[1]=label('Child',294,66,2);}],
      ['peer inside parent',g=>{g.shapes[0].box.w=280;}],
      ['header edge attached to child',g=>{g.shapes[2].endpoints[0]=[170,55];}]
    ]:[])
  ])test(id+' rejects '+name,()=>{
    const data=blockGeometry(composite);mutate(data);assert.throws(()=>semanticVerdict(fixture,data));
  });
}

test('SVG extractor normalizes relative, repeated and smooth commands under inherited transforms',async()=>{
  const profile=await mkdtemp(join(tmpdir(),'markkind-semantic-extractor-'));
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});
    const page=await browser.newPage();
    const data=await page.evaluate(inspectDiagramSVG,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(10,20)" color="#123456" font-size="20"><g transform="scale(.5)" fill="currentColor"><path d="m4,4h8v4l-8,0z m2,2c2,0 2,2 4,2 2,0 2,2 4,2s2,2 4,2"/><text x="4" y="30" font-weight="bold" font-style="italic">Text</text></g></g></svg>');
    assert.deepEqual(data.shapes[0].endpoints,[[12,22],[16,22],[16,24],[12,24],[13,23],[15,24],[17,25],[19,26]]);
    assert.deepEqual(data.shapes[0].commands.at(-1),{op:'C',v:[16,10,16,12,18,12]});
    assert.equal(data.shapes[0].fill,'#123456');assert.equal(data.shapes[0].ancestors.length,2);
    assert.equal(data.texts[0].color,'#123456');assert.equal(data.texts[0].weight,'bold');assert.equal(data.texts[0].fontStyle,'italic');
    assert.equal(data.texts[0].x,12);assert.equal(data.texts[0].y,35);assert.ok(data.texts[0].box.w>10&&data.texts[0].box.w<40);
    const inline=await page.evaluate(inspectDiagramSVG,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"><text text-anchor="middle"><tspan x="60" y="30">One </tspan><tspan font-weight="bold">two</tspan><tspan x="60" y="55">Next&#160;line</tspan></text></svg>');
    assert.deepEqual(inline.texts.map(t=>t.text),['One two','Next line']);assert.equal(inline.texts[0].labelText,'One two Next line');
    assert.equal(inline.texts[0].runs[1].weight,'bold');assert.equal(inline.texts[1].rawText,'Next\u00a0line');
    assert.equal(inline.texts[0].box.x,60-inline.texts[0].w/2);assert.ok(inline.texts[0].box.y+inline.texts[0].box.h<inline.texts[1].box.y);
  }finally{await browser?.close();await rm(profile,{recursive:true,force:true});}
});

const kanbanCase=safeSyntax.find(c=>c.id==='kanban-shape-delimiters');
const kanbanGeometry=()=>({viewBox:[0,0,240,500],texts:[label('Shapes',100,22,1),...kanbanCase.columns[0].cards.map((s,i)=>label(s,90,60+i*45,i+2))],shapes:[rect(0,0,200,460,1),...kanbanCase.columns[0].cards.map((s,i)=>rect(10,35+i*45,180,40,i+2))]});
test('Kanban syntax checks every exact card in its authored column',()=>assert.equal(semanticVerdict(kanbanCase,kanbanGeometry()).length,9));
for(const [name,mutate] of [
  ['delimiter residue',g=>{g.texts.at(-1).text='Other-';}],
  ['wrong column',g=>{g.texts[1]=label('bare',290,60,2);g.shapes[1].box.x=210;}],
  ['missing card',g=>g.shapes.pop()],
  ['wrong card shape',g=>{g.shapes[3].tag='ellipse';}],
  ['wrong order',g=>{[g.texts[1].text,g.texts[2].text]=[g.texts[2].text,g.texts[1].text];}]
])test('Kanban syntax rejects '+name,()=>{const g=kanbanGeometry();mutate(g);assert.throws(()=>semanticVerdict(kanbanCase,g));});

const treeCase={family:'treeView',labels:['Root','Child','Description'],treeNodes:[{name:'Root',parent:null,icon:'folder'},{name:'Child',parent:'Root',icon:'file',description:'Description',highlight:true}]};
const treeGeometry=()=>({viewBox:[0,0,300,110],texts:[label('Root',38,25,1),label('Child',53,60,2),label('Description',180,60,2)],shapes:[
  {...path([[20,15],[30,15],[30,25]],true),parent:1,box:{x:20,y:15,w:10,h:10}},
  {...path([[35,50],[45,50],[45,60]],true),parent:2,box:{x:35,y:50,w:10,h:10},commands:[{op:'M',v:[35,50]},{op:'L',v:[45,60]},{op:'Z',v:[]},{op:'M',v:[38,52]},{op:'Z',v:[]}]},
  {tag:'line',points:[[20,60],[30,60]],group:0},
  {tag:'line',points:[[20,35],[20,60.5]],group:0},
  rect(30,45,250,25,2)
]});
test('Tree syntax checks its own rows, icons, parent connectors, annotation and highlight',()=>assert.equal(semanticVerdict(treeCase,treeGeometry()).length,3));
for(const [name,mutate] of [
  ['wrong label',g=>{g.texts[1].text='Wrong';}],
  ['missing icon',g=>g.shapes.splice(1,1)],
  ['wrong icon',g=>{g.shapes[1].commands=g.shapes[0].commands;}],
  ['wrong parent',g=>{g.texts[1].x=38;}],
  ['missing connector',g=>g.shapes.splice(2,1)],
  ['detached trunk',g=>{g.shapes[3].points[1][1]=40;}],
  ['annotation on another node',g=>{g.texts[2].group=1;}],
  ['missing highlight',g=>g.shapes.pop()]
])test('Tree syntax rejects '+name,()=>{const g=treeGeometry();mutate(g);assert.throws(()=>semanticVerdict(treeCase,g));});

test('architecture checks source-labelled services, pinned artwork, ownership and directed connectors',async t=>{
  const profile=await mkdtemp(join(tmpdir(),'markkind-architecture-control-'));let browser;
  const art=name=>architectureIconSVG(name).replace(/^<svg[^>]*>|<\/svg>$/g,'');
  const fixture={family:'architecture',labels:['Server','Store','Group'],services:[{id:'a',label:'Server',icon:'server',group:'g'},{id:'b',label:'Store',icon:'database',group:'g'}],groups:[{id:'g',label:'Group',icon:'cloud'}],architectureEdges:[{from:'a',fromSide:'R',to:'b',toSide:'L',arrowheads:['end']}]};
  try{
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});const page=await browser.newPage();
    const data=await page.evaluate(inspectDiagramSVG,`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 220" font-size="16"><g><path d="M100,90L160,90" fill="none" stroke="#333333"/><polygon points="162,90 148,83 148,97" fill="#333333"/></g><g transform="translate(20,50)"><g><text x="40" y="94.48" text-anchor="middle">Server</text></g>${art('server')}</g><g transform="translate(160,50)"><g><text x="40" y="94.48" text-anchor="middle">Store</text></g>${art('database')}</g><g><rect x="5" y="5" width="250" height="200" fill="none" stroke="#555555" stroke-dasharray="4 4"/>${art('cloud').replace('<g ','<g transform="translate(20,15) scale(.38)" ')}<g><text x="60" y="35">Group</text></g></g></svg>`);
    assert.equal(semanticVerdict(fixture,data).length,5);
    for(const [name,mutate] of [
      ['wrong service label',g=>{g.texts[0].text='Wrong';}],
      ['missing icon primitive',g=>{g.shapes.splice(g.shapes.findIndex(s=>s.tag==='circle'),1);}],
      ['changed icon artwork',g=>{g.shapes.find(s=>s.tag==='path'&&s.a.d.startsWith('m56.25')).a.d='M0,0L10,10';}],
      ['detached icon primitive',g=>{g.shapes.find(s=>s.tag==='circle').matrix[4]+=10;}],
      ['wrong group ownership',g=>{g.shapes.find(s=>s.a['stroke-dasharray']).box.w=130;}],
      ['missing connector',g=>g.shapes.splice(0,1)],
      ['wrong endpoint',g=>{g.shapes[0].endpoints[1][1]+=20;}],
      ['missing arrowhead',g=>g.shapes.splice(1,1)],
      ['reversed arrowhead',g=>{g.shapes[1].points=[[158,90],[172,83],[172,97]];}]
    ])await t.test('rejects '+name,()=>{const g=structuredClone(data);mutate(g);assert.throws(()=>semanticVerdict(fixture,g));});
  }finally{await browser?.close();await rm(profile,{recursive:true,force:true});}
});

test('pinned icon pixel check rejects removed, shifted, recolored and substituted artwork',()=>{
  const raster=(kind,channels)=>Uint8Array.from({length:32*32*channels},(_,i)=>{
    const pixel=Math.floor(i/channels),x=pixel%32,y=Math.floor(pixel/32),white=kind==='original'?x>=12&&x<=16&&y>=8&&y<=24:kind==='other'?y>=12&&y<=16&&x>=8&&x<=24:kind==='shifted'?x>=20&&x<=24&&y>=8&&y<=24:false;
    return i%channels===3?255:white?255:kind==='recolored'?[191,126,8][i%channels]:[8,126,191][i%channels];
  });
  const expected=raster('original',4);iconPixelVerdict(expected,raster('original',3),32,32);
  const subpixel=(channels)=>raster('original',channels).map((v,i)=>i%channels<3&&v===255?Math.round([8,126,191][i%channels]+(255-[8,126,191][i%channels])*.3):v);
  iconPixelVerdict(subpixel(4),subpixel(3),32,32);
  const antialiased=raster('original',3).map((v,i)=>{
    const p=Math.floor(i/3),x=p%32,y=Math.floor(p/32);
    return (x===11||x===17)&&y>=8&&y<=24?Math.round([8,126,191][i%3]+(255-[8,126,191][i%3])*.3):v;
  });
  iconPixelVerdict(expected,antialiased,32,32);
  assert.throws(()=>iconPixelVerdict(subpixel(4),raster('blank',3),32,32));
  for(const kind of ['blank','other','shifted','recolored'])assert.throws(()=>iconPixelVerdict(expected,raster(kind,3),32,32));
  iconPixelVerdict(raster('blank',4),raster('blank',3),32,32);
  assert.throws(()=>iconPixelVerdict(raster('blank',4),raster('original',3),32,32));
});

for(const direction of ['TB','BT','LR','RL'])for(const placement of ['left','right']){
  const fixture={family:'state',labels:['Target','Note'],noteDirection:direction,noteStatements:[{target:'Target',text:'Note',placement}]};
  const horizontal=['LR','RL'].includes(direction),before=(placement==='left')!==['RL','BT'].includes(direction);
  const positions=horizontal?[[30,80],[230,80]]:[[100,30],[100,180]],a=positions[before?1:0],b=positions[before?0:1];
  const edge=horizontal?[[110,105],[230,105]]:[[140,80],[140,180]];
  if(['BT','RL'].includes(direction))edge.reverse();
  const geometry=()=>({viewBox:[0,0,340,240],texts:[label('Target',a[0]+40,a[1]+30,1),label('Note',b[0]+40,b[1]+30,2)],shapes:[rect(...a,80,50,1),rect(...b,80,50,2),{...path(structuredClone(edge)),a:{'stroke-dasharray':'5'}}]});
  test('state '+direction+' '+placement+' note follows flow with its own target connector',()=>{
    assert.equal(semanticVerdict(fixture,geometry()).length,2);
    for(const mutate of [g=>g.shapes.pop(),g=>{g.shapes[2].endpoints[0]=g.shapes[2].endpoints[0].map(v=>v+400);},g=>{g.shapes[2].a['stroke-dasharray']='none';},g=>{[g.texts[0].text,g.texts[1].text]=[g.texts[1].text,g.texts[0].text];}]){
      const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));
    }
  });
}

test('unlabelled state pseudo-nodes are identified by kind and authored connections, not invented labels',()=>{
  const fixture={family:'state',labels:['A'],pseudoStates:[['fork','fork','angle']],relations:[['fork','A']]};
  const geometry=()=>({viewBox:[0,0,200,100],texts:[label('A',150,48,2)],shapes:[rect(10,40,70,10,1),rect(120,20,60,50,2),path([[80,45],[112,45]]),path([[120,45],[112,49],[112,41]],true)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,1);
  for(const mutate of [g=>g.shapes.splice(0,1),g=>{g.shapes[0].tag='ellipse';},g=>g.shapes.splice(2,1),g=>{g.shapes[2].endpoints[0]=[85,45];},g=>{g.shapes[3].endpoints=[[120,45],[128,49],[128,41]];}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('treemap hierarchy, padded sibling areas and complete value key reject loss and misassignment',()=>{
  const key=[{kind:'section',depth:0,label:'Root',value:3},{kind:'leaf',depth:1,label:'Large',value:2},{kind:'leaf',depth:1,label:'Small',value:1}],fixture={family:'treemap',labels:['Root','Large','Small'],keyRows:key};
  const geometry=()=>({viewBox:[0,0,820,420],key:structuredClone(key),texts:[label('Root',50,30,1),label('Large',270,230,2),label('Small',665,230,3)],shapes:[rect(10,10,800,400,1),rect(20,45,510,350,2),rect(540,45,250,350,3)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,3);
  for(const mutate of [g=>g.shapes.pop(),g=>{g.shapes[1].box.w=420;},g=>{g.shapes[2].box.x=900;},g=>{g.texts[1].text='Wrong';},g=>g.key.pop(),g=>{g.key[1].value=2000;},g=>{g.key[2].depth=0;},g=>g.texts.push(label('9',270,250,2))]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('treemap key presentation inserts hostile labels only as selectable text',async()=>{
  const built=await build({entryPoints:['src/treemap-key.ts'],bundle:true,write:false,format:'iife',globalName:'TreemapKey'});
  const profile=await mkdtemp(join(tmpdir(),'markkind-treemap-key-control-'));let browser;
  const rows=[{kind:'section',depth:0,label:'Root',value:2},{kind:'leaf',depth:1,label:'<img src="https://example.invalid" onerror="alert(1)">',value:0},{kind:'leaf',depth:1,label:'海港 مرحبا',value:2}];
  try{
    browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:true,pipe:true,userDataDir:profile});const page=await browser.newPage();await page.addScriptTag({content:built.outputFiles[0].text});
    const result=await page.evaluate(rows=>{
      const table=TreemapKey.treemapKeyTable(rows);document.body.append(table);
      const range=document.createRange();range.selectNodeContents(table.tBodies[0].rows[1].cells[0]);getSelection().removeAllRanges();getSelection().addRange(range);
      return {caption:table.caption.textContent,labels:[...table.tBodies[0].rows].map(r=>r.cells[0].textContent),values:[...table.tBodies[0].rows].map(r=>r.cells[1].textContent),indents:[...table.tBodies[0].rows].map(r=>r.cells[0].style.paddingInlineStart),selection:getSelection().toString(),active:table.querySelectorAll('img,script,iframe,a,svg,style,link,[onclick],[onerror]').length};
    },rows);
    assert.equal(result.caption,'Treemap values');assert.deepEqual(result.labels,rows.map(r=>r.label));assert.deepEqual(result.values,['2','0','2']);
    assert.deepEqual(result.indents,['0.8rem','2.05rem','2.05rem']);assert.equal(result.selection,rows[1].label);assert.equal(result.active,0);
  }finally{await browser?.close();await rm(profile,{recursive:true,force:true});}
});

test('GitGraph verifies branch order, glyphs and required cherry-pick source ancestry',()=>{
  const fixture={family:'gitGraph',labels:['A','B','C','main','hotfix','feature'],direction:'LR',branches:[{name:'main',order:0},{name:'hotfix',order:1},{name:'feature',order:2}],commits:[{id:'A',branch:'main',type:'NORMAL',parents:[]},{id:'B',branch:'feature',type:'HIGHLIGHT',parents:['A']},{id:'C',branch:'main',type:'REVERSE',parents:['A']}],cherryPicks:[{source:'B',branch:'hotfix',tags:[]}]};
  const circle=(x,y,size,group)=>({...rect(x-size/2,y-size/2,size,size,group),tag:'circle',a:{}});
  const positions=[[40,40],[100,140],[160,40],[220,90]];
  const geometry=()=>({viewBox:[-90,0,400,200],texts:[label('A',40,65,11),label('B',100,165,12),label('C',160,65,13),...['main','hotfix','feature'].map((n,i)=>({...label(n,-45,40+i*50,100+i),ancestors:[100+i]}))],shapes:[
    ...[40,90,140].map((y,i)=>({tag:'line',group:100+i,points:[[0,y],[300,y]],a:{'stroke-dasharray':'2'}})),
    circle(40,40,20,1),rect(90,130,20,20,2),rect(94,134,12,12,2),circle(160,40,20,3),{...path([[155,35],[165,45],[155,45],[165,35]]),group:3,commands:[{op:'M'},{op:'L'},{op:'M'},{op:'L'}],strokeWidth:3},
    circle(220,90,20,4),circle(217,92,5.5,4),circle(223,92,5.5,4),{tag:'line',group:4},{tag:'line',group:4},
    ...[[0,1],[0,2],[2,3],[1,3]].map(([a,b])=>({...path([positions[a],positions[b]].map(p=>[...p])),strokeWidth:8}))
  ]});
  assert.equal(semanticVerdict(fixture,geometry()).length,4);
  for(const mutate of [g=>g.shapes.pop(),g=>{g.shapes.at(-1).endpoints[0]=[160,40];},g=>g.shapes.splice(5,1),g=>g.shapes.splice(7,1),g=>g.shapes.splice(9,1),g=>{g.shapes[8].box.y=130;},g=>{g.shapes[1].points[0][1]=150;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

for(const macro of ['RelIndex','BiRel','Rel_Back'])test('C4 '+macro+' checks numbering, metadata ownership and the correct attached arrow ends',()=>{
  const start=macro!=='RelIndex',end=macro!=='Rel_Back';
  const fixture={family:'c4',header:'C4Dynamic',labels:['Alpha','Beta','calls'],c4Elements:[{macro:'System',alias:'a',label:'Alpha',technology:'SQL'},{macro:'System',alias:'b',label:'Beta'}],relations:[{from:'a',to:'b',label:'calls',macro,index:9}]};
  const geometry=()=>({viewBox:[0,0,230,100],texts:[label('Alpha',40,28,1),label('SQL',40,48,1),label('Beta',180,28,2),label('1: calls',110,65,3)],shapes:[rect(10,10,60,50,1),rect(150,10,60,50,2),{...path([[start?80:70,35],[end?140:150,35]]),group:3},...(start?[{...path([[70,35],[80,30],[80,40]],true),group:3}]:[]),...(end?[{...path([[150,35],[140,30],[140,40]],true),group:3}]:[])]});
  assert.equal(semanticVerdict(fixture,geometry()).length,2+Number(start)+Number(end));
  for(const mutate of [g=>g.shapes.pop(),g=>{g.shapes[2].endpoints[0][0]+=15;},g=>{g.shapes.at(-1).endpoints[0][0]-=20;},g=>{g.texts[3].text='9: calls';},g=>{g.texts[3].group=1;},g=>{g.texts[1].x=180;g.texts[1].box.x=170;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('C4 attaches to the visible cylinder cap, not its endpoint-only path bounds',()=>{
  const fixture={family:'c4',labels:['Alpha','Beta','calls'],c4Elements:[{macro:'System',alias:'a',label:'Alpha'},{macro:'SystemDb',alias:'b',label:'Beta'}],relations:[{from:'a',to:'b',label:'calls',macro:'Rel'}]};
  const geometry=()=>({viewBox:[0,0,300,120],texts:[label('Alpha',80,65,1),label('Beta',220,60,2),label('calls',150,10,3)],shapes:[rect(40,40,80,40,1),{...path([[180,30],[260,30],[260,90],[180,90]],true),box:{x:180,y:20,w:80,h:80},group:2,commands:[{op:'M',v:[180,30]},{op:'A',v:[40,10,0,0,1,260,30]},{op:'L',v:[260,90]},{op:'A',v:[40,10,0,0,1,180,90]},{op:'Z',v:[]}]},{...path([[180,30],[260,30]]),group:2,commands:[{op:'M',v:[180,30]},{op:'A',v:[40,10,0,0,0,260,30]}]},{...path([[80,40],[80,0],[220,0],[220,10]]),group:3},{...path([[220,20],[215,10],[225,10]],true),group:3}]});
  assert.equal(semanticVerdict(fixture,geometry()).length,3);
  for(const mutate of [g=>{g.shapes[4].endpoints[0][1]=30;},g=>{g.shapes[4].endpoints[0][0]=180;},g=>g.shapes.splice(2,1),g=>{g.shapes[1].commands[1].v[1]=40;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('Agentflow uses effective crossed direction with exact sequence, failure and reference connections',()=>{
  const names=['Outside','A','B','C','D'],ids=['outside','a','b','c','d'];
  const fixture={family:'agentflow',labels:['Work',...names],defaultDirection:'TB',flows:[{id:'work',title:'Work',direction:'LR',effectiveDirection:'TB',members:ids.slice(1)}],agentNodes:ids.map((id,i)=>({id,label:names[i],shape:'rounded'})),agentEdges:[{from:'outside',to:'a',semantic:'sequence'},{from:'a',to:'b',semantic:'sequence'},{from:'b',to:'c',semantic:'failure'},{from:'c',to:'d',semantic:'reference'}]};
  const geometry=()=>({viewBox:[0,0,240,530],texts:[label('Work',55,100,0),...names.map((n,i)=>label(n,100,i?155+(i-1)*100:35,i+1))],shapes:[rect(20,80,160,440,0),...names.map((_,i)=>({...rect(80,i?130+(i-1)*100:10,40,40,i+1),a:{rx:'5'}})),{...path([[100,50],[100,123]]),group:20},{...path([[100,130],[96,122],[104,122]],true),group:20},{...path([[100,170],[100,223]]),group:20},{...path([[100,230],[96,222],[104,222]],true),group:20},{...path([[100,270],[100,323.5]]),group:20},{...path([[95.5,319],[104.5,328],[95.5,328],[104.5,319]]),group:20,strokeWidth:2,commands:[{op:'M'},{op:'L'},{op:'M'},{op:'L'}]},{...path([[100,370],[100,430]]),group:20,a:{'stroke-dasharray':'2'}}]});
  assert.equal(semanticVerdict(fixture,geometry()).length,9);
  for(const mutate of [g=>{g.shapes[2].a.rx='0';},g=>{g.shapes[6].endpoints[0][0]+=30;},g=>g.shapes.splice(7,1),g=>{g.shapes[9].endpoints[0][1]-=15;},g=>g.shapes.splice(11,1),g=>{g.shapes[11].endpoints[0][0]-=2;},g=>{g.shapes[12].a['stroke-dasharray']='0';},g=>{g.shapes[0].box.y=0;g.shapes[0].box.h=520;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
  assert.throws(()=>semanticVerdict({...fixture,flows:[{...fixture.flows[0],effectiveDirection:'LR'}]},geometry()));
  const crossed=geometry();crossed.texts[0]=label('Work',100,100,0);assert.throws(()=>semanticVerdict(fixture,crossed),/connector crosses flow title/);
});

test('Agentflow collapsed cards hide members, redirect incoming edges and keep their ellipsis',()=>{
  const fixture={family:'agentflow',labels:['Outside','Hidden'],flows:[{id:'hidden',title:'Hidden',view:'collapsed',members:['inside','next']}],agentNodes:[{id:'outside',label:'Outside',shape:'rounded'},{id:'inside',label:'Inside',shape:'rounded'},{id:'next',label:'Next',shape:'rounded'}],agentEdges:[{from:'outside',to:'inside',semantic:'sequence'},{from:'inside',to:'next',semantic:'sequence'}]};
  const geometry=()=>({viewBox:[0,0,140,230],texts:[label('Outside',60,45,1),label('Hidden',60,163,2)],shapes:[{...rect(20,20,80,40,1),a:{rx:'5'}},{...rect(20,140,80,70,2),a:{rx:'10'}},...[50,60,70].map(x=>({tag:'circle',group:2,box:{x:x-2.5,y:187.5,w:5,h:5},a:{}})),{tag:'line',group:2,a:{'stroke-dasharray':'3, 3'}},{...path([[60,60],[60,133]]),group:20},{...path([[60,140],[56,132],[64,132]],true),group:20}]});
  assert.equal(semanticVerdict(fixture,geometry()).length,5);
  for(const mutate of [g=>g.texts.push(label('Inside',60,180,2)),g=>g.shapes.splice(2,1),g=>{g.shapes[7].endpoints[0][1]=180;},g=>g.shapes.splice(5,1)]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('Block grid keeps one-cell spaces across rows and the unlabelled composite owner',()=>{
  const fixture={family:'block',labels:['Alpha','Beta','Group','Child','Next','Anon'],columns:[{level:'root',value:4},{level:'group',value:2}],blockItems:[{id:'a',label:'Alpha',span:2},{type:'space',span:1},{id:'b',label:'Beta'},{id:'group',label:'Group',span:2,composite:true},{id:'child',label:'Child',parent:'group'},{type:'space',cells:2,parent:'group'},{id:'next',label:'Next',parent:'group'},{id:'anonymous',anonymous:true,composite:true},{id:'anon',label:'Anon',parent:'anonymous'}]};
  const geometry=()=>({viewBox:[0,0,450,320],texts:[label('Alpha',114,75,1),label('Beta',384,75,2),label('Group',114,203,3),label('Child',64,235,4),label('Next',164,273,5),label('Anon',276,246,7)],shapes:[rect(10,20,208,100,1),rect(334,20,100,100,2),rect(10,180,208,120,3),rect(18,214,92,30,4),rect(118,252,92,30,5),rect(226,210,100,60,6),rect(234,218,84,44,7)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,7);
  for(const mutate of [g=>g.shapes.splice(5,1),g=>g.shapes.push(rect(226,20,100,100,8)),g=>{g.shapes[4].box.x-=100;g.texts[4].x-=100;g.texts[4].box.x-=100;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
  assert.throws(()=>semanticVerdict({...fixture,blockItems:fixture.blockItems.filter((_,i)=>i!==1)},geometry()));
  assert.throws(()=>semanticVerdict({...fixture,blockItems:fixture.blockItems.map((v,i)=>i===5?{...v,cells:1}:v)},geometry()));
});

const flowMarkers=[
  ['-->','none','arrow',1],['---','none','none',1],['--o','none','circle',1],['--x','none','cross',1],['<-->','arrow','arrow',1],['o--o','circle','circle',1],['x--x','cross','cross',1],['o-->','circle','arrow',1],['x-->','cross','arrow',1],['<--x','arrow','cross',1],['--->','none','arrow',1],
  ['-.->','none','arrow',1,'2'],['-.-','none','none',1,'2'],['-.-o','none','circle',1,'2'],['-.-x','none','cross',1,'2'],['<-.->','arrow','arrow',1,'2'],['o-.-o','circle','circle',1,'2'],['x-.-x','cross','cross',1,'2'],['..->','none','arrow',1,'2'],
  ['==>','none','arrow',3.5],['===','none','none',3.5],['==o','none','circle',3.5],['==x','none','cross',3.5],['<==>','arrow','arrow',3.5],['o==o','circle','circle',3.5],['x==x','cross','cross',3.5],['~~~','none','none',0]
];
for(const [token,start,end,width,dash] of flowMarkers)test('Flow '+token+' verifies both marker kinds, attachment and stroke',()=>{
  const fixture={family:'flowchart',labels:['Alpha','Beta'],relations:[['Alpha','Beta']],linkTokens:[token]};
  const geometry=()=>{
    const trims={none:0,arrow:7,circle:6.6,cross:6.5},shapes=[rect(10,10,80,60,1),rect(210,10,80,60,2)];
    if(width){shapes.push({...path([[90+trims[start],40],[210-trims[end],40]]),group:3,strokeWidth:width,a:dash?{'stroke-dasharray':dash}:{}});
      for(const [type,tip,u] of [[start,90,-1],[end,210,1]]){const p=tip-trims[type]*u;
        if(type==='arrow')shapes.push({...path([[tip,40],[tip-8*u,36],[tip-8*u,44]],true),group:3});
        if(type==='circle')shapes.push({tag:'circle',box:{x:p-5.5,y:34.5,w:11,h:11},group:3,a:{}});
        if(type==='cross')shapes.push({...path([[p-4.5,35.5],[p+4.5,44.5],[p-4.5,44.5],[p+4.5,35.5]]),group:3,strokeWidth:2,commands:[{op:'M'},{op:'L'},{op:'M'},{op:'L'}]});
      }
    }
    return {viewBox:[0,0,310,100],texts:[label('Alpha',50,45,1),label('Beta',250,45,2)],shapes};
  };
  assert.doesNotThrow(()=>semanticVerdict(fixture,geometry()));
  if(width){for(const mutate of [g=>g.shapes.splice(2,1),g=>{g.shapes[2].endpoints[0][0]+=20;},g=>{g.shapes[2].strokeWidth=7;},g=>g.shapes.push({...path([[210,40],[202,36],[202,44]],true),group:3})]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}if(start!=='none'||end!=='none'){const g=geometry();g.shapes.pop();assert.throws(()=>semanticVerdict(fixture,g));}}
  else {const g=geometry();g.shapes.push({...path([[90,40],[210,40]]),group:3});assert.throws(()=>semanticVerdict(fixture,g));}
});

test('numeric XY axes are distinct and horizontal categories may run upward',()=>{
  const fixture={family:'xychart',horizontal:true,categories:[1,2],range:[-1,1],bars:[-.5,1],line:[-1,0]};
  const geometry=()=>({viewBox:[0,0,340,220],texts:[label('1',20,180,10),label('1.2',20,156,10),label('1.8',20,84,10),label('2',20,60,10),label('-1',100,20,20),label('1',300,20,20)],shapes:[{...rect(150,170,50,20,1),a:{'stroke-width':'0'}},{...rect(200,50,100,20,2),a:{'stroke-width':'0'}},path([[100,180],[200,60]])]});
  assert.equal(semanticVerdict(fixture,geometry()).length,3);
  for(const mutate of [g=>{g.texts[5].x=320;},g=>{g.texts[0].text='1.4';},g=>{g.shapes[0].box.x=200;},g=>{g.shapes[1].box.w=50;},g=>{g.shapes[2].endpoints[1][1]+=15;},g=>g.shapes.pop()]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('Sankey branching uses node throughput and every weighted connection',()=>{
  const fixture={family:'sankey',flows:[['Coal','Mix',2],['Solar','Mix',1],['Mix','Homes',3]],nodeTotals:{Coal:2,Solar:1,Mix:3,Homes:3}};
  const geometry=()=>({viewBox:[0,0,360,160],texts:[label('Coal 2',16,35,1),label('Solar 1',16,125,2),label('Mix 3',166,35,3),label('Homes 3',316,35,4)],shapes:[rect(0,20,10,60,1),rect(0,110,10,30,2),rect(150,20,10,90,3),rect(300,20,10,90,4),{...path([[10,50],[150,50]]),strokeWidth:60},{...path([[10,125],[150,95]]),strokeWidth:30},{...path([[160,65],[300,65]]),strokeWidth:90}]});
  assert.equal(semanticVerdict(fixture,geometry()).length,3);
  for(const mutate of [g=>{g.shapes[4].strokeWidth=90;},g=>{g.shapes[5].endpoints[1][1]=150;},g=>{g.texts[2].text='Mix 2';},g=>g.shapes.splice(1,1),g=>g.shapes.push(structuredClone(g.shapes[4]))]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
  const quoted={family:'sankey',flows:[['North, basin','say "hi"',2],['say "hi"','Line\nbreak',3]]};
  const q={viewBox:[0,0,360,160],texts:[label('North, basin 2',16,35,1),label('say "hi" 3',166,35,2),label('Line\u00a0break 3',316,35,3)],shapes:[rect(0,20,10,60,1),rect(150,20,10,90,2),rect(300,20,10,90,3),{...path([[10,50],[150,50]]),strokeWidth:60},{...path([[160,65],[300,65]]),strokeWidth:90}]};
  assert.equal(semanticVerdict(quoted,q).length,2);
});

test('Packet splits a wide range at row boundaries and centers single-bit labels',()=>{
  const fixture={family:'packet',packetFields:[['Version',0,7],['Flag',8,8],['Payload',9,15],['Wide body',16,63]]};
  const geometry=()=>{const texts=[],shapes=[];for(const [i,[name,first,last,row]] of [['Version',0,7,0],['Flag',8,8,0],['Payload',9,15,0],['Wide body',16,31,0],['Wide body',32,63,1]].entries()){
    const x=10+(first%32)*32,y=30+row*90,w=(last-first+1)*32-5;shapes.push(rect(x,y,w,40,i));texts.push(label(name,x+w/2,y+26,i));
    const bit=(value,at)=>({...label(String(value),at,y-5,i),box:{x:at-3,y:y-11,w:6,h:6}});
    texts.push(bit(first,first===last?x+w/2:x));if(first!==last)texts.push(bit(last,x+w));
  }return {viewBox:[0,0,1050,180],texts,shapes};};
  assert.equal(semanticVerdict(fixture,geometry()).length,5);
  for(const mutate of [g=>{g.texts.find(t=>t.text==='8').x=g.shapes[1].box.x;},g=>g.shapes.pop(),g=>{g.shapes[4].box.w/=2;},g=>{g.shapes[2].box.x+=10;},g=>{g.texts.find(t=>t.text==='32').text='33';}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
});

test('Timeline verifies section ownership, multiple events and top-down chronology',()=>{
  const fixture={family:'timeline',periods:[{label:'2024',section:'Build',events:['Keel','Hull']},{label:'2025',section:'Build',events:['Launch']},{label:'2026',section:'Operate',events:['Sail']}],direction:'LR'};
  const withBaselines=data=>{data.shapes.push(...data.shapes.map(s=>({tag:'line',group:s.group,stroke:'#eeeeee',strokeWidth:3,points:[[s.box.x,s.box.y+s.box.h],[s.box.x+s.box.w,s.box.y+s.box.h]]})));return data;};
  const geometry=()=>withBaselines({viewBox:[0,0,320,180],texts:[label('Build',100,32,1),label('Operate',255,32,2),label('2024',50,82,3),label('2025',150,82,4),label('2026',250,82,5),label('Keel',50,130,6),label('Hull',50,160,7),label('Launch',150,130,8),label('Sail',250,130,9)],shapes:[rect(10,10,180,30,1),rect(210,10,90,30,2),rect(10,60,80,30,3),rect(110,60,80,30,4),rect(210,60,80,30,5)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,3);
  const wrong={...fixture,periods:fixture.periods.map(p=>p.label==='2026'?{...p,section:'Build'}:p)};assert.throws(()=>semanticVerdict(wrong,geometry()),/wrong timeline section/);
  const reversed=geometry();[reversed.texts[5].y,reversed.texts[6].y]=[reversed.texts[6].y,reversed.texts[5].y];assert.throws(()=>semanticVerdict(fixture,reversed),/wrong period/);
  for(const change of [d=>{d.shapes=d.shapes.filter(s=>!(s.tag==='line'&&s.group===3));},d=>{d.shapes.find(s=>s.tag==='line'&&s.group===3).group=9;},d=>{d.shapes.find(s=>s.tag==='line'&&s.group===3).points[0][0]+=3;}]){const d=geometry();change(d);assert.throws(()=>semanticVerdict(fixture,d),/timeline period baseline/);}
  const td={family:'timeline',direction:'TD',periods:[{label:'2024',events:['Start']},{label:'2025',events:['Finish']}]},g=withBaselines({viewBox:[0,0,220,200],texts:[label('2024',40,50,1),label('2025',40,150,2),label('Start',180,50,3),label('Finish',180,150,4)],shapes:[rect(10,30,60,40,1),rect(10,130,60,40,2)]});
  assert.equal(semanticVerdict(td,g).length,2);g.texts[3].y=50;assert.throws(()=>semanticVerdict(td,g),/wrong period/);
});

test('Venn verifies authored set areas, intersection membership and fixed styles',()=>{
  const fixture={family:'venn',labels:['Alpha','Beta','Both','Shared'],sets:[['A','Alpha',10],['B','Beta',10]],unions:[['A,B',['A','B'],'Both',2]],textNodes:[['shared',['A','B'],'Shared']],styles:{A:{fill:'#ddeeff','stroke-width':2},shared:{color:'#223344'}}};
  const arcs=(points,group,fill='#ddeeff')=>({...path(points),group,fill,stroke:'#332211',strokeWidth:2,a:{'fill-opacity':fill==='transparent'?'0':'1'},commands:points.map((p,i)=>({op:i?'A':'M',v:i?[50,50,0,0,1,...p]:p}))});
  const geometry=()=>{const d=Math.sqrt(50**2-25**2);return {viewBox:[0,0,240,180],texts:[label('Alpha',70,100,1),label('Beta',180,100,2),label('Both',125,90,3),label('Shared',125,125,4)],shapes:[arcs([[50,100],[150,100],[50,100]],1),arcs([[100,100],[200,100],[100,100]],2),arcs([[125,100+d],[125,100-d],[125,100+d]],3,'transparent')]};};
  assert.equal(semanticVerdict(fixture,geometry()).length,2);
  for(const mutate of [g=>g.shapes.pop(),g=>{g.shapes[0].fill='red';},g=>{g.shapes[1].commands[1].v[0]=30;},g=>{g.texts[3].x=170;g.texts[3].box.x=150;},g=>{g.texts[2].x=30;g.texts[2].box.x=10;},g=>{g.texts[3].color='red';}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(fixture,g));}
  assert.throws(()=>semanticVerdict({...fixture,sets:[['A','Alpha',10],['B','Beta',20]]},geometry()),/area ratio/);
});

const mapLine=(points,group=10,a={},strokeWidth=1)=>({tag:'line',group,points,a,strokeWidth,stroke:'#333333',fill:'none',endpoints:[],commands:[]});
const mapDot=(x,y,group,r=6,fill='white')=>({...rect(x-r,y-r,r*2,r*2,group),tag:'circle',a:{r:String(r)},fill});
const mapAxes=()=>[mapLine([[0,200],[400,200]]),mapLine([[0,0],[0,200]])];
test('Wardley validates independent coordinates, flow direction, strategy, inertia and stage spans',()=>{
  const c={family:'wardley',labels:['Alpha','Beta','First','Middle','Last'],wardleyNodes:[{name:'Alpha',visibility:.5,evolution:.25,labelOffset:[0,-20],strategy:'build',inertia:true},{name:'Beta',visibility:.5,evolution:.75}],wardleyLinks:[{from:'Alpha',to:'Beta',flowDirection:'forward'}],evolutionStages:[{name:'First',boundary:.3},{name:'Middle',boundary:.7},{name:'Last'}]};
  const geometry=()=>({viewBox:[0,0,400,240],texts:[label('Alpha',100,80,1),label('Beta',300,80,2),label('First',60,220,8),label('Middle',200,220,8),label('Last',340,220,8)],shapes:[...mapAxes(),mapDot(100,100,1),mapDot(100,100,1,12,'#eee'),mapDot(300,100,2),mapLine([[140,94],[140,106]],1,{},6),mapLine([[106,100],[294,100]],3),path([[289.5,97.5],[294.5,100],[289.5,102.5]],true),mapLine([[120,0],[120,200]],8,{'stroke-dasharray':'5 5'}),mapLine([[280,0],[280,200]],8,{'stroke-dasharray':'5 5'})]});
  assert.ok(semanticVerdict(c,geometry()).length>0);
  for(const mutate of [g=>g.shapes.splice(7,1),g=>{g.shapes[7].endpoints[1][0]=284.5;},g=>{g.shapes[6].points[1][0]-=8;},g=>{g.shapes[6].a['stroke-dasharray']='6 6';},g=>{g.shapes[3].fill='#666';},g=>g.shapes.splice(5,1),g=>{g.shapes[4].box.x+=10;},g=>{g.texts[0].x+=10;},g=>{g.shapes[8].points=[[140,0],[140,200]];}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(c,g));}
});
test('Wardley pipelines retain child positions, a separate parent and the dashed join',()=>{
  const c={family:'wardley',labels:['Parent','First','Second'],wardleyNodes:[{name:'Parent',visibility:.5,evolution:.4}],pipelines:[{parent:'Parent',components:[{name:'First',evolution:.2},{name:'Second',evolution:.6}]}]};
  const geometry=()=>({viewBox:[0,0,400,240],texts:[label('Parent',160,60,1),label('First',80,80,2),label('Second',240,80,3)],shapes:[...mapAxes(),rect(155.2,81.6,9.6,9.6,1),mapDot(80,100,2),mapDot(240,100,3),{...rect(65,88,190,24,4),fill:'none'},mapLine([[80,100],[240,100]],5,{'stroke-dasharray':'4 4'})]});
  assert.ok(semanticVerdict(c,geometry()).length>0);
  for(const mutate of [g=>g.shapes.pop(),g=>g.shapes.splice(5,1),g=>{g.shapes[2].box.y+=30;},g=>{g.shapes[3].box.x+=30;}]){const g=geometry();mutate(g);assert.throws(()=>semanticVerdict(c,g));}
});

// Class ends follow class.md: relation = [relationType] lineType [relationType]; the first type sits at the first class.
const ceClassMarker=(kind,tip,u,group)=>{
  const p=(d,across=0)=>[tip[0]+across,tip[1]+u*d];
  if(kind==='lollipop'){const o=p(6.75);return {back:p(12.75),shape:{tag:'circle',group,box:{x:o[0]-5.5,y:o[1]-5.5,w:11,h:11},fill:'#ececff',a:{},points:[],endpoints:[],commands:[]}};}
  const diamond=[p(0),p(8.25,5.5),p(16.5),p(8.25,-5.5)],outline={extension:[p(0),p(16.5,5.5),p(16.5,-5.5)],composition:diamond,aggregation:diamond,dependency:[p(0),p(8.5,5.5),p(3.5),p(8.5,-5.5)]}[kind];
  return {back:kind==='dependency'?p(3.5):p(16.5),shape:{...path(outline,true),group,fill:['extension','aggregation'].includes(kind)?'none':'#333333'}};
};
const ceClassGeometry=(want,{line='solid',mult}={})=>{
  const iface=want.map(k=>k==='lollipop'),texts=[label('From',150,iface[0]?66:45,1),label('To',150,iface[1]?186:205,2),label('rel',150,126,9)],shapes=[];
  if(!iface[0])shapes.push(rect(100,10,100,60,1));
  if(!iface[1])shapes.push(rect(100,170,100,60,2));
  const a=want[0]&&ceClassMarker(want[0],[150,70.75],1,3),b=want[1]&&ceClassMarker(want[1],[150,169.25],-1,3);
  shapes.push({...path([a?a.back:[150,70],b?b.back:[150,170]]),a:line==='dotted'?{'stroke-dasharray':'3'}:{}});
  for(const m of [a,b])if(m)shapes.push(m.shape);
  if(mult)texts.push(label(mult[0],172,92,7),label(mult[1],172,160,8));
  return {viewBox:[0,0,300,240],texts,shapes};
};
const ceWant=(kind,end)=>[['source','both'].includes(end)?kind:null,['target','both'].includes(end)?kind:null];
const ceRejects=(fixture,geometry,pattern)=>assert.throws(()=>semanticVerdict(fixture,geometry),pattern??assert.AssertionError);
for(const kind of ['extension','composition','aggregation','dependency','lollipop'])for(const end of ['source','target'])for(const line of kind==='lollipop'?['solid']:['solid','dotted'])
  test(`Class ${kind} on the ${end} class (${line}) checks kind, side, attachment, line and label`,()=>{
    const fixture={family:'class',relations:[['From','To',kind,end,line,'rel']]},want=ceWant(kind,end),geometry=()=>ceClassGeometry(want,{line});
    assert.equal(semanticVerdict(fixture,geometry()).length,2);
    ceRejects(fixture,ceClassGeometry(ceWant(kind,end==='source'?'target':'source'),{line}),/class relation|No containing shape/);
    ceRejects(fixture,ceClassGeometry(want,{line:line==='solid'?'dotted':'solid'}),/line style/);
    const marker=g=>g.shapes.at(-1),far=m=>m.endpoints.reduce((f,q)=>Math.hypot(q[0]-m.endpoints[0][0],q[1]-m.endpoints[0][1])>Math.hypot(f[0]-m.endpoints[0][0],f[1]-m.endpoints[0][1])?q:f);
    for(const mutate of [
      g=>g.shapes.splice(g.shapes.findIndex(s=>s.tag==='path'&&s.commands.at(-1)?.op!=='Z'),1),
      g=>g.shapes.pop(),
      g=>{const m=marker(g);m.endpoints=m.endpoints.map(([x,y])=>[x+30,y]);if(m.box)m.box={...m.box,x:m.box.x+30};},
      g=>{const t=g.texts[2];t.x+=130;t.box={...t.box,x:t.box.x+130};},
      ...(kind==='lollipop'?[]:[g=>{const m=marker(g);m.fill=m.fill==='none'?'#333333':'none';},g=>{const m=marker(g),tip=m.endpoints[0],f=far(m);m.endpoints=m.endpoints.map(([x,y])=>[tip[0]+f[0]-x,tip[1]+f[1]-y]);}])
    ]){const g=geometry();mutate(g);ceRejects(fixture,g);}
  });
for(const line of ['solid','dotted'])test('Unmarked class '+line+' relation rejects added markers and the other line style',()=>{
  const fixture={family:'class',relations:[['From','To',null,null,line,'rel']]};
  assert.equal(semanticVerdict(fixture,ceClassGeometry([null,null],{line})).length,1);
  for(const want of [['extension',null],[null,'dependency']])ceRejects(fixture,ceClassGeometry(want,{line}));
  ceRejects(fixture,ceClassGeometry([null,null],{line:line==='solid'?'dotted':'solid'}),/line style/);
});
for(const kinds of [['extension','extension'],['composition','aggregation'],['dependency','dependency']])test('Two-ended class relation '+kinds.join('/')+' checks each end independently',()=>{
  const line=kinds[0]==='dependency'?'dotted':'solid',fixture={family:'class',relations:[['From','To',kinds,'both',line,'rel']]};
  assert.equal(semanticVerdict(fixture,ceClassGeometry(kinds,{line})).length,3);
  for(const want of [[kinds[0],null],[null,kinds[1]],kinds[0]===kinds[1]?[null,null]:[kinds[1],kinds[0]]])ceRejects(fixture,ceClassGeometry(want,{line}));
});
test('Class multiplicities stay at their authored ends',()=>{
  const fixture={family:'class',relations:[['From','To','composition','source','solid','rel','1','many']]};
  assert.equal(semanticVerdict(fixture,ceClassGeometry(['composition',null],{mult:['1','many']})).length,2);
  ceRejects(fixture,ceClassGeometry(['composition',null],{mult:['many','1']}),/Multiplicity/);
});
test('Class direction orders the first-written class before the second',()=>{
  const fixture=d=>({family:'class',direction:d,relations:[['From','To','extension','source','solid','rel']]});
  assert.equal(semanticVerdict(fixture('TB'),ceClassGeometry(['extension',null])).length,2);
  for(const d of ['BT','LR','RL'])ceRejects(fixture(d),ceClassGeometry(['extension',null]),/direction/);
});
test('Class labels, generics, members, annotations and bare references keep their owners',()=>{
  const fixture={family:'class',classes:[{id:'Box',generic:'String',annotation:'service',members:['+List~String~ names','+get() String']},{id:'Named',label:'Visible'}],absent:['Ghost']};
  const geometry=()=>({viewBox:[0,0,400,200],texts:[label('«service»',110,30,1),label('Box<String>',110,50,1),label('+List<String> names',80,90,1),label('+get() : String',80,130,1),label('Visible',290,50,2)],shapes:[rect(10,10,200,150,1),rect(230,10,120,80,2)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,2);
  for(const [pattern,mutate] of [
    [/wrong owner/,g=>{g.texts[3].x=290;g.texts[3].y=70;}],
    [/wrong owner/,g=>{g.texts[2].text='+List<String> name';}],
    [/annotation/,g=>{g.texts[0].y=70;}],
    [/annotation/,g=>{g.texts[0].text='service';}],
    [/Missing label/,g=>{g.texts[1].text='Box';}],
    [/drawn instead of its label/,g=>g.texts.push(label('Named',290,75,2))],
    [/Unexpected syntax-only label Ghost/,g=>g.texts.push(label('Ghost',300,180,3))]
  ]){const g=geometry();mutate(g);ceRejects(fixture,g,pattern);}
});
test('Class namespaces nest and own classes and labels; notes are attached or floating',()=>{
  const fixture={family:'class',namespaces:[{name:'Outer',label:'Outer label',classes:['A'],children:[{name:'Inner',classes:['B']}]}],noteStatements:[{target:'A',text:'Attached note'},{target:null,text:'Floating note'}]};
  const geometry=()=>({viewBox:[0,0,600,300],texts:[label('Outer label',160,30,1),label('Inner',70,60,2),label('B',70,100,3),label('A',230,215,4),label('Attached note',210,122,5),label('Floating note',470,122,6)],shapes:[rect(10,10,300,270,1),rect(20,40,100,120,2),rect(30,70,80,60,3),rect(200,180,60,60,4),rect(150,100,120,30,5),rect(400,100,140,30,6),{...path([[210,130],[230,180]]),group:7}]});
  assert.equal(semanticVerdict(fixture,geometry()).length,5);
  for(const [pattern,mutate] of [
    [/does not enclose|Nested namespace/,g=>{g.shapes[1].box={x:20,y:40,w:60,h:50};}],
    [/wrong namespace|does not enclose/,g=>{g.shapes[1].box={x:20,y:40,w:260,h:220};}],
    [/Namespace label/,g=>{g.texts[0].x=500;g.texts[0].box={...g.texts[0].box,x:480};}],
    [/not attached/,g=>{g.shapes[6].endpoints[1]=[250,270];}],
    [/not attached/,g=>{g.shapes[6].endpoints[1]=[70,130];}],
    [/not attached/,g=>g.shapes.splice(6,1)],
    [/Floating class note is connected/,g=>g.shapes.push({...path([[470,130],[260,200]]),group:8})]
  ]){const g=geometry();mutate(g);ceRejects(fixture,g,pattern);}
});
test('Class and ER verdicts refuse aliases without an independent contract',()=>{
  for(const family of ['class','er'])assert.throws(()=>semanticVerdict({family,id:'alias'},{viewBox:[0,0,10,10],texts:[],shapes:[]}),/no independent semantic contract/);
});
// ER ends follow er.md: each cardinality sits at its own entity; -- and to are solid, the rest dashed.
const ceErSub=(segments,group)=>({tag:'path',group,parent:10,fill:'none',stroke:'#333333',strokeWidth:1,a:{},points:[],commands:segments.flat(),endpoints:segments.flat().map(c=>c.v.slice(-2))});
const ceErEnd=(kind,y0,u,group)=>{
  const bar=d=>[{op:'M',v:[141,y0+u*d]},{op:'L',v:[159,y0+u*d]}],crow=[[{op:'M',v:[141,y0]},{op:'Q',v:[141,y0+9*u,150,y0+18*u]}],[{op:'M',v:[159,y0]},{op:'Q',v:[159,y0+9*u,150,y0+18*u]}]];
  const circle=d=>({tag:'circle',group,parent:10,fill:'#ffffff',a:{},points:[],endpoints:[],commands:[],box:{x:144,y:y0+u*d-6,w:12,h:12}});
  return {onlyOne:()=>[ceErSub([bar(9),bar(15)],group)],zeroOrOne:()=>[ceErSub([bar(9)],group),circle(21)],oneOrMore:()=>[ceErSub([...crow,bar(24)],group)],zeroOrMore:()=>[ceErSub(crow,group),circle(30)],
    // er.md: `u` is the parent end; the pinned renderer draws no mark there.
    parent:()=>[]}[kind]();
};
const ceErGeometry=(fromCard,toCard,{line='identifying'}={})=>({viewBox:[0,0,300,230],texts:[label('TOP',150,40,1),label('BOT',150,190,2),label('rel',150,116,11)],shapes:[rect(100,10,100,50,1),rect(100,160,100,50,2),{...path([[150,60],[150,160]]),group:10,parent:9,a:line==='nonIdentifying'?{'stroke-dasharray':'8,8'}:{}},...ceErEnd(fromCard,60,1,12),...ceErEnd(toCard,160,-1,13)]});
const ceCards=['onlyOne','zeroOrOne','oneOrMore','zeroOrMore','parent'];
// The lexer accepts `u` only before a line, so a parent end is always the first entity.
for(const card of ceCards)for(const side of card==='parent'?['from']:['from','to'])test(`ER ${card} at the ${side} entity is attached to that entity and its line`,()=>{
  const [f,t]=side==='from'?[card,'zeroOrMore']:['onlyOne',card],line=side==='from'?'identifying':'nonIdentifying',fixture={family:'er',relationships:[['TOP','BOT',f,t,line,'rel']]};
  assert.equal(semanticVerdict(fixture,ceErGeometry(f,t,{line})).length,1+[f,t].filter(k=>k!=='parent').length);
  if(f!==t)ceRejects(fixture,ceErGeometry(t,f,{line}),/ardinality/);
  for(const other of ceCards)if(other!==card)ceRejects(fixture,side==='from'?ceErGeometry(other,t,{line}):ceErGeometry(f,other,{line}),/ardinality/);
  ceRejects(fixture,ceErGeometry(f,t,{line:line==='identifying'?'nonIdentifying':'identifying'}),/line style/);
  const group=side==='from'?12:13,y=side==='from'?93:127;
  for(const mutate of [
    ...(card==='parent'?[]:[g=>{for(const s of g.shapes.filter(s=>s.group===group)){s.endpoints=s.endpoints.map(([x,y])=>[x+40,y]);if(s.box)s.box={...s.box,x:s.box.x+40};}},
      g=>{g.shapes.splice(g.shapes.findLastIndex(s=>s.group===group),1);}]),
    g=>{g.shapes.push(ceErSub([[{op:'M',v:[141,y]},{op:'L',v:[159,y]}]],group));},
    g=>{const t=g.texts[2];t.x+=120;t.box={...t.box,x:t.box.x+120};},
    g=>{g.shapes.splice(2,1);}
  ]){const g=ceErGeometry(f,t,{line});mutate(g);ceRejects(fixture,g);}
});
test('ER aliases replace names and attributes keep type, name, keys, comment and owner',()=>{
  const fixture={family:'er',entities:[{name:'CUSTOMER',alias:'Client'},{name:'Other'}],attributes:[{entity:'CUSTOMER',type:'string?',name:'id',keys:['PK','FK'],comment:'note'},{entity:'CUSTOMER',type:'List~String~',displayType:'List<String>',name:'names',keys:['UK']},{entity:'Other',type:'int',name:'value',keys:[]}]};
  const geometry=()=>({viewBox:[0,0,700,170],texts:[label('Client',210,35,1),label('string?',60,80,21),label('id',150,80,21),label('PK, FK',250,80,21),label('note',340,80,21),label('List<String>',60,130,22),label('names',150,130,22),label('UK',250,130,22),label('Other',550,35,3),label('int',500,80,31),label('value',590,80,31)],shapes:[rect(10,10,400,150,1),rect(450,10,200,100,3)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,2);
  for(const [pattern,mutate] of [
    [/keys changed/,g=>{g.texts[3].text='PK';}],
    [/keys changed/,g=>g.texts.push(label('PK',640,80,31))],
    [/drawn instead of its alias/,g=>g.texts.push(label('CUSTOMER',210,150,1))],
    [/type and name/,g=>{g.texts[1].x=150;g.texts[2].x=60;}],
    [/comment/,g=>{g.texts[4].group=22;}],
    [/wrong owner/,g=>{for(const t of g.texts.slice(9)){t.x-=440;t.box={...t.box,x:t.box.x-440};}}],
    [/Missing label/,g=>{g.texts[0].text='CUSTOMER';}]
  ]){const g=geometry();mutate(g);ceRejects(fixture,g,pattern);}
});
test('ER subgraphs enclose only their entities, keep titles and use their own direction',()=>{
  const fixture={family:'er',subgraphs:[{id:'core',title:'Core',direction:'LR',entities:['A','B']},{id:'up',direction:'BT',entities:['C','D']}]};
  const geometry=({ax=20,bx=140,cy=150,dy=40,cx=240,titleX=110,w1=200}={})=>({viewBox:[0,0,500,230],texts:[label('Core',titleX,28,1),label('A',ax+30,65,2),label('B',bx+30,65,3),label('C',cx+30,cy+25,5),label('D',270,dy+25,6)],shapes:[rect(10,10,w1,90,1),rect(ax,40,60,40,2),rect(bx,40,60,40,3),rect(230,10,80,200,4),rect(cx,cy,60,40,5),rect(240,dy,60,40,6)]});
  assert.equal(semanticVerdict(fixture,geometry()).length,2);
  for(const [pattern,options] of [[/direction/,{ax:140,bx:20}],[/direction/,{cy:40,dy:150}],[/does not enclose/,{cx:400}],[/title/,{titleX:400}],[/foreign entity/,{w1:400}]])ceRejects(fixture,geometry(options),pattern);
});
