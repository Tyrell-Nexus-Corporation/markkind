// Contracts for the configuration-free Radar and Event-modeling fixtures, using sanitized geometry only.
import assert from 'node:assert/strict';

const EPS=.04; // Mermaid serializes world coordinates to two decimal places.
const at=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const near=(a,b)=>dist(a,b)<EPS;
const center=b=>[b.x+b.w/2,b.y+b.h/2];
const right=b=>b.x+b.w;
const bottom=b=>b.y+b.h;
const inside=(b,[x,y],pad=0)=>x>b.x+pad&&x<right(b)-pad&&y>b.y+pad&&y<bottom(b)-pad;
const encloses=(b,t)=>inside(b,[t.x,t.y])&&inside(b,[right(t),bottom(t)]);
const solid=c=>/^#[0-9a-f]{6}$/i.test(c);
const stroked=s=>solid(s.stroke)&&s.strokeWidth>0&&s.opacity===1&&s.strokeOpacity===1&&(!s.a['stroke-dasharray']||s.a['stroke-dasharray']==='none');
const filled=s=>solid(s.fill)&&s.opacity===1&&s.fillOpacity>0;
const visible=t=>t.opacity===1&&t.fillOpacity>0&&solid(t.color)&&t.box.w>0&&t.box.h>0;
const boxOf=([x,y,w,h])=>({x,y,w,h});
const pointOn=(o,r,theta)=>[o[0]+r*Math.cos(theta),o[1]+r*Math.sin(theta)];
const only=(list,why)=>{assert.equal(list.length,1,why);return list[0];};
const equalText=(t,name)=>t.text===name&&t.labelText===name;
const segments=ps=>ps.slice(1).map((p,i)=>[ps[i],p]);
const segmentDistance=(p,[a,b])=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],n=dx*dx+dy*dy;
  return n?dist(p,at(a,b,Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/n)))):dist(p,a);
};
const inPolygon=([x,y],sides)=>sides.reduce((inPoly,[[ax,ay],[bx,by]])=>
  (ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax?!inPoly:inPoly,false);
const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
const mix=(bg,fg,alpha)=>'#'+at(rgb(bg),rgb(fg),alpha).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
// applyTheme fixes Mermaid paper to the mode defaults, even for custom reader palettes.
const paperFor=ink=>rgb(ink).reduce((sum,v)=>sum+v,0)>384?'#202123':'#fcfbf8';
const strokeMark=(kind,strokePoints,color,background,outerBackground)=>({point:strokePoints[1],kind,strokePoints,color,background,outerBackground});

function radarStrokeMark(kind,plot,s,paper,viewport,texts){
  // Inner ticks and spokes can be under translucent fills. Account for those
  // layers, and sample away from every other outline (including curve vertices).
  const target=plot.find(row=>row.s===s);
  const covered=(p,row)=>row.closed&&inPolygon(p,row.edges);
  const clear=p=>inside(viewport,p,4)&&!texts.some(t=>inside(t.box,p,-4))&&plot.every(row=>
    row===target||row.edges.every(edge=>segmentDistance(p,edge)>5+row.s.strokeWidth/2));
  const key=(p,n)=>{
    const light=side=>plot.reduce((color,row)=>covered(at(p,n,side*2),row)?mix(color,row.s.fill,row.s.fillOpacity):color,paper);
    const ink=plot.reduce((color,row)=>row.s.index>s.index&&covered(p,row)?mix(color,row.s.fill,row.s.fillOpacity):color,s.stroke);
    return [ink,light(1),light(-1)];
  };
  for(let i=2;i<target.points.length-2;i++){
    const ps=target.points.slice(i-1,i+2);if(!ps.every(clear))continue;
    const [a,,b]=ps,d=dist(a,b);if(d<1)continue;
    const fields=ps.map(p=>key(p,[p[0]+(a[1]-b[1])/d,p[1]+(b[0]-a[0])/d]));
    if(fields.every(f=>f.join()===fields[0].join())&&fields[0].some(c=>c!==fields[0][0]))return strokeMark(kind,ps,...fields[0]);
  }
  assert.fail('Radar has no clean stroke witness for '+kind);
}

export function radarVerdict(c,{texts,shapes,viewBox}){
  const {axes,curves,graticule,ticks,min,max,showLegend}=c;
  assert.ok(axes?.length>=3&&curves?.length&&['circle','polygon'].includes(graticule)&&Number.isInteger(ticks)&&ticks>0&&Number.isFinite(min)&&Number.isFinite(max)&&max>min&&typeof showLegend==='boolean','Radar requires axes, curves, range, ticks and legend expectations');
  const lines=shapes.filter(s=>s.tag==='line'),swatches=shapes.filter(s=>s.tag==='rect'),first=lines[0];
  assert.equal(lines.length,axes.length,'Radar spoke count');
  const [origin,top]=first.points,radius=dist(origin,top),viewport=boxOf(viewBox);
  assert.ok(radius>0,'Radar radius is empty');
  const angle=i=>2*Math.PI*i/axes.length-Math.PI/2;
  const rings=shapes.filter(s=>s.index<first.index),dataShapes=shapes.filter(s=>s.index>lines.at(-1).index&&s.tag!=='rect');
  assert.equal(rings.length,ticks,'Radar graticule tick count');
  assert.equal(dataShapes.length,curves.length,'Radar curve count');
  assert.equal(swatches.length,showLegend?curves.length:0,'Radar missing/extra legend swatches');
  assert.equal(shapes.length,rings.length+lines.length+dataShapes.length+swatches.length,'Radar unexpected geometry');
  const plot=[];
  const add=(s,kind,points,closed)=>plot.push({s,kind,points,closed,edges:segments(points)});
  const sampleLines=ps=>segments(ps).flatMap(([a,b])=>Array.from({length:16},(_,i)=>at(a,b,i/16))).concat([ps.at(-1)]);
  for(const [i,s] of rings.entries()){
    const r=radius*(i+1)/ticks;
    assert.ok(stroked(s)&&filled(s)&&s.fill===s.stroke,'Radar graticule is not painted');
    assert.equal(s.tag,graticule,'Radar wrong graticule shape');
    if(graticule==='circle'){
      assert.ok(near(center(s.box),origin)&&Math.abs(s.box.w/2-r)<EPS&&Math.abs(s.box.h/2-r)<EPS,'Radar wrong circular tick center/radius');
      add(s,'radar graticule '+(i+1),Array.from({length:97},(_,j)=>pointOn(center(s.box),s.box.w/2,j*2*Math.PI/96)),true);
    }else{
      assert.ok(s.points.length===axes.length&&s.points.every((p,j)=>near(p,pointOn(origin,r,angle(j)))),'Radar wrong polygonal tick center/radius/vertices');
      add(s,'radar graticule '+(i+1),sampleLines([...s.points,s.points[0]]),true);
    }
  }
  for(const [i,[id,name]] of axes.entries()){
    const spoke=lines[i],theta=angle(i),end=pointOn(origin,radius,theta);
    assert.ok(stroked(spoke)&&near(spoke.points[0],origin)&&near(spoke.points[1],end),'Radar spoke shifted or out of clockwise axis order '+id);
    const t=only(texts.filter(t=>t.group===spoke.group&&equalText(t,name)), 'Radar wrong/misowned axis label '+name);
    const [lx,ly]=pointOn(origin,radius*1.05+4,theta),dx=Math.cos(theta),dy=Math.sin(theta);
    const anchorX=dx>.01?t.box.x:dx<-.01?right(t.box):center(t.box)[0];
    assert.ok(visible(t)&&encloses(viewport,t.box)&&Math.abs(anchorX-lx)<.75&&Math.abs(t.y-ly)<1.2*t.size&&
      (dy<-.01?bottom(t.box)<end[1]:dy>.01?t.box.y>end[1]:true),'Radar detached axis label '+name);
    add(spoke,'radar axis '+id,sampleLines(spoke.points),false);
  }
  const labels=new Set(axes.map(([,name])=>name));
  for(const [i,{id,label=id,entries}] of curves.entries()){
    const s=dataShapes[i],values=Array.isArray(entries)?entries:axes.map(([key])=>entries[key]);
    assert.ok(values.length===axes.length&&values.every(Number.isFinite),'Radar invalid expected values '+id);
    const expected=values.map((v,j)=>pointOn(origin,radius*(Math.min(max,Math.max(min,v))-min)/(max-min),angle(j)));
    assert.ok(stroked(s)&&filled(s)&&s.fill===s.stroke,'Radar curve is not painted '+id);
    if(graticule==='polygon'){
      assert.ok(s.tag==='polygon'&&s.points.length===axes.length&&s.points.every((p,j)=>near(p,expected[j])),'Radar wrong polygonal curve axis/value '+id);
      add(s,'radar curve '+id,sampleLines([...s.points,s.points[0]]),true);
    }else{
      const n=expected.length;
      assert.ok(s.tag==='path'&&s.commands.map(c=>c.op).join('')==='M'+'C'.repeat(n)+'Z','Radar curve is not a closed round path '+id);
      assert.ok(s.endpoints.length===n+1&&s.endpoints.every((p,j)=>near(p,expected[j%n])),'Radar wrong round curve axis/value '+id);
      const [a,b,c,d,e,f]=s.matrix,world=([x,y])=>[a*x+c*y+e,b*x+d*y+f];
      const vertices=s.endpoints,points=[vertices[0]];
      for(let j=0;j<n;j++){
        const [p,q]=vertices.slice(j,j+2),v=s.commands[j+1].v,u=world(v.slice(0,2)),w=world(v.slice(2,4));
        const prev=expected[(j+n-1)%n],next=expected[(j+2)%n];
        assert.ok(near(u,p.map((x,k)=>x+.17*(q[k]-prev[k])))&&near(w,q.map((x,k)=>x-.17*(next[k]-p[k]))),'Radar shifted round curve controls '+id);
        for(let step=1;step<=32;step++){
          const t=step/32;
          points.push(at(at(at(p,u,t),at(u,w,t),t),at(at(u,w,t),at(w,q,t),t),t));
        }
      }
      add(s,'radar curve '+id,points,true);
    }
    const legend=texts.filter(t=>equalText(t,label)&&(!labels.has(label)||t.group===swatches[i]?.group));
    assert.equal(legend.length,showLegend?1:0,'Radar wrong legend visibility/label '+label);
    if(showLegend){
      const sw=swatches[i],t=legend[0],b=sw.box;
      assert.ok(t.group===sw.group&&visible(t)&&encloses(viewport,t.box)&&filled(sw)&&stroked(sw)&&sw.fill===s.fill&&sw.stroke===s.stroke&&sw.fillOpacity===s.fillOpacity&&b.w>0&&Math.abs(b.w-b.h)<EPS,'Radar wrong legend owner/swatch '+label);
      assert.ok(b.x>origin[0]&&b.y<origin[1]&&Math.abs(t.box.x-right(b)-4)<EPS&&t.box.y<bottom(b)&&bottom(t.box)>b.y&&
        (!i||b.y>bottom(swatches[i-1].box)),'Radar detached or reordered legend '+label);
    }
  }
  for(const absent of c.absent??[])assert.ok(!texts.some(t=>t.labelText.includes(absent)),'Radar unexpected label '+absent);
  const paper=paperFor(first.stroke);
  return [...plot.map(({s,kind})=>radarStrokeMark(kind,plot,s,paper,viewport,texts)),
    ...swatches.map((s,i)=>({point:center(s.box),kind:'radar legend '+curves[i].id,color:s.fill}))];
}

const kinds={ui:'ui',pcr:'pcr',processor:'pcr',cmd:'cmd',command:'cmd',rmo:'rmo',readmodel:'rmo',evt:'evt',event:'evt'};
const bands={ui:0,pcr:0,cmd:1,rmo:1,evt:2};
const lanes=['UI/Automation','Command/Read Model','Events'];
const prefixes=['UI/A: ','C/RM: ','Stream: '];
// Type is visual, not an SVG data-id. These are the pinned Event Modeling theme colors.
const typePaint={
  ui:['#ffffff','#dbdada','#2d2d2d','#555555'],pcr:['#edb3f6','#b88cbf','#78517b','#8a6d8c'],
  cmd:['#bcd6fe','#679ac3','#3e547c','#5c6d8c'],rmo:['#d3f1a2','#a3b732','#547c3e','#6d8c5c'],evt:['#ffb778','#c19a0f','#7c5f3e','#8c755c']
};
const rowMark=(kind,s,outerBackground)=>strokeMark(kind,[.35,.55,.75].map(t=>[s.box.x,s.box.y+s.box.h*t]),s.stroke,s.fill,outerBackground);

export function eventModelVerdict(c,{texts,shapes,viewBox}){
  assert.ok(c.eventFrames?.length,'Event model requires frame metadata');
  const data=new Map((c.dataBlocks??[]).map(b=>[b.name,b.text])),viewport=boxOf(viewBox);
  const frames=c.eventFrames.map(f=>{
    const kind=kinds[f.keyword],band=bands[kind],parts=f.name.split('.'),name=parts.length===2?parts[1]:f.name,ns=parts.length===2?parts[0]:null;
    const lane=ns===null?lanes[band]:prefixes[band]+ns;
    assert.ok(kind&&(!f.lane||f.lane===lane)&&(!f.namespace||f.namespace===ns)&&(!f.drawnName||f.drawnName===name),'Event model inconsistent lane/kind/name contract '+f.id);
    const content=f.dataRef?data.get(f.dataRef):f.expectedData;
    if(f.dataRef)assert.ok(data.has(f.dataRef)&&content===f.expectedData,'Event model wrong referenced data expectation '+f.id);
    return {...f,kind,band,name,ns,lane,content};
  });
  const byId=new Map(frames.map(f=>[f.id,f]));
  assert.equal(byId.size,frames.length,'Event model duplicate frame IDs in expectation');
  const expectedLanes=[...new Map(frames.map(f=>[f.lane,f])).values()].sort((a,b)=>a.band-b.band||Number(a.ns!==null)-Number(b.ns!==null));
  const rects=shapes.filter(s=>s.tag==='rect').sort((a,b)=>a.box.y-b.box.y||a.box.x-b.box.x);
  assert.equal(rects.length,expectedLanes.length+frames.length,'Event model missing/extra frame or lane geometry');
  assert.ok(rects.every(s=>filled(s)&&stroked(s)&&s.fillOpacity===1&&s.box.w>0&&s.box.h>0&&Number(s.a.rx)>0&&encloses(viewport,s.box)),'Event model invisible or clipped frame/lane');
  const usedTexts=new Set(),usedRects=new Set(),marks=[],laneShapes=new Map();
  const owned=(s,label)=>{
    const t=only(texts.filter(t=>t.group===s.group&&equalText(t,label)), 'Event model missing/duplicate/misowned label '+label);
    assert.ok(visible(t)&&encloses(s.box,t.box)&&!usedTexts.has(t),'Event model clipped or reused label '+label);
    usedTexts.add(t);return t;
  };
  let previous;
  for(const {lane} of expectedLanes){
    const s=only(rects.filter(s=>texts.some(t=>t.group===s.group&&equalText(t,lane))), 'Event model missing lane '+lane);
    const t=owned(s,lane);
    assert.ok(Math.abs(t.x-s.box.x-30)<EPS&&Math.abs(t.y-s.box.y-30)<EPS,'Event model detached lane label '+lane);
    if(previous)assert.ok(Math.abs(s.box.y-bottom(previous.box)-10)<EPS&&Math.abs(s.box.x-previous.box.x)<EPS&&Math.abs(s.box.w-previous.box.w)<EPS&&s.fill===previous.fill&&s.stroke===previous.stroke,'Event model lane order/extent '+lane);
    previous=s;laneShapes.set(lane,s);usedRects.add(s);
  }
  const lanePaint=laneShapes.values().next().value.fill,dark=lanePaint==='#404040',paper=dark?'#202123':'#fcfbf8';
  assert.ok(dark||lanePaint==='#fafafa','Event model unknown lane palette');
  for(const [name,s] of laneShapes)marks.push(rowMark('event lane '+name,s,paper));
  const frameShapes=new Map(),laneRight=new Map();
  previous=undefined;
  for(const f of frames){
    const lane=laneShapes.get(f.lane),b=lane.box;
    const s=only(rects.filter(s=>!usedRects.has(s)&&encloses(b,s.box)&&texts.some(t=>t.group===s.group&&equalText(t,f.name))), 'Event model frame name/lane '+f.id+' '+f.name);
    const [fill,stroke]=typePaint[f.kind].slice(dark?2:0);
    assert.ok(s.fill===fill&&s.stroke===stroke,'Event model wrong frame kind paint '+f.id+' '+f.keyword);
    const x=previous?Math.max(right(previous.box)-70,laneRight.get(f.lane)??-Infinity):b.x+250;
    assert.ok(Math.abs(s.box.x-x)<EPS&&Math.abs(s.box.y-b.y-15)<EPS,'Event model frame time/position '+f.id);
    const t=owned(s,f.name);
    assert.ok(Math.abs(t.x-center(s.box)[0])<EPS,'Event model detached frame name '+f.id);
    if(f.content!==undefined){
      const d=owned(s,f.content);
      assert.ok(d.box.y>bottom(t.box)&&Math.abs(d.x-s.box.x-20)<EPS,'Event model data at wrong position '+f.id);
    }
    previous=s;laneRight.set(f.lane,right(s.box)+10);frameShapes.set(f.id,s);usedRects.add(s);
    marks.push(rowMark('event frame '+f.id,s,lane.fill));
  }
  for(const [name,s] of laneShapes){
    const cards=frames.filter(f=>f.lane===name).map(f=>frameShapes.get(f.id));
    assert.ok(cards.length&&Math.abs(s.box.h-Math.max(...cards.map(b=>b.box.h))-30)<EPS,'Event model lane height '+name);
  }
  // Entities, notes, type tags and GWT aren't drawings. Exact owned text
  // accounting prevents extra labels even when an entity reuses a frame name.
  assert.ok((c.gwts??[]).every(g=>g.drawn===false&&byId.has(g.frame)),'Event model invalid nondrawing GWT owner');
  for(const name of [...(c.absent??[]),...(c.entities??[]).filter(name=>!frames.some(f=>f.name===name))]){
    assert.ok(!texts.some(t=>t.labelText.includes(name)),'Event model unexpectedly drew '+name);
  }
  assert.equal(usedTexts.size,texts.length,'Event model unexpected/unowned text or metadata drawing');
  assert.equal(usedRects.size,rects.length,'Event model unowned rectangle');
  const relations=frames.flatMap((f,i)=>{
    const prior=frames.slice(0,i).findLast(p=>p.lane!==f.lane),inferred=f.sources.length===0&&!f.reset&&!!prior;
    if(f.inferredFromPrevious!==undefined)assert.equal(inferred,f.inferredFromPrevious,'Event model inconsistent inferred/reset contract '+f.id);
    return (inferred?[prior.id]:f.sources).map(source=>[source,f.id]);
  });
  const stems=shapes.filter(s=>s.tag==='path'),heads=shapes.filter(s=>s.tag==='polygon');
  const outlines=heads.map(h=>segments([...h.points,h.points[0]]));
  const routes=new Map(stems.map(s=>[s,segments(s.endpoints)]));
  assert.equal(shapes.length,rects.length+stems.length+heads.length,'Event model unexpected geometry');
  const anchors=(from,to)=>{
    const a=frameShapes.get(from)?.box,b=frameShapes.get(to)?.box;
    assert.ok(a&&b&&a!==b,'Event model unknown/unsupported relation endpoints '+from+' -> '+to);
    if(byId.get(from).lane===byId.get(to).lane)return [[right(a),center(a)[1]],[b.x,center(b)[1]]];
    // Stable v13 spreads outgoing legs and detours around intervening frames.
    // Match the authored pair of facing sides, not a fixed fraction of each width.
    const down=b.y>a.y;
    return [{box:a,y:down?bottom(a):a.y},{box:b,y:down?b.y:bottom(b)}];
  };
  const touches=(p,side)=>Array.isArray(side)?near(p,side):p[0]>side.box.x&&p[0]<right(side.box)&&near(p,[p[0],side.y]);
  const joins=(s,[a,b])=>s.endpoints.length>=2&&touches(s.endpoints[0],a)&&touches(s.endpoints.at(-1),b);
  for(const [from,to] of c.absentRelations??[]){
    const end=anchors(from,to);
    assert.ok(!stems.some(s=>joins(s,end)),'Event model forbidden relation '+from+' -> '+to);
  }
  assert.equal(stems.length,relations.length,'Event model missing/extra relation stem');
  assert.equal(heads.length,relations.length,'Event model missing/extra relation arrowhead');
  const used=new Set(),frameBoxes=[...frameShapes.values()].map(s=>s.box);
  for(const [from,to] of relations){
    const name=from+' -> '+to,end=anchors(from,to);
    const path=only(stems.filter(s=>joins(s,end)), 'Event model missing/reversed/detached stem '+name);
    assert.ok(!used.has(path)&&/^ML+$/.test(path.commands.map(c=>c.op).join(''))&&stroked(path)&&path.fill==='none','Event model wrong relation stroke '+name);
    const route=routes.get(path),[last,b]=route.at(-1),u=b.map((v,i)=>(v-last[i])/dist(last,b)),base=b.map((v,i)=>v-10*u[i]);
    const sides=[[base[0]-3.5*u[1],base[1]+3.5*u[0]],[base[0]+3.5*u[1],base[1]-3.5*u[0]]];
    const head=only(heads.filter(s=>s.points.length===3&&s.points.some(p=>near(p,b))&&sides.every(q=>s.points.some(p=>near(p,q)))), 'Event model missing/reversed/detached arrowhead '+name);
    assert.ok(!used.has(head)&&filled(head)&&head.fillOpacity===1&&head.fill===path.stroke&&head.stroke==='none','Event model wrong/duplicate arrowhead '+name);
    used.add(path);used.add(head);
    // Find three points on the stem with one real backing and no other ink nearby.
    const groups=new Map();
    for(const [start,end] of route){
      const len=dist(start,end);
      for(let n=6;n<len-6;n++){
        const p=at(start,end,n/len),e=3;
        if(frameBoxes.some(box=>inside(box,p,-e))||texts.some(t=>inside(t.box,p,-e))||
          stems.some(s=>s!==path&&routes.get(s).some(edge=>segmentDistance(p,edge)<(s.strokeWidth+path.strokeWidth)/2+.5))||
          heads.some(h=>inside(h.box,p,-e)))continue;
        const backing=[...laneShapes.values()].find(s=>inside(s.box,p,e));
        if(!backing&&[...laneShapes.values()].some(s=>inside(s.box,p,-e)))continue;
        const points=groups.get(backing)??[];points.push(p);groups.set(backing,points);
      }
    }
    const witness=[...groups].find(([,ps])=>ps.length>=3);
    assert.ok(witness,'Event model no clean relation witness '+name);
    const [backing,points]=witness;
    marks.push(strokeMark('event relation '+name,points.slice(0,3),path.stroke,backing?.fill??paper));
    const edges=outlines[heads.indexOf(head)];
    const point=[.18,.32,.49].flatMap(u=>[.26,.74,.35,.65].map(v=>at(at(...sides,v),b,u))).find(p=>
      edges.every(edge=>segmentDistance(p,edge)>.65)&&stems.every(s=>routes.get(s).every(edge=>segmentDistance(p,edge)>.8))&&
      outlines.every(other=>other===edges||!inPolygon(p,other)&&other.every(edge=>segmentDistance(p,edge)>.55)));
    assert.ok(point,'Event model no clean arrowhead witness '+name);
    marks.push({point,kind:'event arrowhead '+name,exactColor:head.fill,region:{x:point[0]-.5,y:point[1]-.5,w:1,h:1}});
  }
  return marks;
}
