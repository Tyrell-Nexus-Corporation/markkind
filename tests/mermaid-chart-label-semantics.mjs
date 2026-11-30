// Supplement the numerical chart checks with source-to-visible-label ownership.
import assert from 'node:assert/strict';
import { sameWrappedLabel } from './mermaid-labels.mjs';
import { contrast } from '../src/theme.ts';

/** @typedef {{x:number,y:number,w:number,h:number}} Box */
/** @typedef {[number,number]} Point */
/** @typedef {{point:Point,kind:string,region?:Box,exactColor?:string,color?:string,background?:string,strokePoints?:Point[]}} Mark */

const near = (a,b,epsilon=.08) => Math.abs(a-b)<=epsilon;
const right = b => b.x+b.w;
const bottom = b => b.y+b.h;
const center = b => [b.x+b.w/2,b.y+b.h/2];
const inBox = (b,[x,y],margin=0) => x>=b.x-margin&&x<=right(b)+margin&&y>=b.y-margin&&y<=bottom(b)+margin;
const contains = (a,b,margin=0) => inBox(a,[b.x,b.y],margin)&&inBox(a,[right(b),bottom(b)],margin);
const owned = (element,group) => element.group===group||element.ancestors.includes(group);
const byIndex = (a,b) => a.index-b.index;
const unique = (items,message) => { assert.equal(items.length,1,message); return items[0]; };
const logicalBox = lines => {
  const x=Math.min(...lines.map(t=>t.box.x)),y=Math.min(...lines.map(t=>t.box.y));
  return {x,y,w:Math.max(...lines.map(t=>right(t.box)))-x,h:Math.max(...lines.map(t=>bottom(t.box)))-y};
};
const matches = (t,value) => sameWrappedLabel(t.labelParts,[String(value)]);
const label = (texts,value,message) => unique(texts.filter(t=>matches(t,value)),message+' '+JSON.stringify(value));
const isPaint = color => !['none','transparent'].includes(color);
const opaqueFill = s => isPaint(s.fill)&&s.opacity*s.fillOpacity===1;
const stroke = s => isPaint(s.stroke)&&s.strokeWidth>0&&s.opacity*s.strokeOpacity>0;
const hex = value => {
  const v=value.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#'+[...v.slice(1)].map(c=>c+c).join('');
  if(v==='black')return '#000000';
  if(v==='lightgrey'||v==='lightgray')return '#d3d3d3';
  const rgb=/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(v);
  assert.ok(rgb,'Unsupported chart paint '+value);
  return '#'+rgb.slice(1).map(v=>Number(v).toString(16).padStart(2,'0')).join('');
};
const sameFill = (a,b) => isPaint(a.fill)&&isPaint(b.fill)&&hex(a.fill)===hex(b.fill);
const mix = (a,b,f) => [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];
const straight = s => s.tag==='path'&&s.commands.map(c=>c.op).join('')==='ML'&&stroke(s);
const readsInDirection = ({matrix:[a,b,c,d]},up=false) =>
  up?near(a,0)&&near(b,-1)&&near(c,1)&&near(d,0):near(a,1)&&near(b,0)&&near(c,0)&&near(d,1);

function scene(data) {
  const [x,y,w,h]=data.viewBox,viewport={x,y,w,h};
  const texts=[...Map.groupBy(data.texts,t=>t.index).values()].map(lines=>({...lines[0],box:logicalBox(lines),lines}));
  /** @type {Mark[]} */
  const marks=[];
  const textMark=(t,role)=>{
    for(const line of t.lines){
      const b=line.box,kind=role+' label: '+line.text;
      assert.ok(b.w>0&&b.h>0&&contains(viewport,b,1),'Clipped or empty '+kind);
      assert.ok(line.opacity*line.fillOpacity===1,'Hidden '+kind);
      assert.ok(!data.shapes.some(s=>s.index>t.index&&s.tag==='rect'&&opaqueFill(s)&&contains(s.box,b)), 'Covered '+kind);
      const colors=new Set(line.runs.filter(r=>r.text.trim()&&r.width>0).map(r=>hex(r.color)));
      assert.ok(colors.size,'Missing ink '+kind);
      for(const exactColor of colors)marks.push({point:center(b),kind,exactColor,region:b});
    }
  };
  const clear=(shape,p,ignore=[])=>!texts.some(t=>t.index>shape.index&&t.opacity*t.fillOpacity>0&&inBox(t.box,p,2))&&
    !data.shapes.some(s=>s.index>shape.index&&!ignore.includes(s)&&s.paintBounds&&
      ((isPaint(s.fill)&&s.tag!=='line'&&s.opacity*s.fillOpacity>0)||stroke(s))&&inBox(s.paintBounds,p,2+(stroke(s)?s.strokeWidth/2:0)));
  const fillMark=(shape,kind)=>{
    assert.ok(opaqueFill(shape),'Missing opaque fill for '+kind);
    // Backings are often labelled at the center. A Journey actor's next dot can overlap its rim.
    const b=shape.box,candidates=(shape.tag==='circle'?[[.5,.5],[.38,.5],[.5,.35]]:[[.5,.5],[.25,.5],[.75,.5],[.5,.75]]);
    const point=candidates.map(([x,y])=>[b.x+b.w*x,b.y+b.h*y]).find(p=>clear(shape,p));
    assert.ok(point&&inBox(viewport,point),'No exposed fill for '+kind);
    marks.push({point,kind,exactColor:hex(shape.fill),region:{x:point[0]-1.5,y:point[1]-1.5,w:3,h:3}});
  };
  const strokeMark=(shape,background,kind)=>{
    const points=(shape.strokeSamples.length>=2?shape.strokeSamples:[.25,.5,.75].map(f=>mix(...shape.endpoints,f)))
      .filter(p=>inBox(viewport,p)&&clear(shape,p));
    assert.ok(stroke(shape)&&points.length>=2,'Missing exposed stroke for '+kind);
    marks.push({point:points[0],kind,color:hex(shape.stroke),background:hex(background),strokePoints:points});
  };
  return {texts,shapes:data.shapes,marks,textMark,fillMark,strokeMark,clear};
}

function pie(c,{texts,shapes,marks,textMark,fillMark,clear}) {
  assert.equal(typeof c.showData,'boolean','Missing Pie showData expectation');
  const rim=unique(shapes.filter(s=>s.tag==='circle'&&s.fill==='none'),'Missing Pie outline');
  const origin=center(rim.box),tau=2*Math.PI;
  const swatches=shapes.filter(s=>s.tag==='rect').sort((a,b)=>a.box.y-b.box.y);
  assert.equal(swatches.length,c.slices.length,'Wrong Pie legend row count');
  const slots=swatches.slice(0,12).map(s=>hex(s.fill));
  assert.equal(new Set(slots).size,slots.length,'Indistinguishable Pie legend colors');
  const wedges=shapes.filter(s=>s.tag==='path'&&s.group===rim.group&&s.commands.some(k=>k.op==='A')).sort(byIndex);
  const total=c.slices.reduce((sum,[,value])=>sum+value,0);
  assert.ok(total>0&&Number.isFinite(total),'Missing Pie slice total');
  // The pinned renderer omits sub-one-percent slices, not their legend rows.
  const drawn=c.slices.filter(([,value])=>value/total>=.01);
  assert.equal(wedges.length,drawn.length,'Wrong Pie visible slice count');
  const used=new Set(),angle=([x,y])=>Math.atan2(y-origin[1],x-origin[0]);
  const sectors=wedges.map(shape=>{
    const arcs=shape.commands.filter(k=>k.op==='A'),start=angle(shape.endpoints[0]);
    assert.ok(arcs.every(k=>k.v[4]===1),'Reversed Pie sector');
    const span=arcs.length===2?tau:(angle(shape.endpoints[1])-start+tau)%tau;
    return {shape,start,span};
  });
  let wedgeIndex=0;
  for(const [i,[name,value]] of c.slices.entries()){
    const swatch=swatches[i],b=swatch.box,expected=c.showData?`${name} [${value}]`:name;
    const row=label(texts.filter(t=>owned(t,swatch.group)),expected,'Wrong Pie legend row'); used.add(row);
    assert.ok(b.x>right(rim.box)&&row.box.x>=right(b)&&row.box.x-right(b)<row.size&&row.y>b.y&&row.y<=bottom(b),'Detached Pie legend row '+name);
    textMark(row,'Pie legend'); fillMark(swatch,'Pie legend swatch: '+name);
    if(value/total<.01)continue;
    const {shape:wedge,start,span}=sectors[wedgeIndex++];
    assert.ok(sameFill(swatch,wedge)&&wedge.opacity*wedge.fillOpacity>0,'Wrong Pie slice/legend color: '+name);
    const mid=start+span/2,uv=[Math.cos(mid),Math.sin(mid)];
    const radius=Math.hypot(wedge.endpoints[0][0]-origin[0],wedge.endpoints[0][1]-origin[1]);
    const withinSector=t=>{
      const p=[t.x,t.y],r=Math.hypot(p[0]-origin[0],p[1]-origin[1]);
      return !used.has(t)&&owned(t,rim.group)&&r>radius*.6&&r<radius*.9&&
        Math.abs(Math.atan2(Math.sin(angle(p)-mid),Math.cos(angle(p)-mid)))<Math.min(span/2,.13);
    };
    const percent=label(texts.filter(withinSector),(100*value/total).toFixed(0)+'%','Wrong or detached Pie percentage'); used.add(percent);
    textMark(percent,'Pie percentage');
    const point=origin.map((v,j)=>v+uv[j]*radius*.45);
    assert.ok(clear(wedge,point,wedges)&&!sectors.slice(wedgeIndex).some(s=>(mid-s.start+2*tau)%tau<s.span),'Covered Pie slice sample: '+name);
    marks.push({point,kind:'Pie named slice: '+name,color:hex(wedge.fill)});
  }
  if(c.title){
    const t=label(texts.filter(t=>!used.has(t)),c.title,'Missing Pie title'); used.add(t);
    assert.ok(near(center(t.box)[0],origin[0],2)&&bottom(t.box)<rim.box.y&&rim.box.y-bottom(t.box)<=t.size,'Misplaced Pie title');
    textMark(t,'Pie title');
  }
  assert.equal(used.size,texts.length,'Unexpected Pie visible text');
}

function xy(c,{texts,shapes,textMark,fillMark,strokeMark}) {
  const segment=shapes.filter(straight);
  const fixed=(s,d)=>s.endpoints[0][d];
  const isAxis=(s,d)=>near(s.endpoints[0][d],s.endpoints[1][d])&&Math.abs(s.endpoints[1][1-d]-s.endpoints[0][1-d])>s.strokeWidth;
  const axes=d=>segment.flatMap(s=>{
    if(!isAxis(s,d))return [];
    const ticks=segment.filter(t=>t.parent===s.parent&&t.group!==s.group&&isAxis(t,1-d)&&near(t.endpoints[0][d],fixed(s,d),s.strokeWidth));
    return ticks.length>=2?[{line:s,ticks,d}]:[];
  });
  const left=unique(axes(0),'Missing or ambiguous XY left axis'),across=unique(axes(1),'Missing or ambiguous XY horizontal axis');
  const [[x,y0],[,y1]]=left.line.endpoints,[[x0,y],[x1]]=across.line.endpoints;
  assert.ok(x1>x0&&y1>y0&&near(x,x0,2)&&near(y,c.horizontal?y0:y1,2),'Wrong XY axis orientation or intersection');
  const plot={x,y:y0,w:x1-x,h:y1-y0};
  const paper=unique(shapes.filter(s=>s.tag==='rect'&&opaqueFill(s)&&contains(s.box,plot,1)),'Missing XY chart backing').fill;
  const used=new Set();
  const axis=(a,side,keys,title)=>{
    const {line,ticks,d}=a,along=1-d,parts=texts.filter(t=>owned(t,line.parent));
    const group=unique([...Map.groupBy(parts,t=>t.group).values()].filter(ts=>ts.length===ticks.length),'Missing XY '+side+' tick label group');
    const axisAt=fixed(line,d),outward=side==='bottom'?1:-1,usedTicks=new Set();
    for(const t of group){
      const tick=unique(ticks.filter(s=>near(fixed(s,along),t[along===0?'x':'y'])),'Detached XY tick label '+t.text);
      assert.ok(!usedTicks.has(tick),'Multiple XY labels share one tick'); usedTicks.add(tick);
      const p=tick.endpoints[1],a0=line.endpoints[0],a1=line.endpoints[1];
      assert.ok((p[d]-axisAt)*outward>0&&p[along]>=a0[along]&&p[along]<=a1[along]&&
        (side==='left'?right(t.box)<=p[0]+1:side==='bottom'?t.box.y>=p[1]-1:bottom(t.box)<=p[1]+1),'Wrong XY tick side '+t.text);
      used.add(t);
    }
    const authored=keys.map(value=>label(group,value,'Wrong XY '+side+' tick'));
    if(keys.every(v=>typeof v==='string')){
      const coord=along===0?'x':'y';
      assert.ok(authored.every((t,i)=>!i||t[coord]>authored[i-1][coord]),'Wrong XY category order');
    }
    assert.equal(parts.length-group.length,title?1:0,'Unexpected or missing XY '+side+' title');
    if(title){
      const t=label(parts.filter(t=>!used.has(t)),title,'Wrong XY axis title'); used.add(t);
      const [mx,my]=mix(...line.endpoints,.5);
      const positioned=side==='left'?near(t.y,my,1)&&right(t.box)<Math.min(...group.map(t=>t.box.x))
        :near(t.x,mx,1)&&(side==='bottom'?t.box.y>=Math.max(...group.map(t=>bottom(t.box)))-1:bottom(t.box)<Math.min(...group.map(t=>t.box.y)));
      assert.ok(positioned&&readsInDirection(t,side==='left'),'Misplaced XY '+side+' title '+title); textMark(t,'XY '+side+' axis title');
    }
    strokeMark(line,paper,'XY '+side+' axis');
  };
  axis(left,'left',c.horizontal?c.categories:c.range,c.horizontal?c.xTitle:c.yTitle);
  axis(across,c.horizontal?'top':'bottom',c.horizontal?c.range:c.categories,c.horizontal?c.yTitle:c.xTitle);

  const free=s=>!owned(s,left.line.parent)&&!owned(s,across.line.parent);
  const diagrams=shapes.filter(s=>free(s)&&s.paintBounds&&contains(plot,s.paintBounds,1)&&
    ((s.tag==='rect'&&s.strokeWidth===0)||(s.tag==='path'&&s.fill==='none'&&s.commands.every(k=>k.op==='M'||k.op==='L')&&stroke(s))));
  const rendered=[...Map.groupBy(diagrams,s=>s.group).values()].sort((a,b)=>byIndex(a[0],b[0]));
  const plots=c.series??[{kind:'bar'},...(c.line?[{kind:'line'}]:[])];
  assert.equal(rendered.length,plots.length,'Missing or extra XY plot');
  const symbols=shapes.filter(s=>free(s)&&s.paintBounds?.x>x1&&(s.tag==='rect'||straight(s)));
  const named=plots.filter(p=>p.name);
  assert.equal(symbols.length,named.length,'Missing or extra XY legend marker');
  const usedSymbols=new Set(),pointLabels=c.pointLabels??[];
  assert.ok(pointLabels.every(p=>p.series&&named.some(s=>s.name===p.series)),'XY point contract names an unknown series');
  for(const [i,{kind,name}] of plots.entries()){
    const group=rendered[i],head=group[0],isLine=kind==='line',expected=pointLabels.filter(p=>p.series===name);
    assert.ok(group.every(s=>s.tag===(isLine?'path':'rect'))&&(!isLine||group.length===1),'Wrong XY series kind '+(name??i));
    const ink=isLine?head.stroke:head.fill;
    if(name){
      const t=label(texts.filter(t=>!used.has(t)&&t.box.x>x1),name,'Missing XY legend label'); used.add(t);
      const symbol=unique(symbols.filter(s=>!usedSymbols.has(s)&&t.box.x>=right(s.paintBounds)&&t.box.x-right(s.paintBounds)<t.size&&near(center(s.paintBounds)[1],t.y,1)),'Detached XY legend marker '+name);
      usedSymbols.add(symbol);
      assert.ok(symbol.tag===head.tag&&hex(isLine?symbol.stroke:symbol.fill)===hex(ink),'Wrong XY legend owner '+name);
      if(isLine)strokeMark(symbol,paper,'XY line legend stroke: '+name);else fillMark(symbol,'XY bar legend swatch: '+name);
      textMark(t,'XY legend');
    }
    const labels=texts.filter(t=>owned(t,head.group));
    // Tagged Plot grammar: an authored bar point label is not drawn.
    assert.equal(labels.length,isLine?expected.length:0,'Wrong XY point label count for '+(name??kind));
    for(const p of isLine?expected:[]){
      const t=label(labels,p.text,'Misowned XY point label in '+name),at=head.endpoints[p.index];
      // Tagged XY point-label offset is ten units, above a vertical vertex or right of a horizontal one.
      const [dx,dy]=c.horizontal?[10,0]:[0,-10];
      assert.ok(at&&near(t.x,at[0]+dx)&&near(t.y,at[1]+dy)&&hex(t.color)===hex(ink),'Detached XY point label from '+name+'['+p.index+']: '+p.text);
      assert.ok(contrast(hex(t.color),hex(paper))>=4.5,'XY point label lacks readable contrast: '+p.text);
      used.add(t); textMark(t,'XY point');
    }
  }
  if(c.title){
    const t=label(texts.filter(t=>!used.has(t)),c.title,'Missing XY chart title'); used.add(t);
    const top=c.horizontal?Math.min(y,...texts.filter(s=>owned(s,across.line.parent)).map(s=>s.box.y)):y0;
    // The horizontal axis stroke begins one half-stroke right of the plot's true left boundary.
    assert.ok(near(t.x,x+plot.w/2,1)&&bottom(t.box)<top&&readsInDirection(t),'Misplaced XY chart title'); textMark(t,'XY chart title');
  }
  assert.equal(used.size,texts.length,'Unexpected XY label');
}

function quadrant(c,{texts,shapes,textMark,fillMark}) {
  const tiles=shapes.filter(s=>s.tag==='rect'),dotGroups=new Set(shapes.filter(s=>s.tag==='circle').map(s=>s.group));
  assert.equal(tiles.length,4,'Wrong Quadrant layout');
  const plot=logicalBox(tiles),[mx,my]=center(plot),used=new Set();
  for(const [i,[x,y]] of [[mx,plot.y],[plot.x,plot.y],[plot.x,my],[mx,my]].entries()){
    const tile=unique(tiles.filter(s=>near(s.box.x,x)&&near(s.box.y,y)&&near(s.box.w,plot.w/2)&&near(s.box.h,plot.h/2)),'Missing Quadrant region '+(i+1));
    const names=texts.filter(t=>owned(t,tile.group)),name=c.quadrants?.[i+1];
    assert.equal(names.length,name?1:0,'Wrong Quadrant label count in quadrant '+(i+1));
    if(!name)continue;
    const t=label(names,name,'Wrong label in Quadrant '+(i+1)); used.add(t);
    assert.ok(contains(tile.box,t.box,1)&&near(t.x,center(tile.box)[0],1)&&
      (c.points?.length?t.box.y<y+t.size:near(center(t.box)[1],center(tile.box)[1],1)),'Detached Quadrant region label '+name);
    textMark(t,'Quadrant region'); fillMark(tile,'Quadrant region fill: '+name);
  }
  for(const t of texts)if(dotGroups.has(t.group))used.add(t); // The existing oracle owns named points.
  for(const axis of ['x','y']){
    const [start,end]=c.axes[axis];
    for(const [i,name] of [start,end].entries()){
      if(!name)continue;
      const value=name+(!i&&!end&&c.openAxisArrows?.includes(axis)?' ⟶':'');
      const xAxis=axis==='x',xBottom=!!c.points?.length;
      const coord=xAxis?plot.x+plot.w*(end?(i?.75:.25):0):bottom(plot)-plot.h*(end?(i?.75:.25):0);
      const t=label(texts.filter(t=>!used.has(t)&&(xAxis?t.box.y>=bottom(plot)||bottom(t.box)<=plot.y:right(t.box)<=plot.x)),value,'Missing Quadrant '+axis+' axis '+(i?'end':'start'));
      const beside=xAxis?(xBottom?t.box.y>=bottom(plot):bottom(t.box)<=plot.y):right(t.box)<=plot.x;
      // The pinned defaults leave five units each for chart and label padding.
      const crossAxis=xAxis?(xBottom?bottom(plot)+10:plot.y-t.size-10):plot.x-t.size-10;
      assert.ok(beside&&readsInDirection(t,!xAxis)&&near(xAxis?t.x:t.y,coord,1)&&near(xAxis?t.y:t.x,crossAxis,1),
        'Misplaced Quadrant '+axis+' axis '+(i?'end':'start')+' '+value);
      used.add(t); textMark(t,'Quadrant '+axis+' axis '+(i?'end':'start'));
    }
  }
  if(c.title)used.add(label(texts.filter(t=>!used.has(t)),c.title,'Missing Quadrant title'));
  assert.equal(used.size,texts.length,'Unexpected Quadrant axis or quadrant label');
}

function journey(c,{texts,shapes,textMark,fillMark}) {
  const rects=shapes.filter(s=>s.tag==='rect'),dots=shapes.filter(s=>s.tag==='circle'&&near(s.box.w,14)&&near(s.box.h,14));
  const taskBoxes=c.tasks.map(task=>{
    const t=label(texts,task.name,'Missing Journey task');
    const box=unique(rects.filter(r=>owned(t,r.group)&&contains(r.box,t.box,1)),'Missing or detached Journey task box '+task.name);
    assert.ok(near(t.x,center(box.box)[0],1),'Misplaced Journey task label '+task.name);
    textMark(t,'Journey task'); fillMark(box,'Journey task tile: '+task.name);
    return box;
  });
  assert.ok(taskBoxes.every((s,i)=>!i||(right(taskBoxes[i-1].box)<s.box.x&&near(taskBoxes[i-1].box.y,s.box.y))),'Wrong Journey task order');
  const runs=[];
  for(const [i,{section}] of c.tasks.entries()){
    if(i&&c.tasks[i-1].section===section){if(section)runs.at(-1).last=taskBoxes[i];}
    else if(section)runs.push({section,first:taskBoxes[i],last:taskBoxes[i]});
  }
  const bands=rects.filter(r=>!taskBoxes.includes(r));
  assert.equal(bands.length,runs.length,'Wrong Journey painted section count');
  for(const {section,first,last} of runs){
    const band=unique(bands.filter(r=>near(r.box.x,first.box.x)&&near(right(r.box),right(last.box))&&bottom(r.box)<first.box.y),'Journey section does not span its tasks: '+section);
    const t=label(texts.filter(t=>owned(t,band.group)),section,'Misowned Journey section label');
    assert.ok(contains(band.box,t.box,1)&&near(t.x,center(band.box)[0],1),'Detached Journey section label '+section);
    for(const task of taskBoxes.filter(s=>s.box.x>=first.box.x&&right(s.box)<=right(last.box)))assert.ok(sameFill(task,band),'Wrong Journey task/section band color: '+section);
    textMark(t,'Journey section'); fillMark(band,'Journey section band: '+section);
  }
  const legend=new Map(),used=new Set();
  for(const name of new Set(c.tasks.flatMap(t=>t.actors))){
    const t=label(texts,name,'Missing Journey actor legend label');
    const dot=unique(dots.filter(s=>owned(t,s.group)&&!taskBoxes.some(r=>s.group===r.group)),'Missing Journey actor legend circle '+name);
    assert.ok(t.box.x>right(dot.box)&&near(bottom(t.box),bottom(dot.box),t.size/2),'Detached Journey actor legend row '+name);
    legend.set(name,dot); used.add(dot); textMark(t,'Journey actor legend'); fillMark(dot,'Journey actor legend dot: '+name);
  }
  const actorColors=[...legend.values()].slice(0,6).map(s=>hex(s.fill));
  assert.equal(new Set(actorColors).size,actorColors.length,'Indistinguishable Journey actor colors');
  for(const [i,{name,actors}] of c.tasks.entries()){
    const box=taskBoxes[i],actual=dots.filter(s=>owned(s,box.group)).sort((a,b)=>a.box.x-b.box.x);
    assert.equal(actual.length,actors.length,'Wrong Journey actor circle count for '+name);
    for(const [j,actor] of actors.entries()){
      const dot=actual[j],[x,y]=center(dot.box);
      // Dots straddle the top edge and may overlap each other: the fixed pitch is smaller than their diameter.
      assert.ok(near(y,box.box.y)&&near(x,box.box.x+14+j*10)&&sameFill(dot,legend.get(actor)),'Misowned or detached Journey actor '+actor+' on '+name);
      used.add(dot); fillMark(dot,'Journey actor dot: '+name+' / '+actor);
    }
  }
  assert.equal(used.size,dots.length,'Unexpected orphan Journey actor circle');
}

/** Return additional marks for the fixture contracts; leave legacy numerical/point checks intact. */
export function chartLabelVerdict(fixture,geometry) {
  let check;
  if(fixture.family==='pie'&&fixture.slices)check=pie;
  if(fixture.family==='xychart'&&fixture.categories&&Object.hasOwn(fixture,'title'))check=xy;
  if(fixture.family==='quadrantChart'&&fixture.axes)check=quadrant;
  if(fixture.family==='journey'&&fixture.tasks)check=journey;
  if(!check)return [];
  const context=scene(geometry);
  check(fixture,context);
  return context.marks;
}
