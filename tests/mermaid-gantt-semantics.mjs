// Gantt qualification compares painted rows and calendar geometry with authored fixture data.
import assert from 'node:assert/strict';

const HOUR=3600000, DAY=24*HOUR;
const weekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
// Bundled, non-compact standalone layout (diagram-gantt/layout/{metrics,parts}.js).
// Neither a task width nor a tick being tested calibrates the time scale.
const WIDTH=1200, LEFT=75, PLOT=WIDTH-2*LEFT, TOP=50, GRID_TOP=35, ROW=24, BAR=20;
const iso=t=>new Date(t).toISOString().slice(0,10);
const weekday=t=>weekdays[new Date(t).getUTCDay()];
function date(value,format='YYYY-MM-DD') {
  assert.ok(['YYYY-MM-DD','DD-MM-YYYY'].includes(format),'Gantt fixture date format');
  const written=format==='DD-MM-YYYY'?value.replace(/^(\d\d)-(\d\d)-(\d{4})$/,'$3-$2-$1'):value;
  const t=Date.parse(written+'T00:00:00Z');
  assert.ok(Number.isFinite(t)&&iso(t)===written,'Gantt invalid fixture date '+value);
  return t;
}
function matchesDay(values,t,format,weekend) {
  const d=iso(t), inFormat=format==='DD-MM-YYYY'?d.split('-').reverse().join('-'):d;
  const day=weekday(t);
  return values?.some(v=>v===d||v===inFormat||v===day||(v==='weekends'&&
    (weekend==='friday'?['friday','saturday']:['saturday','sunday']).includes(day)))??false;
}
const excluded=(c,t)=>!matchesDay(c.includes,t,c.dateFormat,c.weekend)&&matchesDay(c.excludes,t,c.dateFormat,c.weekend);
function calendar(c) {
  assert.ok(Array.isArray(c.tasks),'Gantt missing independent task contract');
  const byId=new Map(c.tasks.filter(t=>t.id!==undefined).map(t=>[t.id,t]));
  const resolved=new Map(), active=new Set();
  const resolve=t=>{
    assert.ok(t&&!active.has(t),'Gantt fixture has an unknown or cyclic dependency');
    if(resolved.has(t))return resolved.get(t);
    active.add(t);
    const start=t.after?Math.max(...t.after.map(id=>resolve(byId.get(id)).end)):date(t.start,c.dateFormat);
    const units={d:DAY,h:HOUR,m:HOUR/60};
    const duration=t.duration&&t.duration.value*units[t.duration.unit];
    const written=t.writtenEnd??t.end;
    const boundary=t.exclusiveEnd===undefined?undefined:date(t.exclusiveEnd);
    const end=t.until?Math.min(...t.until.map(id=>resolve(byId.get(id)).start)):
      written?date(written,c.dateFormat)+(c.inclusiveEndDates?DAY:0):boundary??start+duration;
    assert.ok(Number.isFinite(start)&&Number.isFinite(end),'Gantt unresolved fixture dates for '+t.name);
    if(boundary!==undefined)assert.equal(end,boundary,'Gantt inconsistent exclusive end for '+t.name);
    if(t.duration){
      assert.ok(Number.isFinite(duration)&&duration>=0,'Gantt invalid duration for '+t.name);
      let elapsed=end-start;
      if(c.excludes?.length){
        assert.ok(boundary!==undefined&&elapsed>=0&&elapsed/DAY<=366,'Gantt missing bounded work-day expectation');
        for(let d=start;d<end;d+=DAY)if(excluded(c,d))elapsed-=DAY;
      }
      assert.equal(elapsed,duration,'Gantt wrong working duration for '+t.name);
    }
    const paintEnd=t.paintEnd===undefined?end:date(t.paintEnd);
    assert.ok(t.paintEnd===undefined||(paintEnd>=start&&paintEnd<=end),'Gantt invalid painted end '+t.name);
    const interval={...t,key:t.id??t.name,start,end,paintEnd,tags:t.tags??[]};
    resolved.set(t,interval);active.delete(t);return interval;
  };
  const tasks=c.tasks.map(resolve);
  return {tasks,start:Math.min(...tasks.map(t=>t.start)),end:Math.max(...tasks.map(t=>t.end))};
}
function axisTicks(c,{start,end,tasks}) {
  if(!tasks.length)return [];
  const ticks=[],format=c.axisFormat??'%Y-%m-%d';
  assert.ok(['%Y-%m-%d','%m-%d'].includes(format),'Gantt fixture axis format');
  assert.ok(end>start&&(end-start)/DAY<=366,'Gantt invalid fixture domain');
  const add=t=>ticks.push({time:t,label:iso(t).slice(format==='%m-%d'?5:0)});
  if(c.tickInterval){
    const {count,unit}=c.tickInterval;
    assert.ok(count===1&&['day','week'].includes(unit),'Gantt fixture needs a supported tick interval');
    if(unit==='week')assert.ok(weekdays.includes(c.weekday),'Gantt fixture needs an explicit weekday');
    for(let t=Math.ceil(start/DAY)*DAY;t<=end;t+=DAY)if(unit==='day'||weekday(t)===c.weekday)add(t);
  }else{
    const step=c.ganttAutoTickHours*HOUR;
    assert.ok(Number.isFinite(step)&&step>0&&(end-start)/step<=366,'Gantt missing bounded automatic tick contract');
    for(let t=Math.ceil(start/step)*step;t<=end;t+=step)add(t);
  }
  return ticks;
}

// Merge with ordinary fixture labels so the installed pixel checks also test tick glyphs.
export const ganttTickLabels=c=>[...new Set(axisTicks(c,calendar(c)).map(t=>t.label))];

const mid=b=>[b.x+b.w/2,b.y+b.h/2];
const right=b=>b.x+b.w;
const bottom=b=>b.y+b.h;
const near=(a,b)=>Math.abs(a-b)<.51;
const inside=(b,[x,y],pad=0)=>b&&x>=b.x-pad&&x<=right(b)+pad&&y>=b.y-pad&&y<=bottom(b)+pad;
const between=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
function only(items,message) {assert.equal(items.length,1,'Gantt '+message);return items[0];}
const ink=s=>s&&s!=='none'&&s!=='transparent';
const colors={lightgrey:'#d3d3d3',grey:'#808080',red:'#ff0000',white:'#ffffff'};
const hex=color=>colors[color]??color;
// Pinned default/dark Gantt theme rules, not colors learned from the bars under test.
const themes={
  '#333333':{paper:'#fcfbf8',band:'#f9ffec',base:'#ececff',border:'#c9c9d9',active:'#ffffff',done:'#d3d3d3'},
  '#cccccc':{paper:'#202123',band:'#201f1f',base:'#1f2020',border:'#4c4d4d',active:'#595c5c',done:'#474949'}
};
function mix(back,front,opacity) {
  return '#'+[1,3,5].map(i=>Math.round(parseInt(back.slice(i,i+2),16)*(1-opacity)+parseInt(front.slice(i,i+2),16)*opacity).toString(16).padStart(2,'0')).join('');
}
function extendsOver(s,p,pad=0) {
  if(s.tag!=='line')return inside(s.box,p,pad);
  const [a,b]=s.points;
  return a&&b&&Math.abs(a[0]-p[0])<=pad&&p[1]>=Math.min(a[1],b[1])-pad&&p[1]<=Math.max(a[1],b[1])+pad;
}

export function ganttVerdict(c,{texts,shapes,viewBox}) {
  const expected=calendar(c),{tasks,start,end}=expected;
  if(!tasks.length){
    assert.equal(shapes.length,0,'Gantt settings-only source must not draw tasks, axes or exclusions');
    assert.equal(texts.length,0,'Gantt settings-only source must not draw labels');
    return [];
  }
  assert.equal(c.todayMarker,null,'Gantt schedule fixture must explicitly disable todayMarker');
  const ticks=axisTicks(c,expected),x=t=>LEFT+Math.round(PLOT*(t-start)/(end-start));
  const plain=tasks.filter(t=>!t.tags.includes('vert')),marks=[],used=new Set();
  const plotBottom=TOP+ROW*plain.length;
  const viewport={x:viewBox[0],y:viewBox[1],w:viewBox[2],h:viewBox[3]};
  const rects=shapes.filter(s=>s.tag==='rect'),lines=shapes.filter(s=>s.tag==='line');
  assert.equal(shapes.length,rects.length+lines.length,'Gantt unexpected schedule primitive');
  const bars=rects.filter(s=>ink(s.stroke)),bands=rects.filter(s=>!ink(s.stroke)&&near(s.box.x,0));
  const shades=rects.filter(s=>!bars.includes(s)&&!bands.includes(s));
  assert.equal(bars.length,tasks.length,'Gantt wrong task shape count');
  assert.equal(bands.length,plain.length,'Gantt wrong row band count');
  assert.equal(lines.length,ticks.length*(c.topAxis?2:1),'Gantt missing/extra grid line or unexpected today marker');
  const theme=themes[texts.find(t=>lines.some(s=>s.group===t.group))?.color];
  assert.ok(theme,'Gantt missing light/dark calendar ink');
  const clear=(shape,p,pad=.25)=>inside(viewport,p,-pad)&&
    !texts.some(t=>ink(t.color)&&inside(t.box,p,pad))&&
    !shapes.some(s=>s.index>shape.index&&s.opacity>0&&
      ((ink(s.fill)&&s.fillOpacity>0&&s.tag!=='line'&&extendsOver(s,p,pad))||
       (ink(s.stroke)&&s.strokeOpacity>0&&extendsOver(s,p,pad+s.strokeWidth/2))));
  const paperAt=p=>{
    let color=shades.some(s=>inside(s.box,p))?'#eeeeee':theme.paper;
    const band=bands.find(s=>inside(s.box,p));
    if(band)color=mix(color,hex(band.fill),band.opacity);
    return color;
  };
  const stroke=(shape,kind,candidates,background,outerBackground)=>{
    const strokePoints=candidates.filter(p=>clear(shape,p)).slice(0,4);
    assert.ok(strokePoints.length>=2,'Gantt no unoccluded '+kind+' paint');
    marks.push({point:strokePoints[0],kind:'Gantt '+kind,strokePoints,color:hex(shape.stroke),
      background:background??paperAt(strokePoints[0]),...(outerBackground?{outerBackground}:{})});
  };
  const visibleText=t=>{
    assert.ok(t.opacity>0&&t.fillOpacity>0&&ink(t.color)&&t.box.w>0&&t.box.h>0&&
      inside(viewport,[t.box.x,t.box.y],1)&&inside(viewport,[right(t.box),bottom(t.box)],1),'Gantt hidden or clipped label '+t.text);
    used.add(t);return t;
  };
  const label=name=>visibleText(only(texts.filter(t=>t.text===name),'missing/duplicate label '+name));

  // Every section's source rows are contiguous. Vertical markers have no row band.
  const sections=c.ganttSections??[];
  if(sections.length)assert.deepEqual(sections.flatMap(([,keys])=>keys),tasks.map(t=>t.key),'Gantt section task membership/order');
  for(const [row,t] of plain.entries()){
    const y=TOP+row*ROW, cy=y+BAR/2;
    const band=only(bands.filter(s=>near(s.box.y,y-2)),'missing or displaced row band for '+t.name);
    const slot=sections.findIndex(([,keys])=>keys.includes(t.key));
    assert.ok(near(band.box.w,WIDTH-LEFT/2)&&near(band.box.h,ROW)&&band.opacity===.2&&band.fillOpacity===1&&
      hex(band.fill)===(slot===1?'#ffffff':theme.band),'Gantt wrong section band for '+t.name);
    const shape=only(bars.filter(s=>near(mid(s.box)[1],cy)),'missing or displaced task geometry for '+t.name);
    const b=shape.box, text=label(t.name),milestone=t.tags.includes('milestone');
    assert.ok(text.group===shape.group&&near(text.y,y+13.5),'Gantt misplaced task label '+t.name);
    const style=t.tags.includes('active')?[theme.active,theme.base]:t.tags.includes('done')?[theme.done,'#808080']:
      t.tags.includes('crit')?['#ff0000','#ff8888']:[theme.base,theme.border];
    assert.deepEqual([hex(shape.fill),hex(shape.stroke)],style,'Gantt wrong task status paint '+t.name);
    assert.ok(shape.opacity===1&&shape.fillOpacity===1&&shape.strokeOpacity===1&&shape.strokeWidth===2,'Gantt hidden task paint '+t.name);
    const from=x(t.start),to=x(t.paintEnd),anchor=milestone?(x(t.start)+x(t.end))/2:undefined;
    const left=milestone?anchor-BAR/2:from, endX=milestone?anchor+BAR/2:to;
    assert.ok((near(text.x,(left+endX)/2)&&text.box.x>=left-1&&right(text.box)<=endX+1)||
      (near(text.x,endX+5)&&text.box.x>=endX+3)||(near(text.x,left-5)&&right(text.box)<=left-3),'Gantt task label detached from its dates: '+t.name);
    if(milestone){
      const size=BAR*.8/Math.SQRT2;
      const diamond=[[anchor,cy-size],[anchor+size,cy],[anchor,cy+size],[anchor-size,cy]];
      assert.ok(shape.points.length===4&&diamond.every(([px,py])=>shape.points.some(p=>near(px,p[0])&&near(py,p[1])))&&text.fontStyle==='italic',
        'Gantt missing, displaced or unrotated milestone '+t.name);
      stroke(shape,'milestone '+t.name,diamond.map((p,i)=>between(p,diamond[(i+1)%4],.5)),style[0],paperAt(mid(b)));
    }else{
      assert.ok(near(b.x,from)&&near(right(b),Math.max(from,to))&&near(b.y,y)&&near(b.h,BAR)&&
        shape.points.length===4&&shape.points.every(([px,py])=>(near(px,b.x)||near(px,right(b)))&&(near(py,b.y)||near(py,bottom(b)))),
        'Gantt wrong task dates/width for '+t.name);
      // The authored Window ends before it starts. A zero-width SVG rect has no paint.
      if(to>=from&&t.paintEnd>t.start){
        const candidates=[b.x,right(b)].flatMap(at=>[.2,.4,.6,.8].map(f=>[at,b.y+b.h*f]));
        stroke(shape,'task '+t.name,candidates,style[0],paperAt([b.x,b.y+b.h/2]));
      }
    }
  }
  const verticals=[];
  for(const t of tasks.filter(t=>t.tags.includes('vert'))){
    const text=label(t.name),shape=only(bars.filter(s=>s.box.h>BAR*2&&near(s.box.x,x(t.start))),'missing or shifted vertical marker '+t.name);
    const b=shape.box;verticals.push(shape);
    assert.ok(near(b.y,GRID_TOP)&&near(b.w,1.6)&&near(b.h,ROW*plain.length+40)&&text.group===shape.group&&
      near(text.x,b.x)&&near(mid(text.box)[0],b.x)&&near(text.y,plotBottom+45),'Gantt detached vertical marker or label '+t.name);
    assert.deepEqual([hex(shape.fill),hex(shape.stroke),shape.opacity,shape.fillOpacity,shape.strokeOpacity,shape.strokeWidth],
      [theme.base,theme.border,1,1,1,2],'Gantt missing vertical marker ink');
    stroke(shape,'vertical marker '+t.name,[.13,.29,.48,.67,.84,.93].map(f=>[b.x,b.y+b.h*f]),theme.base,theme.paper);
  }
  for(const [name,keys] of sections){
    const owned=plain.flatMap((t,i)=>keys.includes(t.key)?[i]:[]),t=label(name);
    assert.ok(owned.length&&right(t.box)<LEFT&&Math.abs(mid(t.box)[1]-(TOP+(owned[0]+owned.at(-1)+1)*ROW/2))<5,
      'Gantt section label outside its rows: '+name);
  }
  if(c.ganttTitle){
    const t=label(c.ganttTitle);
    assert.ok(near(t.x,WIDTH/2)&&near(mid(t.box)[0],t.x)&&bottom(t.box)<GRID_TOP,'Gantt chart title not above the calendar');
  }

  const run=[],dates=[],included=[];
  for(let t=start;t<end;t+=DAY){
    if(matchesDay(c.includes,t,c.dateFormat,c.weekend))included.push(iso(t));
    if(!excluded(c,t))continue;
    dates.push(iso(t));
    if(run.at(-1)?.[1]===t)run.at(-1)[1]+=DAY;else run.push([t,t+DAY]);
  }
  assert.deepEqual(dates,c.excludedDates??[],'Gantt wrong excluded calendar days');
  assert.deepEqual(included,c.includedDates??[],'Gantt wrong included calendar days');
  assert.equal(shades.length,run.length,'Gantt missing or additional exclusion band');
  for(const [from,to] of run){
    const name=iso(from),shape=only(shades.filter(s=>near(s.box.x,x(from))),'excluded days drawn on the wrong dates: '+name);
    const b=shape.box;
    assert.ok(near(right(b),x(to))&&near(b.y,GRID_TOP)&&near(bottom(b),plotBottom)&&shape.opacity===1&&shape.fillOpacity===1&&shape.fill==='#eeeeee',
      'Gantt incorrect excluded band extent/ink: '+name);
    const point=[.31,.41,.61,.71].map(f=>[b.x+b.w*f,GRID_TOP+5]).find(p=>clear(shape,p,2.5));
    assert.ok(point,'Gantt no unoccluded exclusion paint: '+name);
    marks.push({point,kind:'Gantt excluded '+name,exactColor:'#eeeeee',region:{x:point[0]-.5,y:point[1]-.5,w:1,h:1}});
  }

  const axis=(top)=>{
    const tickY=top?TOP-3:plotBottom+13,lo=top?TOP:GRID_TOP,hi=top?plotBottom+15:plotBottom;
    const row=texts.filter(t=>near(t.y,tickY)).toSorted((a,b)=>a.x-b.x);
    assert.equal(row.length,ticks.length,'Gantt wrong '+(top?'top':'bottom')+' tick count');
    assert.equal(new Set(row.map(t=>t.layer)).size,1,'Gantt disconnected axis groups');
    for(const [i,t] of row.entries()){
      const tick=ticks[i],at=x(tick.time);visibleText(t);
      assert.ok(t.text===tick.label&&near(t.x,at)&&near(mid(t.box)[0],at),'Gantt wrong tick date/format/position: '+tick.label);
      const line=only(lines.filter(s=>s.group===t.group&&s.layer===t.layer),'missing or misowned grid line '+tick.label);
      assert.ok(line.points.length===2&&line.points.every(p=>near(p[0],at))&&near(Math.min(...line.points.map(p=>p[1])),lo)&&
        near(Math.max(...line.points.map(p=>p[1])),hi)&&hex(line.stroke)==='#d3d3d3'&&line.opacity===.8&&line.strokeOpacity===1&&line.strokeWidth===1,
        'Gantt misplaced or invisible grid line '+tick.label);
      // An authored vert marker can completely cover the rule at its own date.
      // That tick still must have a visible label and structurally correct line.
      if(verticals.some(s=>extendsOver(s,[at,lo+1],s.strokeWidth/2)&&bottom(s.box)>=hi))continue;
      const ys=top?[plotBottom+1.5,plotBottom+2.5,plotBottom+3.5,plotBottom+4.5]:[36.5,37.5,38.5,40.5,43.5,46.5];
      stroke(line,(top?'top':'bottom')+' tick '+tick.label,ys.map(y=>[at,y]),undefined,paperAt([at-1,ys[0]]));
    }
  };
  axis(false);if(c.topAxis)axis(true);
  assert.equal(used.size,texts.length,'Gantt unexpected chart text');
  return marks;
}
