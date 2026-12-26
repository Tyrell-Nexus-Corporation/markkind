// Source-owned graph contracts supplement the shared label and directed-edge checks.
import assert from 'node:assert/strict';
import {parseFlowchart} from '@mermaid-js/diagram-flowchart/language';
import {sameWrappedLabel} from './mermaid-labels.mjs';

const center=b=>[b.x+b.w/2,b.y+b.h/2];
const near=(a,b)=>Math.abs(a-b)<.05;
const samePoint=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.05;
const contains=(b,p)=>p[0]>=b.x-.05&&p[0]<=b.x+b.w+.05&&p[1]>=b.y-.05&&p[1]<=b.y+b.h+.05;
const encloses=(a,b)=>contains(a,[b.x,b.y])&&contains(a,[b.x+b.w,b.y+b.h]);
const one=(xs,message)=>{assert.equal(xs.length,1,message);return xs[0];};
const segmentDistance=(p,a,b)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  if(!length)return Math.hypot(p[0]-a[0],p[1]-a[1]);
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length));
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
};
const follows=(a,b,direction)=>{
  const axis=['LR','RL'].includes(direction)?0:1,sign=['RL','BT'].includes(direction)?-1:1;
  assert.ok((center(b)[axis]-center(a)[axis])*sign>1,'Wrong graph direction '+direction);
};
const aliases={na:'rect',square:'rect',round:'rounded',doublecircle:'double-circle',rect_left_inv_arrow:'odd',lean_right:'parallelogram-right',lean_left:'parallelogram-left',trapezoid:'trapezoid-bottom',inv_trapezoid:'trapezoid-top','vertex-with-props':'rect'};

export function graphVerdict(c,data){
  if(!['flowchart','state','block'].includes(c.family))return [];
  const {texts,shapes}=data,marks=[];
  const paper=texts.some(t=>['#cccccc','#e0dfdf'].includes(t.color))?'#202123':'#fcfbf8';
  const colour=value=>({black:'#000000',white:'#ffffff'}[value.toLowerCase()]??value);
  const filled=s=>s.fill&&s.fill!=='none'&&(['rect','circle','ellipse','polygon'].includes(s.tag)||s.tag==='path'&&s.commands.at(-1)?.op==='Z');
  const logical=value=>{
    const matches=[...new Map(texts.filter(t=>sameWrappedLabel(t.labelParts??[t.labelText??t.text],[value])).map(t=>[t.index,t])).values()];
    const t=one(matches,'Missing or ambiguous graph label '+value),parts=texts.filter(p=>p.index===t.index);
    const x=Math.min(...parts.map(p=>p.box.x)),y=Math.min(...parts.map(p=>p.box.y));
    return {...t,parts,box:{x,y,w:Math.max(...parts.map(p=>p.box.x+p.box.w))-x,h:Math.max(...parts.map(p=>p.box.y+p.box.h))-y}};
  };
  const shapeFor=value=>{
    const t=logical(value);
    for(const group of t.ancestors??[t.group]){
      const own=shapes.filter(s=>s.group===group&&s.box&&encloses(s.box,t.box));
      if(own.length)return {t,own,shape:own.toSorted((a,b)=>b.box.w*b.box.h-a.box.w*a.box.h)[0]};
    }
    assert.fail('No owned graph shape for '+value);
  };
  const strokeWitness=(s,kind,points)=>{
    assert.ok(s.stroke!=='none'&&s.strokeWidth>0&&s.strokeOpacity!==0&&s.opacity!==0,'Missing graph outline '+kind);
    assert.ok(points.length>=3&&points.every(p=>p.every(Number.isFinite)),'No graph witness '+kind);
    const backing=shapes.filter(p=>p!==s&&p.index<s.index&&p.group===s.group&&p.box&&filled(p)&&points.every(q=>contains(p.box,q))).toSorted((a,b)=>a.box.w*a.box.h-b.box.w*b.box.h)[0];
    const outside=colour(backing?.fill??paper),background=filled(s)?colour(s.fill):outside;
    const rgba=/^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(colour(s.stroke));assert.ok(rgba,'Unsupported graph stroke color');
    assert.match(background,/^#[0-9a-f]{6}$/i);assert.match(outside,/^#[0-9a-f]{6}$/i);
    const opacity=(s.opacity??1)*(s.strokeOpacity??1)*(rgba[2]?parseInt(rgba[2],16)/255:1);
    marks.push({point:points[1],kind,strokePoints:points,color:'#'+rgba[1],strokeOpacity:opacity,background,outerBackground:outside,strokeIndex:s.index});
  };
  const along=(a,b)=>[.35,.5,.65].map(t=>a.map((v,i)=>v+(b[i]-v)*t));
  const witness=(s,kind)=>{
    const b=s.box;let points;
    if(s.tag==='polygon')points=along(s.points[0],s.points[1]);
    else if(s.tag==='circle'||s.tag==='ellipse')points=[Math.PI-.2,Math.PI,Math.PI+.2].map(a=>[b.x+b.w/2+Math.cos(a)*b.w/2,b.y+b.h/2+Math.sin(a)*b.h/2]);
    else if(s.tag==='rect'&&Number(s.a.rx)>=b.h/2)points=[Math.PI-.2,Math.PI,Math.PI+.2].map(a=>[b.x+b.h/2+Math.cos(a)*b.h/2,b.y+b.h/2+Math.sin(a)*b.h/2]);
    else points=[.4,.5,.6].map(t=>[b.x,b.y+b.h*t]);
    strokeWitness(s,kind,points);
  };
  const checkShape=(label,kind)=>{
    kind=aliases[kind]??kind;
    const {shape:s,own}=shapeFor(label),b=s.box,fail='Wrong '+kind+' shape for '+label;
    assert.ok(s.fill!=='none'&&s.fill!=='transparent',fail);
    const sameGroup=shapes.filter(p=>p.group===s.group);
    assert.equal(sameGroup.length,['subroutine','cylinder','double-circle'].includes(kind)?2:1,'Unexpected graph shape parts '+label);
    const polygon=expected=>{
      assert.equal(s.tag,'polygon',fail);assert.equal(s.points.length,expected.length,fail);
      expected.forEach((p,i)=>assert.ok(samePoint(s.points[i],[b.x+p[0]*b.w,b.y+p[1]*b.h]),fail));
    };
    if(['rect','rounded','stadium','subroutine'].includes(kind)){
      assert.equal(s.tag,'rect',fail);const rx=Number(s.a.rx??0);
      if(kind==='rect'||kind==='subroutine')assert.equal(rx,0,fail);
      else if(kind==='rounded')assert.ok(rx>0&&rx<b.h/2,fail);
      else assert.ok(near(rx,b.h/2),fail);
      if(kind==='subroutine'){
        const divider=one(sameGroup.filter(p=>p.tag==='path'&&p.commands.map(k=>k.op).join('')==='MLML'),'Missing subroutine dividers');
        const p=divider.endpoints;assert.ok(p.length===4&&near(p[0][0],p[1][0])&&near(p[2][0],p[3][0])&&p[0][0]>b.x&&p[2][0]<b.x+b.w&&p[0][0]<p[2][0]&&[0,2].every(i=>near(p[i][1],b.y)&&near(p[i+1][1],b.y+b.h)),fail);
        strokeWitness(divider,'subroutine divider',along(p[0],p[1]));
      }
    }else if(kind==='circle'||kind==='double-circle'){
      assert.equal(s.tag,'circle',fail);assert.ok(near(b.w,b.h),fail);
      const rings=own.filter(p=>p.tag==='circle');assert.equal(rings.length,kind==='circle'?1:2,fail);
      for(const ring of rings){assert.ok(samePoint(center(ring.box),center(b)),fail);witness(ring,label+' circle');}
      if(kind==='double-circle')assert.ok(rings.some(r=>r!==s&&r.box.w<b.w&&r.box.w>0),fail);
      return;
    }else if(kind==='ellipse'){
      assert.equal(s.tag,'ellipse',fail);assert.ok(b.w>b.h,fail);
    }else if(kind==='cylinder'){
      assert.equal(s.tag,'path',fail);assert.equal(s.commands.map(k=>k.op).join(''),'MALAZ',fail);
      const arcs=s.commands.filter(k=>k.op==='A');assert.ok(arcs.every(k=>k.v[0]>k.v[1]&&k.v[1]>0)&&near(arcs[0].v[0],arcs[1].v[0]),fail);
      const rim=one(sameGroup.filter(p=>p.tag==='path'&&p.commands.map(k=>k.op).join('')==='MA'),'Missing cylinder rim');
      assert.ok(samePoint(rim.endpoints[0],s.endpoints[0])&&samePoint(rim.endpoints[1],s.endpoints[1])&&rim.commands[1].v[4]!==arcs[0].v[4],fail);
      const arc=rim.commands[1].v,start=rim.commands[0].v,end=arc.slice(-2),cx=(start[0]+end[0])/2,cy=start[1],angle=start[0]<end[0]?Math.PI:0;
      const [a,b,c,d,e,f]=rim.matrix;
      strokeWitness(rim,'cylinder rim',[.12,.18,.24].map(t=>{const theta=angle+(arc[4]?1:-1)*Math.PI*t,x=cx+arc[0]*Math.cos(theta),y=cy+arc[1]*Math.sin(theta);return [a*x+c*y+e,b*x+d*y+f];}));
    }else if(kind==='diamond')polygon([[.5,0],[1,.5],[.5,1],[0,.5]]);
    else if(kind==='hexagon'){
      assert.equal(s.tag,'polygon',fail);assert.equal(s.points.length,6,fail);
      const inset=(s.points[0][0]-b.x)/b.w;assert.ok(inset>0&&inset<.5,fail);
      polygon([[inset,0],[1-inset,0],[1,.5],[1-inset,1],[inset,1],[0,.5]]);
    }else if(kind==='odd'){
      assert.equal(s.tag,'polygon',fail);assert.equal(s.points.length,5,fail);
      const notch=(s.points[4][0]-b.x)/b.w;assert.ok(notch>0&&notch<.5,fail);
      polygon([[0,0],[1,0],[1,1],[0,1],[notch,.5]]);
    }else if(['trapezoid-bottom','trapezoid-top','parallelogram-right','parallelogram-left'].includes(kind)){
      assert.equal(s.tag,'polygon',fail);assert.equal(s.points.length,4,fail);
      const inset=b.h/4/b.w;assert.ok(inset>0&&inset<.5,fail);
      polygon(kind==='trapezoid-bottom'?[[inset,0],[1-inset,0],[1,1],[0,1]]:kind==='trapezoid-top'?[[0,0],[1,0],[1-inset,1],[inset,1]]:kind==='parallelogram-right'?[[inset,0],[1,0],[1-inset,1],[0,1]]:[[0,0],[1-inset,0],[1,1],[inset,1]]);
    }else assert.fail('Unimplemented graph shape contract '+kind);
    witness(s,label+' '+kind);
  };
  for(const [name,kind] of Object.entries(c.nodeShapes??{}))checkShape(name,kind);
  for(const item of c.blockShapes??[])checkShape(item.label,item.shape);
  if(c.blockShapes){
    const regular=c.blockShapes.filter(n=>['na','square','round','stadium','subroutine','cylinder','hexagon','rect_left_inv_arrow','lean_right','lean_left','trapezoid','inv_trapezoid'].includes(n.shape));
    const first=regular[0],unit=(shapeFor(first.label).shape.box.w-8*((first.span??1)-1))/(first.span??1);
    for(const item of regular)assert.ok(near(shapeFor(item.label).shape.box.w,(item.span??1)*unit+8*((item.span??1)-1)),'Wrong block-shape span');
  }
  if(c.family==='flowchart'&&c.direction)for(const [from,to] of c.relations??[])follows(shapeFor(from).shape.box,shapeFor(to).shape.box,c.direction);
  if(c.family==='flowchart'&&c.subgraphs){
    const used=new Set();
    for(const group of c.subgraphs){
      const members=group.members.map(name=>shapeFor(name).shape),outer=shapes.filter(s=>s.tag==='rect'&&!members.includes(s)&&members.every(m=>encloses(s.box,m.box))).toSorted((a,b)=>a.box.w*a.box.h-b.box.w*b.box.h)[0];
      assert.ok(outer&&!used.has(outer),'Missing or reused flow subgraph');used.add(outer);
      if(group.title??group.id){const title=logical(group.title??group.id);assert.equal(title.group,outer.group,'Wrong subgraph title owner');assert.ok(encloses(outer.box,title.box),'Subgraph title escaped');}
      for(const [from,to] of c.relations??[])if(group.members.includes(from)&&group.members.includes(to))follows(shapeFor(from).shape.box,shapeFor(to).shape.box,group.direction);
      for(const other of c.subgraphs.filter(g=>g!==group))for(const name of other.members)assert.ok(!contains(outer.box,center(shapeFor(name).shape.box)),'Subgraph owns another group member');
      witness(outer,'flow subgraph');
    }
  }
  for(const form of c.textForms??[]){
    const t=logical(form.text),runs=t.parts.flatMap(p=>p.runs??[]);
    for(const strong of form.strong??[])assert.ok(runs.some(r=>r.text.includes(strong)&&(r.weight==='bold'||Number(r.weight)>=600)),'Markdown strong text lost '+strong);
    if(form.form==='quoted')assert.ok(runs.every(r=>r.weight!=='bold'&&!(Number(r.weight)>=600)),'Quoted label acquired Markdown formatting');
  }
  for(const item of c.blockArrows??[]){
    const {shape:s}=shapeFor(item.label),b=s.box,p=s.points;
    assert.equal(s.tag,'polygon','Missing block arrow');
    const unique=p.filter((point,i)=>!p.slice(0,i).some(q=>samePoint(point,q)));
    if(item.directions.length===2&&item.directions.includes('right')&&item.directions.includes('up')){
      // The pinned right+up notation is the triangular corner-arrow form.
      assert.equal(unique.length,3,'Wrong corner-arrow form');
      assert.ok([[b.x,b.y+b.h],[b.x+b.w,b.y+b.h/2],[b.x,b.y]].every(q=>unique.some(p=>samePoint(p,q))),'Wrong corner-arrow orientation');
    }else{
      const sides=item.directions.flatMap(d=>d==='x'?['left','right']:d==='y'?['up','down']:[d]);
      assert.equal(unique.length,sides.length===2?10:7,'Wrong block-arrow outline');
      for(const [side,axis,value,across] of [['left',0,b.x,b.y+b.h/2],['right',0,b.x+b.w,b.y+b.h/2],['up',1,b.y,b.x+b.w/2],['down',1,b.y+b.h,b.x+b.w/2]]){
        const tips=unique.filter(p=>near(p[axis],value)),isTip=tips.length===1&&near(tips[0][1-axis],across);
        assert.equal(isTip,sides.includes(side),'Wrong block-arrow direction '+item.label+' '+side);
      }
    }
    const edge=p.slice(1).map((q,i)=>[p[i],q]).find(([a,b])=>!samePoint(a,b));assert.ok(edge);
    strokeWitness(s,'block arrow outline',along(...edge));
  }
  if(c.blockEdges){
    const node=id=>shapeFor(one(c.blockItems.filter(n=>n.id===id),'Unknown block edge endpoint').label).shape.box;
    const border=(b,target)=>{const p=center(b),dx=target[0]-p[0],dy=target[1]-p[1],k=Math.min(dx?b.w/2/Math.abs(dx):Infinity,dy?b.h/2/Math.abs(dy):Infinity);return [p[0]+dx*k,p[1]+dy*k];};
    const stems=shapes.filter(s=>s.tag==='path'&&s.fill==='none'&&s.commands.map(k=>k.op).join('')==='ML'),used=new Set(),heads=new Set();
    for(const e of c.blockEdges){
      const a=node(e.from),b=node(e.to),start=border(a,center(b)),end=border(b,center(a)),length=Math.hypot(end[0]-start[0],end[1]-start[1]),u=end.map((v,i)=>(v-start[i])/length);
      const kinds=[e.marker==='point-both'?'point':'none',e.marker.split('-')[0]],trim={none:0,point:7,circle:6.6,cross:6.5},sum=trim[kinds[0]]+trim[kinds[1]],k=sum>length?length/sum:1;
      assert.ok(Number.isFinite(k)&&length>0,'Invalid block connector geometry');
      const p=start.map((v,i)=>v+u[i]*trim[kinds[0]]*k),q=end.map((v,i)=>v-u[i]*trim[kinds[1]]*k);
      const stem=one(stems.filter(s=>samePoint(s.endpoints[0],p)&&samePoint(s.endpoints[1],q)),'Missing or detached block connector');assert.ok(!used.has(stem));used.add(stem);
      assert.equal(stem.strokeWidth,e.line==='thick'?3.5:1,'Wrong block edge thickness');assert.equal(stem.a['stroke-dasharray'],e.line==='dotted'?'2':undefined,'Wrong block edge dash');
      for(const [i,kind] of kinds.entries()){
        if(kind==='none')continue;const tip=i?end:start,v=u.map(n=>n*(i?1:-1));let matches;
        if(kind==='point')matches=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ'&&samePoint(s.endpoints[0],tip)&&samePoint(s.endpoints[1].map((n,j)=>(n+s.endpoints[2][j])/2),tip.map((n,j)=>n-8*v[j])));
        else if(kind==='circle')matches=shapes.filter(s=>s.tag==='circle'&&near(s.box.w,11)&&samePoint(center(s.box),tip.map((n,j)=>n-6.6*v[j])));
        else matches=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLML'&&s.strokeWidth===2&&[0,2].every(n=>samePoint(s.endpoints[n].map((x,j)=>(x+s.endpoints[n+1][j])/2),tip.map((x,j)=>x-6.5*v[j]))));
        const head=one(matches,'Missing or wrong block '+kind+' marker');assert.ok(!heads.has(head),'Block marker reused');heads.add(head);
        marks.push({point:kind==='point'?tip.map((n,j)=>n-3*v[j]):kind==='circle'?center(head.box):head.endpoints[0].map((n,j)=>(n+head.endpoints[1][j])/2),kind:'block '+kind+' marker',color:kind==='cross'?head.stroke:head.fill});
      }
      if(Math.hypot(p[0]-q[0],p[1]-q[1])>.1)marks.push({point:p.map((v,i)=>(v+q[i])/2),kind:'block connector',color:stem.stroke});
    }
    assert.equal(used.size,stems.length,'Unexpected block connector');
    assert.equal(heads.size,shapes.filter(s=>s.group===stems[0].group&&(s.tag==='circle'||s.tag==='path'&&['MLLZ','MLML'].includes(s.commands.map(k=>k.op).join('')))).length,'Unexpected block marker');
  }
  if(c.family==='state'){
    const node=id=>shapeFor(c.stateDescriptions?.[id]??c.describedStates?.[id]??id).shape;
    for(const description of Object.values(c.describedStates??{}))checkShape(description,'rounded');
    for(const group of c.composites??[]){
      const t=logical(group.description??group.id),parts=shapes.filter(s=>s.tag==='rect'&&s.group===t.group).toSorted((a,b)=>b.box.h-a.box.h);
      assert.equal(parts.length,2,'Missing state composite header/body');const [outer,body]=parts;
      assert.ok(encloses(outer.box,body.box)&&encloses(outer.box,t.box)&&t.box.y+t.box.h<body.box.y,'Wrong composite title band');
      const regions=group.regions??[group.states],directions=group.regionDirections??[group.direction];assert.equal(directions.length,regions.length,'Each state region needs its own direction contract');
      for(const [i,members] of regions.entries()){
        for(const id of members)assert.ok(encloses(body.box,node(id).box),'State escaped its composite '+id);
        for(const [from,to] of c.relations??[])if(members.includes(from)&&members.includes(to))follows(node(from).box,node(to).box,directions[i]);
      }
      const dividers=shapes.filter(s=>s.tag==='line'&&s.group===outer.group&&s.a['stroke-dasharray']==='10 10');assert.equal(dividers.length,regions.length-1,'Missing state concurrency divider');
      for(const [i,d] of dividers.entries()){
        const left=regions[i].map(id=>node(id).box),right=regions[i+1].map(id=>node(id).box),[a,b]=d.points;
        assert.ok(near(a[0],b[0])&&Math.max(...left.map(b=>b.x+b.w))<a[0]&&Math.min(...right.map(b=>b.x))>a[0]&&a[1]<Math.min(...[...left,...right].map(b=>b.y))&&b[1]>Math.max(...[...left,...right].map(b=>b.y+b.h)),'State region divider is misplaced');
        strokeWitness(d,'state concurrency divider',[2,5,8].map(y=>[a[0],a[1]+y]));
      }
      witness(outer,'state composite');
    }
    if(c.stateTerminals){
      const circles=shapes.filter(s=>s.tag==='circle'),used=new Set();
      for(const terminal of c.stateTerminals){
        const box=node(terminal.node).box,start=terminal.kind==='start';
        const candidates=circles.filter(s=>near(s.box.w,14)&&near(s.box.h,14)).flatMap(s=>{
          const a=start?s.box:box,b=start?box:s.box;
          const on=(p,b)=>contains(b,p)&&Math.min(Math.abs(p[0]-b.x),Math.abs(p[0]-b.x-b.w),Math.abs(p[1]-b.y),Math.abs(p[1]-b.y-b.h))<.05;
          return shapes.filter(p=>p.tag==='path'&&p.commands.at(-1)?.op!=='Z'&&p.endpoints.length>1&&on(p.endpoints[0],a)).flatMap(p=>shapes.filter(h=>h.group===p.group&&h.commands.map(k=>k.op).join('')==='MLLZ'&&on(h.endpoints[0],b)&&segmentDistance(p.endpoints.at(-1),h.endpoints[0],h.endpoints[1].map((v,i)=>(v+h.endpoints[2][i])/2))<.05).map(h=>({s,p,h})));
        });
        const {s,p,h}=one(candidates,'Missing or detached state '+terminal.kind);assert.ok(!used.has(s),'State terminal reused');used.add(s);
        const own=circles.filter(q=>q.group===s.group);assert.equal(own.length,start?1:2,'Wrong state terminal rings');
        const dot=start?s:one(own.filter(q=>q!==s),'Missing end-state dot');if(!start)assert.ok(near(dot.box.w,5)&&samePoint(center(dot.box),center(s.box)),'Wrong end-state dot');
        assert.ok(dot.fill!=='none','Unpainted state terminal');
        if(terminal.composite){const title=logical(terminal.composite);assert.ok(shapes.some(b=>b.tag==='rect'&&b.group===title.group&&encloses(b.box,s.box)),'Terminal escaped its composite');}
        marks.push({point:center(dot.box),kind:'state terminal dot',color:dot.fill});
        if(!start)marks.push({point:[s.box.x+s.box.w/2,s.box.y+s.box.h],kind:'state terminal ring',color:s.stroke});
        marks.push({point:h.endpoints[0].map((v,i)=>(v+(h.endpoints[1][i]+h.endpoints[2][i])/2)/2),kind:'state terminal arrow',color:h.fill});
        marks.push({point:p.endpoints[0].map((v,i)=>(v+p.endpoints.at(-1)[i])/2),kind:'state terminal transition',color:p.stroke});
      }
      assert.equal(circles.length,c.stateTerminals.reduce((n,t)=>n+(t.kind==='start'?1:2),0),'Unexpected state terminal');
    }
  }
  for(const lane of c.swimlanes??[]){
    const t=logical(lane.label),parts=shapes.filter(s=>s.tag==='rect'&&s.group===t.group);assert.equal(parts.length,2,'Missing swimlane title/body');
    const title=one(parts.filter(s=>encloses(s.box,t.box)),'Swimlane title escaped its band'),body=parts.find(s=>s!==title),turned=['LR','RL'].includes(c.laneDirection);
    assert.ok(title.fill!=='none'&&body.stroke===title.stroke&&body.stroke!=='none','Wrong swimlane paint');
    assert.ok(turned?near(title.box.x+title.box.w,body.box.x)&&near(title.box.y,body.box.y)&&near(title.box.h,body.box.h):near(title.box.y+title.box.h,body.box.y)&&near(title.box.x,body.box.x)&&near(title.box.w,body.box.w),'Swimlane bands are detached');
    const [a,b,cx,d]=t.matrix;assert.ok(turned?near(a,0)&&near(b,-1)&&near(cx,1)&&near(d,0):near(a,1)&&near(b,0)&&near(cx,0)&&near(d,1),'Wrong swimlane title rotation');
    for(const member of lane.members)assert.ok(encloses(body.box,shapeFor(member).shape.box),'Wrong swimlane owner');
    for(const other of c.swimlanes.filter(l=>l!==lane))for(const member of other.members)assert.ok(!contains(body.box,center(shapeFor(member).shape.box)),'Swimlane contains another lane member');
    for(const [from,to] of c.relations??[])if(lane.members.includes(from)&&lane.members.includes(to))follows(shapeFor(from).shape.box,shapeFor(to).shape.box,c.laneDirection);
    if(turned)witness(title,'swimlane title band');
    else strokeWitness(title,'swimlane title band',[.4,.5,.6].map(t=>[title.box.x+title.box.w*t,title.box.y]));
    // Adjacent lanes share a border. Use the outer edge, not that doubled stroke.
    strokeWitness(body,'swimlane body',[.4,.5,.6].map(t=>turned?[body.box.x+body.box.w,body.box.y+body.box.h*t]:[body.box.x+body.box.w*t,body.box.y+body.box.h]));
  }
  const edgePath=(from,to)=>{
    const a=shapeFor(from).shape.box,b=shapeFor(to).shape.box;
    const distance=(p,box)=>Math.hypot(Math.max(box.x-p[0],0,p[0]-box.x-box.w),Math.max(box.y-p[1],0,p[1]-box.y-box.h));
    const heads=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ'&&distance(s.endpoints[0],b)<.1);
    return one(shapes.filter(s=>s.tag==='path'&&s.commands.at(-1)?.op!=='Z'&&s.endpoints.length>=2&&distance(s.endpoints[0],a)<.1&&heads.some(h=>h.group===s.group&&segmentDistance(s.endpoints.at(-1),h.endpoints[0],h.endpoints[1].map((v,i)=>(v+h.endpoints[2][i])/2))<.1)),'Missing directed graph edge');
  };
  const labelled=[...(c.labelledEdges??[]),...Object.entries(c.transitionLabels??{}).map(([relation,text])=>{const [from,to]=relation.split(' -> ');return {from:c.stateDescriptions?.[from]??from,to:c.stateDescriptions?.[to]??to,text};}),...(c.blockItems?c.relations??[]:[]).filter(e=>e.label).map(e=>({from:c.blockItems.find(n=>n.id===e.from).label,to:c.blockItems.find(n=>n.id===e.to).label,text:e.label})),...(c.blockEdges??[]).filter(e=>e.label).map(e=>({from:c.blockItems.find(n=>n.id===e.from).label,to:c.blockItems.find(n=>n.id===e.to).label,text:e.label}))];
  for(const edge of labelled){
    const t=logical(edge.text),stem=edgePath(edge.from,edge.to);
    const backing=one(shapes.filter(s=>s.tag==='rect'&&s.group===t.group&&s.index<t.index&&contains(s.box,center(t.box))&&near(center(s.box)[0],center(t.box)[0])),'Missing owned graph edge-label backing');
    const p=center(backing.box),ends=stem.endpoints;
    assert.ok(ends.slice(1).some((q,i)=>segmentDistance(p,ends[i],q)<.1),'Label belongs to another edge '+edge.text);
  }
  if(c.curvedEdge){
    const {from,to,curve}=c.curvedEdge,stem=edgePath(from,to),curved=stem.commands.filter(k=>!['M','L'].includes(k.op));
    // Linear and step routes can coincide. Verify the selected interpolation independently.
    assert.equal(parseFlowchart(c.source).model.edges[2].interpolate,curve,'Wrong authored interpolation');
    // The pinned renderer maps the smooth names to one cubic family. Step variants
    // share their result on orthogonal routes; this fixture asserts their actual turns.
    const step=curve.startsWith('step'),op=curve==='linear'||step?'L':curve==='rounded'?'A':'C';
    if(step){
      assert.equal(stem.commands.map(k=>k.op).join(''),'MLLLLL','Missing step turns');
      for(const [i,p] of stem.endpoints.slice(1).entries()){
        const q=stem.endpoints[i],fixed=i%2?0:1;
        assert.ok(near(p[fixed],q[fixed])&&Math.abs(p[1-fixed]-q[1-fixed])>1,'Collapsed or diagonal step');
      }
    }
    if(op==='L')assert.equal(curved.length,0,'Linear route gained curves');
    else{assert.equal(curved.length,4,'Missing nonlinear turns');assert.ok(curved.every(k=>k.op===op),'Wrong interpolation family '+curve);}
    assert.ok(Math.max(...stem.endpoints.map(p=>p[1]))-Math.min(...stem.endpoints.map(p=>p[1]))>10,'Curve fixture lost its nonlinear route');
    const [a,b,cx,d,e,f]=stem.matrix,world=p=>[a*p[0]+cx*p[1]+e,b*p[0]+d*p[1]+f];let previous;
    for(const command of stem.commands){
      const end=command.v.slice(-2);let p,points;
      if(command.op==='C'){
        const v=command.v;p=previous.map((s,i)=>(s+3*v[i]+3*v[i+2]+end[i])/8);
        assert.ok(segmentDistance(p,previous,end)>.1,'Cubic turn collapsed');
        points=[.35,.5,.65].map(t=>previous.map((s,i)=>s*(1-t)**3+3*v[i]*(1-t)**2*t+3*v[i+2]*(1-t)*t*t+end[i]*t**3));
      }else if(command.op==='Q'){
        const v=command.v;p=previous.map((s,i)=>(s+2*v[i]+end[i])/4);
        assert.ok(segmentDistance(p,previous,end)>.1,'Step turn collapsed');
        assert.ok(near(previous[0],v[0])&&near(end[1],v[1])||near(previous[1],v[1])&&near(end[0],v[0]),'Step control is not orthogonal');
        points=[.35,.5,.65].map(t=>previous.map((s,i)=>s*(1-t)**2+2*v[i]*(1-t)*t+end[i]*t*t));
      }else if(command.op==='A'){
        const [rx,ry,rotation,large,sweep]=command.v;
        assert.ok(near(rx,ry)&&rx>0&&rx<=5&&rotation===0&&large===0&&near(Math.abs(previous[0]-end[0]),rx)&&near(Math.abs(previous[1]-end[1]),ry),'Wrong rounded corner');
        const o=one([[previous[0],end[1]],[end[0],previous[1]]].filter(o=>Math.sign((previous[0]-o[0])*(end[1]-o[1])-(previous[1]-o[1])*(end[0]-o[0]))===(sweep?1:-1)),'Wrong arc sweep');
        const v=previous.map((n,i)=>n+end[i]-2*o[i]),length=Math.hypot(...v);p=o.map((n,i)=>n+rx*v[i]/length);
        const theta=Math.atan2(previous[1]-o[1],previous[0]-o[0]);points=[.35,.5,.65].map(t=>[o[0]+rx*Math.cos(theta+(sweep?1:-1)*Math.PI/2*t),o[1]+ry*Math.sin(theta+(sweep?1:-1)*Math.PI/2*t)]);
      }else if(command.op==='L'&&op==='L')points=along(previous,end);
      if(points)strokeWitness(stem,'flow interpolation '+curve,points.map(world));
      previous=end;
    }
  }
  return marks;
}
