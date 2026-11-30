// Hand-authored geometry: exercise the installed suite's verdict without an engine or browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isReadableLabelInk, semanticVerdict } from './mermaid-semantics.mjs';

test('Sequence full-display ink rejects antialiased activation edges',()=>{
  assert.equal(isReadableLabelInk([0,0,0],[0,0,0],[255,255,255]),true);
  assert.equal(isReadableLabelInk([255,255,255],[255,255,255],[0,0,0]),true);
  for(const [pixel,foreground,background] of [
    [[178,178,178],[0,0,0],[255,255,255]],
    [[173,173,173],[0,0,0],[244,244,244]],
    [[102,102,102],[255,255,255],[0,0,0]],
    [[137,138,138],[255,255,255],[71,73,73]],
    [[0,0,0],[0,0,0],[1,1,1]],
    [[255,255,255],[255,255,255],[255,255,255]],
    [[100,12,0],[0,0,0],[255,255,255]],
  ])assert.equal(isReadableLabelInk(pixel,foreground,background),false);
});

const ink='#303030', paper='#ffffff';
const text=(s,x,y,group,ancestors=[group],labelText=s)=>({text:s,labelText,x,y,group,ancestors,color:ink,box:{x:x-s.length*2.5,y:y-8,w:s.length*5,h:10}});
const shape=(tag,group,other)=>({tag,group,ancestors:[group],points:[],endpoints:[],commands:[],fill:'none',stroke:ink,strokeWidth:2,a:{},...other});
const line=(x1,y1,x2,y2,group,dash=false)=>shape('line',group,{points:[[x1,y1],[x2,y2]],a:dash?{'stroke-dasharray':'3 3'}:{}});
const rect=(x,y,w,h,group,fill=paper)=>shape('rect',group,{fill,box:{x,y,w,h}});
const circle=(x,y,r,group,fill=ink)=>shape('circle',group,{fill,box:{x:x-r,y:y-r,w:2*r,h:2*r}});
const polygon=(points,group)=>shape('polygon',group,{points,fill:ink});
const stroke=(points,group)=>shape('polyline',group,{points});
const triangle=(x,y,dir,group)=>polygon([[x-9*dir,y-5],[x,y],[x-9*dir,y+5]],group);
const fixture=(messages,extras={})=>({family:'sequence',id:'hand-authored-sequence',messages,...extras});
const diagram=()=>({viewBox:[0,-40,460,520],texts:[],shapes:[]});

function participant(g,name,x,group,{top=0,foot=380,actor=false}={}){
  const wire=line(x,top+(actor?54:32),x,foot,group);
  g.shapes.push(wire);
  const glyphs=[top,foot].map((y,i)=>{
    const owner=group+i+1,label=text(name,x,y+(actor?46:20),owner,[owner,group]);
    const geometry=actor?[
      circle(x,y+7,6,owner,paper),line(x,y+13,x,y+24,owner),line(x-17,y+18,x+17,y+18,owner),
      line(x-12,y+33,x,y+24,owner),line(x,y+24,x+12,y+33,owner),
    ]:[rect(x-20,y,40,32,owner)];
    g.texts.push(label);g.shapes.push(...geometry);
    return {label,geometry};
  });
  return {wire,top:glyphs[0],foot:glyphs[1]};
}
function message(g,name,x1,x2,y,group,{head=true,dash=false,lines=[name]}={}){
  const stem=line(x1,y,x2,y,group,dash),dir=Math.sign(x2-x1);
  const labels=lines.map((s,i)=>text(s,(x1+x2)/2,y-16*(lines.length-i),group,[group],name));
  const marker=head?triangle(x2+dir,y,dir,group):null;
  g.shapes.push(stem,...(marker?[marker]:[]));g.texts.push(...labels);
  return {stem,marker,labels};
}
const drop=(g,s)=>g.shapes.splice(g.shapes.indexOf(s),1);
function positive(name,make){
  test(name,()=>{const {c,g}=make();assert.ok(semanticVerdict(c,g).length>0);});
}
function rejects(make,entries){
  for(const [name,mutate,why] of entries)test('Sequence rejects '+name,()=>{
    const {c,g,...refs}=make();mutate(g,refs);
    assert.throws(()=>semanticVerdict(c,g),why);
  });
}

function arrows(){
  const g=diagram(),a=participant(g,'Ada',60,10,{foot:430}),b=participant(g,'Bex',220,20,{foot:430});
  const first=message(g,'Send',61,216,66,100);
  const reply=message(g,'Return',219,64,105,101,{dash:true});
  const plain=message(g,'No head',61,219,144,102,{head:false});
  const cross=message(g,'Cross',61,216,183,103,{head:false});
  const crossA=stroke([[213,179],[221,187]],103),crossB=stroke([[221,179],[213,187]],103);
  const point=message(g,'Point',61,216,222,104,{head:false});
  const pointed=polygon([[219,222],[207,229],[213,222],[207,215]],104);
  message(g,'Upper',61,216,261,105,{head:false});
  const upper=polygon([[207,254],[218,261],[207,261]],105);
  message(g,'Reverse lower',64,219,300,106,{head:false,dash:true});
  const lower=polygon([[73,307],[62,300],[73,300]],106);
  message(g,'Stick upper',61,219,339,107,{head:false});
  const stick=stroke([[211,332],[218,339]],107);
  message(g,'Both',64,216,365,108,{dash:true});
  const start=triangle(62,365,-1,108);
  message(g,'Right to left half',219,64,405,109,{head:false});
  const rtl=polygon([[73,405],[62,405],[73,412]],109);
  g.shapes.push(crossA,crossB,pointed,upper,lower,stick,start,rtl);
  const c=fixture([
    ['Ada','Bex','Send','->>'],['Bex','Ada','Return','-->>'],['Ada','Bex','No head','->'],['Ada','Bex','Cross','-x'],
    ['Ada','Bex','Point','-)'],['Ada','Bex','Upper','-|\\'],['Ada','Bex','Reverse lower','\\|--'],['Ada','Bex','Stick upper','-\\\\'],['Ada','Bex','Both','<<-->>'],['Bex','Ada','Right to left half','-|\\'],
  ]);
  return {c,g,a,b,first,reply,plain,cross,point,crossA,crossB,pointed,upper,lower,stick,start,rtl};
}
positive('Sequence checks strokes, open/cross/point heads, both directions and half heads',arrows);
rejects(arrows,[
  ['a detached source endpoint',(_,{first})=>{first.stem.points[0][0]+=20;},/misses Ada/],
  ['a reversed stem',(_,{first})=>first.stem.points.reverse(),/message direction/],
  ['a detached message label',(_,{first})=>{first.labels[0].group=999;first.labels[0].ancestors=[999];},/message stem/],
  ['messages drawn out of order',(_,{first,reply})=>{first.labels[0].y=reply.labels[0].y+1;},/reordered\/detached/],
  ['a solid stroke for a dotted message',(_,{reply})=>delete reply.stem.a['stroke-dasharray'],/line style/],
  ['an unexpected head on a plain line',g=>g.shapes.push(triangle(220,144,1,102)),/arrowhead parts/],
  ['a missing head', (g,{first})=>drop(g,first.marker),/arrowhead parts/],
  ['a floating head',(_,{first})=>first.marker.points.forEach(p=>{p[0]-=20;}),/attached arrowhead/],
  ['a backward head',(_,{first})=>{first.marker.points=[[227,61],[218,66],[227,71]];},/attached arrowhead/],
  ['a cross made of two identical strokes',(_,{crossA,crossB})=>{crossB.points=structuredClone(crossA.points);},/duplicate strokes/],
  ['an asynchronous head without its notch',(_,{pointed})=>{pointed.points[2][0]=206;},/no notch/],
  ['a solid upper half painted below its stem',(_,{upper})=>{upper.points[0][1]=268;},/half-arrow side/],
  ['a reverse half head painted at the target',(_,{lower})=>{lower.points=[[209,307],[220,300],[209,300]];},/attached arrowhead/],
  ['a filled substitute for a stick head',(_,{stick})=>{stick.tag='polygon';stick.fill=ink;},/attached arrowhead/],
  ['the wrong half for a right-to-left message',(_,{rtl})=>{rtl.points[2][1]=398;},/half-arrow side/],
  ['a missing start head on a bidirectional arrow', (g,{start})=>drop(g,start),/arrowhead parts/],
  ['a participant name with no lifeline',(g,{a})=>drop(g,a.wire),/lifeline/],
  ['a participant lane with the wrong glyph',(_,{b})=>{b.top.geometry[0].tag='ellipse';},/participant glyph/],
]);


function glyphs(){
  const g=diagram();g.viewBox[2]=750;
  participant(g,'Ada',60,10);participant(g,'Bex',150,20);message(g,'Send',61,146,80,100);
  const path=(owner,ops,endpoints)=>shape('path',owner,{commands:[...ops].map(op=>({op})),endpoints,fill:paper});
  const specs=[
    ['Boundary','boundary',(x,y,g)=>[circle(x,y+19,10,g,paper),line(x-27,y+19,x-6,y+19,g),line(x-27,y+11,x-27,y+27,g)]],
    ['Control','control',(x,y,g)=>[circle(x,y+20,10,g,paper),polygon([[x-3,y+11],[x+5,y+4],[x+3,y+13],[x+7,y+16]],g)]],
    ['Entity','entity',(x,y,g)=>[circle(x,y+19,10,g,paper),line(x-10,y+29,x+10,y+29,g)]],
    ['Database','database',(x,y,g)=>[path(g,'MAALAL',[[x-14,y+10],[x+14,y+10],[x-14,y+10],[x-14,y+36],[x+14,y+36],[x+14,y+10]])]],
    ['Queue','queue',(x,y,g)=>[path(g,'MALAZ',[[x-18,y],[x-18,y+32],[x+18,y+32],[x+18,y]]),path(g,'MA',[[x+18,y],[x+18,y+32]])]],
    ['Collection','collections',(x,y,g)=>[rect(x-30,y,60,32,g),rect(x-34,y+4,60,32,g)]],
  ];
  const refs=[];
  for(const [i,[name,kind,draw]] of specs.entries()){
    const x=240+i*90,group=30+i*10;
    const y=kind==='queue'?32:kind==='collections'?36:58;
    g.shapes.push(line(x,y,x,380,group));
    for(const [j,top] of [0,380].entries()){
      const owner=group+j+1,glyph=draw(x,top,owner),label=text(name,x-(kind==='collections'?4:0),top+(kind==='queue'||kind==='collections'?20:46),owner,[owner,group]);
      g.shapes.push(...glyph);g.texts.push(label);
      if(j===0)refs.push({glyph,label});
    }
  }
  const c=fixture([['Ada','Bex','Send','->>']],{participants:[['Ada','Ada','participant'],['Bex','Bex','participant'],...specs.map(([name,kind])=>[name,name,kind])]});
  return {c,g,refs};
}
positive('Sequence checks boundary, control, entity, database, queue and collection glyphs',glyphs);
test('Sequence collection pixel marks sample the exposed rear top and front side',()=>{
  const {c,g,refs}=glyphs(),[back,front]=refs[5].glyph;
  const marks=semanticVerdict(c,g).filter(m=>m.kind==='sequence collections glyph '+refs[5].label.text);
  assert.deepEqual(marks[0].point,[back.box.x+back.box.w/2,back.box.y]);
  assert.deepEqual(marks[1].point,[front.box.x,front.box.y+front.box.h/2]);
});
rejects(glyphs,[
  ['a boundary symbol with a disconnected stem',(_,{refs})=>{refs[0].glyph[2].points.forEach(p=>{p[0]-=7;});},/Detached Sequence boundary/],
  ['a control symbol without its arrow',(g,{refs})=>drop(g,refs[1].glyph[1]),/participant glyph/],
  ['an entity underline detached from its circle',(_,{refs})=>{refs[2].glyph[1].points.forEach(p=>{p[1]+=6;});},/Detached Sequence entity/],
  ['a database without its bottom arc',(_,{refs})=>{refs[3].glyph[0].commands[4].op='L';},/cylinder or queue outline/],
  ['a queue without its end cap',(g,{refs})=>drop(g,refs[4].glyph[1]),/participant glyph/],
  ['a collection with both boxes on top of each other',(_,{refs})=>{const {glyph,label}=refs[5];glyph[1].box.x+=4;label.x+=4;label.box.x+=4;},/collection is not a stack/],
]);

function annotations(){
  const g=diagram();participant(g,'Ada',60,10);participant(g,'Bex',220,20);
  const begin=message(g,'Start',67,212,70,100);
  message(g,'Stop',215,64,112,101);
  message(g,'Explicit',65,216,154,102);
  message(g,'Center',65,212,196,103);
  const badge=circle(60,70,12,100),number=text('7',60,74,100);number.color=paper;
  const sourceCircle=circle(60,196,5,103),targetCircle=circle(220,196,5,103);
  const implicit=rect(215,72,10,40,80),explicit=rect(55,115,10,39,80);
  g.texts.push(number);g.shapes.push(badge,sourceCircle,targetCircle,implicit,explicit);
  const note=(name,x,y,w,group)=>{const box=rect(x,y,w,24,group),label=text(name,x+w/2,y+16,group);g.texts.push(label);g.shapes.push(box);return {box,label};};
  const left=note('Left',4,220,46,200),right=note('Right',230,250,56,201),single=note('Single',34,280,52,202),shared=note('Shared',42,310,196,203);
  const c=fixture([['Ada','Bex','Start','->>'],['Bex','Ada','Stop','->>'],['Ada','Bex','Explicit','->>'],['Ada','Bex','Center','->>']],{
    activations:[{participant:'Bex',start:'Start',end:'Stop'},{participant:'Ada',start:'Explicit',end:null,explicit:true}],
    centralConnections:{Center:['source','target']},numbering:[['Start',7],['Stop',null],['Explicit',null],['Center',null]],
    notesAfter:'Center',notePlacements:[['Left','left','Ada'],['Right','right','Bex'],['Single','over',['Ada']],['Shared','over',['Ada','Bex']]],
  });
  return {c,g,begin,badge,number,implicit,explicit,sourceCircle,targetCircle,left,right,single,shared};
}
positive('Sequence checks activation ownership, connection circles, badge and all note placements',annotations);
rejects(annotations,[
  ['an activation moved to the wrong lifeline',(_,{implicit})=>{implicit.box.x-=160;},/activation for Bex/],
  ['a missing explicit activation',(g,{explicit})=>drop(g,explicit),/activation for Ada/],
  ['an activation that ends too early',(_,{implicit})=>{implicit.box.h-=8;},/activation for Bex/],
  ['a missing central circle',(g,{sourceCircle})=>drop(g,sourceCircle),/connection circles/],
  ['a central circle detached from the target',(_,{targetCircle})=>{targetCircle.box.x-=12;},/central target/],
  ['an incorrect visible number',(_,{number})=>{number.text='9';},/autonumber 7/],
  ['a badge after autonumber off',g=>g.shapes.push(circle(220,112,12,101)),/connection circles or number badges/],
  ['a left note on the other side',(_,{left})=>{left.box.box.x+=90;left.label.x+=90;left.label.box.x+=90;},/note misplaced/],
  ['a shared note over the wrong lifelines',(_,{shared})=>{shared.box.box.x-=50;shared.label.x-=50;shared.label.box.x-=50;},/note misplaced/],
  ['an early but otherwise correctly positioned note',(_,{left})=>{left.box.box.y-=24;left.label.y-=24;left.label.box.y-=24;},/note misplaced/],
]);

function lifecycle(){
  const g=diagram();participant(g,'Ada',60,10);
  const born=participant(g,'Born',220,20,{top:84});
  const guest=participant(g,'Guest',380,30,{top:152,foot:252,actor:true});
  const creation=message(g,'Birth',61,194,100,100);
  message(g,'Join',61,357,170,101);
  const death=message(g,'Leave',362,64,270,102);
  const c=fixture([['Ada','Born','Birth','->>'],['Ada','Guest','Join','->>'],['Guest','Ada','Leave','->>']],{
    creates:[['Born','participant','Birth'],['Guest','actor','Join']],destroys:[['Guest','Leave']],
  });
  return {c,g,born,guest,creation,death};
}
positive('Sequence checks glyphs at creation and destruction rows and the intervening lifeline',lifecycle);
rejects(lifecycle,[
  ['a created participant moved back to the header',(_,{born})=>{born.top.label.y-=84;born.top.geometry[0].box.y=0;born.wire.points[0][1]-=84;},/creation or destruction glyph/],
  ['an incoming birth arrow that misses the new symbol',(_,{creation})=>{creation.stem.points[1][0]-=16;creation.marker.points.forEach(p=>{p[0]-=16;});},/creation or destruction glyph/],
  ['a destroyed participant whose lifeline continues',(_,{guest})=>{guest.wire.points[1][1]=320;},/lifeline/],
  ['a disconnected actor limb',(_,{guest})=>{guest.top.geometry[3].points[1][1]+=4;},/actor limbs/],
]);

function regions(){
  const g=diagram(),members=[participant(g,'Ada',60,10),participant(g,'Bex',220,20),participant(g,'Cam',380,30)];
  const lifelines=members.map(p=>p.wire);
  const leftColor='rgb(224,230,236)',rightColor='rgb(236,230,224)',highlight='rgb(228,240,245)';
  const left=rect(12,-30,252,463,80,leftColor),right=rect(290,-30,136,463,81,rightColor);
  const paint=rect(44,247,192,70,82,highlight),boxTitle=text('West',130,-6,80);
  g.shapes.push(left,right,paint);g.texts.push(boxTitle);
  const question=message(g,'Question',61,376,70,100);
  message(g,'Accept',61,216,179,101);
  message(g,'Retry',219,64,293,102);
  const [x,y,r,b,owner]=[44,100,236,327,200];
  const edges=[line(x,y,r,y,owner,true),line(r,y,r,b,owner,true),line(x,b,r,b,owner,true),line(x,y,x,b,owner,true)];
  const tab=polygon([[44,100],[93,100],[93,112],[83,120],[44,120]],owner);
  const divider=line(44,220,236,220,201,true),section=text('[Again]',140,239,201,[201,owner]);
  const visibleTitle=text('Harbor',220,-25,300);
  g.shapes.push(...edges,tab,divider);g.texts.push(text('alt',68,115,owner),text('[Result]',162,138,owner),section,visibleTitle);
  const c=fixture([['Ada','Cam','Question','->>'],['Ada','Bex','Accept','->>'],['Bex','Ada','Retry','->>']],{
    participants:[['a','Ada','participant'],['b','Bex','participant'],['c','Cam','participant']],
    boxes:[{label:'West',color:leftColor,participants:['Ada','Bex']},{label:null,color:rightColor,participants:['Cam']}],
    rectangles:[{color:highlight,messages:['Retry']}],sequenceTitle:'Harbor',absent:['Superseded'],
    fragments:[{kind:'alt',label:'Result',sections:[['Accept'],['Retry']],elseLabel:'Again'}],
  });
  // Lifelines may be interrupted by backings; semantic foregrounds may not.
  const halos=new Map(),backings=new Map();let id=1000;
  g.layers=[0,1,2,3,4];
  for(const [i,core] of g.shapes.entries()){
    const background=[left,right,paint].includes(core),lifeline=lifelines.includes(core);
    Object.assign(core,{index:background?i:lifeline?500+i*2:3000+i,layer:background?0:lifeline?1:4,owner:[core.group],opacity:1,fillOpacity:1,strokeOpacity:1});
  }
  for(const [i,label] of g.texts.entries())Object.assign(label,{index:4000+i,layer:label===visibleTitle?-1:4,owner:[...label.ancestors].reverse(),opacity:1,fillOpacity:1,strokeOpacity:1});
  const outlines=[];
  for(const core of g.shapes){
    if(core.tag!=='line'&&!(core.tag==='polygon'&&[100,101,102].includes(core.group)))continue;
    core.stroke='#000000';if(core.fill===ink)core.fill='#000000';
    const halo={...structuredClone(core),index:core.layer===1?core.index-1:2000+outlines.length,layer:core.layer===1?1:3,group:id++,stroke:paper,strokeWidth:core.strokeWidth+2,fill:'none'};
    halos.set(core,halo);outlines.push(halo);
  }
  const plates=[];
  for(const label of g.texts.filter(t=>['West','Question','Accept','Retry','[Result]','[Again]'].includes(t.text))){
    label.size=16;label.color='#000000';
    const b=label.box,backing={...rect(b.x-1,b.y-1,b.w+2,b.h+2,id+2),index:id,layer:2,owner:[...label.owner],opacity:1,fillOpacity:1,strokeOpacity:1,stroke:'none'};
    id+=3;plates.push(backing);backings.set(label,backing);
  }
  g.shapes=[...g.shapes.filter(s=>s.layer===0),...lifelines.flatMap(s=>[halos.get(s),s]),...plates,...outlines.filter(s=>s.layer===3),...g.shapes.filter(s=>s.layer===4)];
  return {c,g,left,right,paint,question,divider,section,edges,visibleTitle,halos,backings,boxTitle,lifelines};
}
positive('Sequence checks colored groups, title, highlight and fragment section membership',regions);
rejects(regions,[
  ['a colored background with the wrong participants',(_,{left})=>{left.box.w=178;},/box ownership/],
  ['a panel of the wrong authored color',(_,{right})=>{right.fill='rgb(1,2,3)';},/background/],
  ['a highlight no longer covering its message',(_,{paint})=>{paint.box.y-=145;},/highlight ownership/],
  ['the superseded visible title',(_,{visibleTitle})=>{visibleTitle.text='Superseded';},/Harbor label/],
  ['a fragment with an incomplete boundary',(g,{edges,halos})=>{drop(g,halos.get(edges[1]));drop(g,edges[1]);},/fragment border/],
  ['a fragment with a misplaced divider',(_,{divider,section,halos,backings})=>{divider.points.forEach(p=>{p[1]=306;});halos.get(divider).points=structuredClone(divider.points);section.y=319;section.box.y=311;backings.get(section).box.y=310;},/fragment message ownership/],
  ['a fragment section label detached from its owner',(_,{section})=>{section.ancestors=[201,999];},/wrong fragment/],
]);

rejects(regions,[
  ['a lifeline drawn over the label backings',(_,{lifelines})=>{lifelines[0].index=9000;},/lifeline paints over/],
  ['a lifeline halo drawn over its core',(_,{lifelines,halos})=>{halos.get(lifelines[0]).index=lifelines[0].index+1;},/halo paints over/],
  ['a message moved beneath label backings',(_,{question,halos})=>{question.stem.layer=1;halos.get(question.stem).layer=1;},/Non-lifeline geometry/],
  ['a missing connector halo',(g,{question,halos})=>drop(g,halos.get(question.stem)),/contrast halo/],
  ['a detached connector halo',(_,{question,halos})=>{halos.get(question.stem).points[0][0]++;},/halo geometry/],
  ['a halo drawn after its core',(_,{question,halos})=>{halos.get(question.stem).index=question.stem.index+1;},/decoration paints over/],
  ['a halo that changes a dashed divider',(_,{divider,halos})=>{halos.get(divider).a['stroke-dasharray']='1 1';},/halo stroke style/],
  ['a halo with a different dash phase',(_,{divider,halos})=>{halos.get(divider).a['stroke-dashoffset']='2';},/halo stroke style/],
  ['an oversized connector halo',(_,{question,halos})=>{halos.get(question.stem).strokeWidth++;},/halo width/],
  ['a transparent connector halo',(_,{question,halos})=>{halos.get(question.stem).a.opacity='0';},/Translucent Sequence contrast halo/],
  ['a halo with the wrong owner',(_,{question,halos})=>{halos.get(question.stem).owner=[999];},/contrast halo/],
  ['a halo hidden by an ancestor',(_,{question,halos})=>{halos.get(question.stem).opacity=0;},/Translucent Sequence contrast halo/],
  ['a missing label backing',(g,{boxTitle,backings})=>drop(g,backings.get(boxTitle)),/label backing/],
  ['a detached label backing',(_,{boxTitle,backings})=>{backings.get(boxTitle).box.x+=20;},/backing bounds/],
  ['an oversized label backing',(_,{boxTitle,backings})=>{backings.get(boxTitle).box.w+=20;},/backing bounds/],
  ['a backing drawn after original geometry',(_,{boxTitle,backings})=>{backings.get(boxTitle).index=9000;},/decoration paints over/],
  ['a backing with the wrong owner',(_,{boxTitle,backings})=>{backings.get(boxTitle).owner=[999];},/backing bounds or owner/],
  ['a backing hidden by an ancestor',(_,{boxTitle,backings})=>{backings.get(boxTitle).opacity=0;},/Translucent Sequence label backing/],
  ['a transparent backing',(_,{boxTitle,backings})=>{backings.get(boxTitle).a['fill-opacity']='0';},/Translucent Sequence label backing/],
  ['message ink that matches its backing',(_,{boxTitle})=>{boxTitle.color=paper;},/wrong ink/],
]);

function multiline(){
  const g=diagram();participant(g,'Ada',60,10);participant(g,'Bex',220,20);
  const multi=message(g,'First Second',61,216,90,100,{lines:['First','Second']});
  const c=fixture([['Ada','Bex','First Second','->>']],{messageLines:{'First Second':['First','Second']}});
  return {c,g,multi};
}
positive('Sequence checks both expressly broken text lines in their one message',multiline);
rejects(multiline,[['a flattened explicit line break', (g,{multi})=>g.texts.splice(g.texts.indexOf(multi.labels[0]),2,text('First Second',140,74,100)),/visible Sequence message lines/]]);

function menu(){
  const g=diagram();participant(g,'Ada',60,10);
  return {g,c:fixture([],{policyCase:true,participants:[['A','Ada','participant']]})};
}
positive('Sequence menu policy control still requires a participant and its mirrored glyph',menu);
rejects(menu,[
  ['unexpected painted menu text',g=>g.texts.push(text('Open docs',140,50,200)),/Unexpected Sequence labels/],
  ['a label-only menu policy result',g=>{g.shapes=[];},/lifeline/],
]);
test('Sequence cannot pass with no independent message contract',()=>{
  assert.throws(()=>semanticVerdict({family:'sequence',id:'empty'},diagram()),/no independent message contract/);
});
