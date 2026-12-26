// Geometry readers used only by automation. No engine models or output snapshots are oracles.
import assert from 'node:assert/strict';
import { sameWrappedLabel } from './mermaid-labels.mjs';
import { graphVerdict } from './mermaid-graph-semantics.mjs';
import { ganttVerdict, ganttTickLabels } from './mermaid-gantt-semantics.mjs';
import { radarVerdict, eventModelVerdict } from './mermaid-radar-event-semantics.mjs';
import { chartLabelVerdict } from './mermaid-chart-label-semantics.mjs';
import { ink, crop } from './r5a-display.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { builtinIcons } from '../node_modules/@mermaid-js/diagram-architecture/dist/render/builtins.js';

// Pinned artwork constants, not a snapshot produced by Mermaid's renderer.
assert.equal(createHash('sha256').update(readFileSync(new URL('../node_modules/@mermaid-js/diagram-architecture/dist/render/builtins.js',import.meta.url))).digest('hex'),'ec012e2cb54258da486ad883f7b3de5d3bd553ca7793f92a0413c3f6b6687e60');
const architectureArt=builtinIcons();
const artLeaves=art=>art.tag==='g'?art.children.flatMap(artLeaves):[art];
export function architectureIconSVG(name){
  const serialize=n=>typeof n==='string'?n:`<${n.tag} ${Object.entries(n.attrs).map(([k,v])=>`${k}="${String(v).replaceAll('&','&amp;').replaceAll('"','&quot;')}"`).join(' ')}>${(n.children??[]).map(serialize).join('')}</${n.tag}>`;
  assert.ok(architectureArt.has(name));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" font-family="system-ui, sans-serif">${serialize(architectureArt.get(name)).replace(/font-family="[^"]*"/g,'font-family="system-ui, sans-serif"')}</svg>`;
}

// Runs in the opaque test frame against the displayed inert image's serialized SVG.
export function inspectDiagramSVG(svg) {
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=doc.documentElement;
  const number=s=>(s??'').match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number)??[];
  const attr=(n,k,fallback)=>{for(let p=n;p;p=p.parentElement)if(p.hasAttribute(k)&&p.getAttribute(k)!=='inherit')return p.getAttribute(k);return fallback;};
  const paint=(n,k,fallback)=>{const value=attr(n,k,fallback);if(value!=='currentColor')return value;for(let p=n;p;p=p.parentElement){const color=p.getAttribute('color');if(color&&color!=='currentColor'&&color!=='inherit')return color;}return 'black';};
  const matrix=n=>{
    const parents=[];for(let p=n;p;p=p.parentElement)parents.unshift(p);
    let m=new DOMMatrix();
    for(const p of parents)for(const t of (p.getAttribute('transform')??'').matchAll(/(translate|rotate|scale)\(([^()]*)\)/g)){
      const v=number(t[2]);
      if(t[1]==='translate')m=m.translate(v[0],v[1]??0);
      else if(t[1]==='scale')m=m.scale(v[0],v[1]??v[0]);
      else m=m.translate(v[1]??0,v[2]??0).rotate(v[0]).translate(-(v[1]??0),-(v[2]??0));
    }
    return m;
  };
  const point=(m,x,y)=>{const p=m.transformPoint({x,y});return [p.x,p.y];};
  const bounds=(m,x,y,w,h)=>{const ps=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(p=>point(m,...p)),xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);return {x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};};
  const all=[...root.querySelectorAll('*')],index=n=>all.indexOf(n);
  const ancestors=n=>{const out=[];for(let p=n.parentElement;p&&p!==root;p=p.parentElement)out.push(index(p));return out;};
  const ownership=n=>{
    const groups=[];let opacity=1;
    for(let p=n;p;p=p.parentElement){opacity*=Number(p.getAttribute('opacity')??1);if(p!==n&&p.localName==='g')groups.unshift(p);}
    return {layer:index(groups[0]),owner:groups.slice(1).map(g=>[...g.parentElement.children].filter(p=>p.localName==='g').indexOf(g)),opacity,
      fillOpacity:Number(attr(n,'fill-opacity','1')),strokeOpacity:Number(attr(n,'stroke-opacity','1'))};
  };
  const ctx=document.createElement('canvas').getContext('2d');
  const texts=[...root.querySelectorAll('text')].flatMap(n=>{
    // Positioned tspans start lines; unpositioned style spans continue the same
    // anchored text chunk. Measuring every span at x=0 falsely overlaps Markdown.
    const chunks=[];let current,x=0,y=0;
    const visit=e=>{
      if(e===n||['x','y','dx','dy'].some(k=>e.hasAttribute(k))){
        x=e.hasAttribute('x')?Number(e.getAttribute('x')):x;y=e.hasAttribute('y')?Number(e.getAttribute('y')):y;
        x+=Number(e.getAttribute('dx')??0);y+=Number(e.getAttribute('dy')??0);
        current={element:e,x,y,runs:[]};chunks.push(current);
      }
      for(const child of e.childNodes){
        if(child.nodeType===1){visit(child);continue;}
        if(child.nodeType!==3||!child.textContent)continue;
        const rawText=child.textContent,size=Number(attr(e,'font-size','16')),weight=attr(e,'font-weight','normal'),fontStyle=attr(e,'font-style','normal');
        ctx.font=`${fontStyle} ${weight} ${size}px system-ui`;const metrics=ctx.measureText(rawText);
        const baseline=attr(e,'dominant-baseline','auto');
        // SVG middle uses x-height, not the painted glyph's center. Advance width also omits overhangs.
        const shift=baseline==='middle'?ctx.measureText('x').actualBoundingBoxAscent/2:baseline==='central'?(metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2:baseline==='hanging'?metrics.fontBoundingBoxAscent*.8:baseline==='text-before-edge'?metrics.fontBoundingBoxAscent:baseline==='text-after-edge'?-metrics.fontBoundingBoxDescent:0;
        const glyph={left:x-metrics.actualBoundingBoxLeft,right:x+metrics.actualBoundingBoxRight,top:y+shift-metrics.actualBoundingBoxAscent,bottom:y+shift+metrics.actualBoundingBoxDescent};
        current.runs.push({rawText,text:rawText.replaceAll('\u00a0',' '),size,weight,fontStyle,color:paint(e,'fill','black'),metrics,glyph});x+=metrics.width;
      }
    };
    visit(n);
    const lines=chunks.filter(c=>c.runs.length).map(c=>{
      const e=c.element,m=matrix(e),anchor=attr(e,'text-anchor','start'),baseline=attr(e,'dominant-baseline','auto');
      const width=c.runs.reduce((s,r)=>s+r.metrics.width,0),height=Math.max(...c.runs.map(r=>r.metrics.actualBoundingBoxAscent+r.metrics.actualBoundingBoxDescent));
      const layoutTop=Math.min(...c.runs.map(({metrics:t,size})=>baseline==='text-before-edge'?c.y+t.fontBoundingBoxAscent-t.actualBoundingBoxAscent:baseline==='hanging'?c.y+size*.2-t.actualBoundingBoxAscent*.2:baseline==='middle'||baseline==='central'?c.y-height/2:c.y-t.actualBoundingBoxAscent));
      const glyphs=c.runs.map(r=>r.glyph).filter(g=>g.right>g.left&&g.bottom>g.top);
      const left=glyphs.length?Math.min(...glyphs.map(g=>g.left)):c.x,right=glyphs.length?Math.max(...glyphs.map(g=>g.right)):c.x+width;
      const top=glyphs.length?Math.min(...glyphs.map(g=>g.top)):c.y,bottom=glyphs.length?Math.max(...glyphs.map(g=>g.bottom)):c.y;
      const [tx,ty]=point(m,c.x,c.y),first=c.runs[0];
      return {text:c.runs.map(r=>r.text).join(''),rawText:c.runs.map(r=>r.rawText).join(''),x:tx,y:ty,w:width,h:height,
        // Layout contracts use advance/anchor geometry; pixel consumers require the separate ink bounds.
        box:bounds(m,c.x-(anchor==='middle'?width/2:anchor==='end'?width:0),layoutTop,width,height),
        glyphBox:bounds(m,left-(anchor==='middle'?width/2:anchor==='end'?width:0),top,right-left,bottom-top),
        index:index(n),matrix:[m.a,m.b,m.c,m.d,m.e,m.f],...ownership(n),color:first.color,stroke:paint(e,'stroke','none'),size:first.size,weight:first.weight,fontStyle:first.fontStyle,fontDescent:Math.max(...c.runs.map(r=>r.metrics.fontBoundingBoxDescent)),
        runs:c.runs.map(({metrics,glyph,...r})=>({...r,width:metrics.width})),group:index(n.parentElement),ancestors:ancestors(e)};
    });
    const labelText=lines.map(t=>t.text).join(' ');
    const labelParts=lines.map(t=>t.text);
    return lines.map(t=>({...t,labelText,labelParts}));
  });
  // Only path data enters this hidden measuring SVG. Detached getBBox() returns zero in Chrome.
  const measuring=document.createElementNS('http://www.w3.org/2000/svg','svg');
  measuring.style.cssText='position:fixed;visibility:hidden;pointer-events:none;width:0;height:0';
  const measuredPath=document.createElementNS('http://www.w3.org/2000/svg','path');measuring.append(measuredPath);
  document.body.append(measuring);
  let shapes;
  try{shapes=all.filter(e=>['rect','circle','ellipse','path','line','polygon','polyline'].includes(e.localName)).map(e=>{
    const m=matrix(e),[ox,oy]=point(m,0,0),o={x:ox,y:oy},a=Object.fromEntries([...e.attributes].map(a=>[a.name,a.value]));
    let points=e.localName==='line'?[point(m,+a.x1,+a.y1),point(m,+a.x2,+a.y2)]:e.localName==='polygon'||e.localName==='polyline'?number(a.points).reduce((p,n,i,ns)=>{if(i%2===0)p.push(point(m,n,ns[i+1]));return p;},[]):[];
    if(e.localName==='rect'){
      const x=+(a.x??0),y=+(a.y??0),w=+a.width,h=+a.height;
      points=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>point(m,...p));
    }
    // Normalize repeated and relative path commands before applying ancestor transforms.
    // Bundled architecture artwork uses h/v/s and implicit repeated cubic segments.
    const commands=[];let x=0,y=0,sx=0,sy=0,control,previous;
    if(e.localName==='path')for(const match of a.d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)){
      const raw=match[1],op=raw.toUpperCase(),relative=raw!==op,ns=number(match[2]),count={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0}[op];
      if(op==='Z'){commands.push({op,v:[]});x=sx;y=sy;control=undefined;previous=op;continue;}
      for(let i=0;i<ns.length;i+=count){
        let v=ns.slice(i,i+count),kind=op;
        if(v.length!==count)throw Error('Incomplete SVG path command');
        if(op==='H'){v=[relative?x+v[0]:v[0],y];kind='L';}
        else if(op==='V'){v=[x,relative?y+v[0]:v[0]];kind='L';}
        else if(op==='A'){if(relative){v[5]+=x;v[6]+=y;}}
        else if(relative)for(let j=0;j<v.length;j++)v[j]+=j%2?y:x;
        if(op==='S'){v=[...(previous==='C'||previous==='S'?[2*x-control[0],2*y-control[1]]:[x,y]),...v];kind='C';}
        if(op==='T'){v=[...(previous==='Q'||previous==='T'?[2*x-control[0],2*y-control[1]]:[x,y]),...v];kind='Q';}
        if(op==='M'){if(i===0){sx=v[0];sy=v[1];}else kind='L';}
        control=kind==='C'?v.slice(2,4):kind==='Q'?v.slice(0,2):undefined;
        x=v.at(-2);y=v.at(-1);commands.push({op:kind,v});previous=op;
      }
    }
    const endpoints=commands.filter(c=>c.v.length).map(c=>point(m,c.v.at(-2),c.v.at(-1)));
    let box;
    if(e.localName==='rect')box=bounds(m,+(a.x??0),+(a.y??0),+a.width,+a.height);
    if(e.localName==='circle'||e.localName==='ellipse'){const rx=+(a.r??a.rx),ry=+(a.r??a.ry);box=bounds(m,+(a.cx??0)-rx,+(a.cy??0)-ry,rx*2,ry*2);}
    if(e.localName==='polygon'){const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);box={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};}
    if(e.localName==='path'&&commands.at(-1)?.op==='Z'&&endpoints.length){
      if(commands.every(k=>['M','L','Z'].includes(k.op))){
        // A rotated triangle's box is not the rotated box of its local triangle.
        const xs=endpoints.map(p=>p[0]),ys=endpoints.map(p=>p[1]);box={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
      }else{
        measuredPath.setAttribute('d',a.d);const b=measuredPath.getBBox();box=bounds(m,b.x,b.y,b.width,b.height);
      }
    }
    let paintBounds=box;
    if(!paintBounds&&e.localName==='path'){
      measuredPath.setAttribute('d',a.d);const b=measuredPath.getBBox();paintBounds=bounds(m,b.x,b.y,b.width,b.height);
    }else if(!paintBounds&&points.length){const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);paintBounds={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};}
    const strokeSamples=[];
    if(e.localName==='path'&&commands.some(k=>k.op==='C')&&paint(e,'stroke','none')!=='none'){
      measuredPath.setAttribute('d',a.d);const length=measuredPath.getTotalLength(),dash=number(attr(e,'stroke-dasharray','')),period=dash.reduce((a,b)=>a+b,0);
      for(const fraction of [.25,.75]){
        // Move samples into a painted dash, not an arbitrary command endpoint or gap.
        const at=period>0&&dash[0]>0?Math.floor(length*fraction/period)*period+dash[0]/2:length*fraction;
        const p=measuredPath.getPointAtLength(at>length?length/2:at);strokeSamples.push(point(m,p.x,p.y));
      }
    }
    return {index:index(e),...ownership(e),tag:e.localName,a,offset:o,matrix:[m.a,m.b,m.c,m.d,m.e,m.f],points,commands,endpoints,box,paintBounds,strokeSamples,group:index(e.parentElement),parent:index(e.parentElement?.parentElement),ancestors:ancestors(e),fill:paint(e,'fill','black'),stroke:paint(e,'stroke','none'),strokeWidth:Number(attr(e,'stroke-width','1'))};
  });}finally{measuring.remove();}
  return {viewBox:number(root.getAttribute('viewBox')),texts,shapes,layers:[...root.children].filter(n=>n.localName==='g').map(index)};
}
const center=b=>[b.x+b.w/2,b.y+b.h/2];
const distance=(p,b)=>Math.hypot(Math.max(b.x-p[0],0,p[0]-b.x-b.w),Math.max(b.y-p[1],0,p[1]-b.y-b.h));
const boundaryDistance=(p,b)=>distance(p,b)||Math.min(p[0]-b.x,b.x+b.w-p[0],p[1]-b.y,b.y+b.h-p[1]);
const segmentDistance=(p,a,b)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  if(!length)return Infinity;
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length));
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
};
const contains=(b,p)=>distance(p,b)<1;
const labelsFor=c=>[...(c.chartLabels??c.labels??[]),...(c.family==='gantt'&&!c.markerStyle?ganttTickLabels(c):[])];
export function treemapKeyVerdict(c,rows){assert.ok(c.keyRows?.length,'Missing independent treemap row contract');assert.deepEqual(rows,c.keyRows,'Treemap key changed a row, hierarchy, label or value');}
export function railroadKeyVerdict(c,rows){assert.ok(c.repetitionRows?.length,'Missing independent repetition-count contract');assert.deepEqual(rows,c.repetitionRows,'Railroad key changed a rule, expression, order or count');}
const sameSequenceOwner=(a,b)=>Array.isArray(a.owner)&&Array.isArray(b.owner)&&JSON.stringify(a.owner)===JSON.stringify(b.owner);
export function sequenceLabelBacking(data,t){
  return data.shapes.find(s=>s.layer===data.layers?.at(-3)&&s.tag==='rect'&&s.stroke==='none'&&sameSequenceOwner(s,t)&&s.box&&contains(s.box,[t.box.x,t.box.y])&&contains(s.box,[t.box.x+t.box.w,t.box.y+t.box.h]));
}
// Browser-native backdrop references remove only the label being checked. Geometry cannot impersonate its ink.
export async function sequenceLabelBackgrounds({svg,box,labels}){
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=doc.documentElement;
  const [vx,vy,vw,vh]=root.getAttribute('viewBox').split(/\s+/).map(Number),scale=Math.min(box.w/vw,box.h/vh);
  const fx=box.x-Math.floor(box.x),fy=box.y-Math.floor(box.y),out=[];
  for(const t of labels){
    const copy=root.cloneNode(true),label=copy.querySelectorAll('*')[t.index];
    if(label?.localName!=='text')throw Error('Sequence backdrop must remove one text element');
    label.remove();
    const bounds=t.glyphBox;if(!bounds)throw Error('Missing measured glyph bounds');
    const x=Math.floor((box.w-vw*scale)/2+(bounds.x-vx)*scale+fx)-2,y=Math.floor((box.h-vh*scale)/2+(bounds.y-vy)*scale+fy)-2;
    const w=Math.ceil(bounds.w*scale)+5,h=Math.ceil(bounds.h*scale)+5;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),image=new Image();
    image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(copy));await image.decode();
    ctx.drawImage(image,fx-x,fy-y,box.w,box.h);
    const rgba=[...ctx.getImageData(0,0,w,h).data];
    if(!CSS.supports('color',t.color))throw Error('Invalid label foreground color');
    ctx.clearRect(0,0,1,1);ctx.fillStyle=t.color;ctx.fillRect(0,0,1,1);
    const ink=[...ctx.getImageData(0,0,1,1).data];
    if(!ink[3])throw Error('Invisible label foreground color');
    const foreground='#'+ink.slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');
    out.push({index:t.index,bounds,x,y,w,h,fx,fy,rgba,foreground});
  }
  return out;
}
export function semanticVerdict(c,data) {
  const {texts,shapes}=data,marks=[];
  for(const absent of c.absent??[])assert.ok(!texts.some(t=>(t.labelText??t.text).includes(absent)),'Unexpected syntax-only label '+absent);
  if(c.documentTitle?.drawn===false)assert.ok(!texts.some(t=>sameWrappedLabel(t.labelParts??[t.labelText??t.text],[c.documentTitle.text])),'Non-drawn document title became visible');
  if(c.family==='info'){
    // Info intentionally has no geometry. Its visual contract is the exact version line.
    assert.equal(typeof c.version,'string','Missing Info version contract');
    assert.deepEqual(texts.map(t=>t.text),['v'+c.version],'Wrong Info version');assert.equal(shapes.length,0,'Info gained unrelated geometry');
    const [x,y,w,h]=data.viewBox,b=texts[0].box;
    // The SVG writer rounds coordinates to hundredths of a pixel.
    assert.ok(b.x>=x-.01&&b.y>=y-.01&&b.x+b.w<=x+w+.01&&b.y+b.h<=y+h+.01,'Info version is clipped');
  }
  if(c.repetitionRows)railroadKeyVerdict(c,data.repetitionKey);
  const wrapped=(t,s)=>sameWrappedLabel(t.labelParts??[t.labelText??t.text],[s]);
  const label=s=>{const t=texts.find(t=>t.text===s)??texts.find(t=>wrapped(t,s))??texts.find(t=>t.text.includes(s));assert.ok(t,'Missing label '+s);return t;};
  const logicalLabel=(value,owned=()=>true)=>{
    const matches=[...new Map(texts.filter(t=>wrapped(t,value)&&owned(t)).map(t=>[t.index,t])).values()];
    assert.equal(matches.length,1,c.family+' missing, ambiguous or misowned label '+value);
    const text=matches[0],parts=texts.filter(t=>t.index===text.index);
    const x=Math.min(...parts.map(t=>t.box.x)),y=Math.min(...parts.map(t=>t.box.y));
    return {...text,box:{x,y,w:Math.max(...parts.map(t=>t.box.x+t.box.w))-x,h:Math.max(...parts.map(t=>t.box.y+t.box.h))-y}};
  };
  const encloses=(outer,inner)=>contains(outer,[inner.x,inner.y])&&contains(outer,[inner.x+inner.w,inner.y+inner.h]);
  const world=(s,p)=>{const [a,b,c,d,e,f]=s.matrix;return [a*p[0]+c*p[1]+e,b*p[0]+d*p[1]+f];};
  for(const word of labelsFor(c))assert.ok(texts.some(t=>t.text.includes(word)||wrapped(t,word)||t.labelText?.includes(word)),'Missing label '+word);
  const wanted=texts.filter(t=>labelsFor(c).some(w=>t.text.includes(w)||w.includes(t.text)));
  for(let i=0;i<wanted.length;i++)for(let j=i+1;j<wanted.length;j++){
    const a=wanted[i].box,b=wanted[j].box,overlap=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    assert.ok(overlap<Math.min(a.w*a.h,b.w*b.h)*.1,'Material label overlap '+wanted[i].text+' / '+wanted[j].text);
  }
  const node=s=>{const t=label(s),boxes=shapes.filter(g=>g.box&&contains(g.box,[t.x,t.y-3])&&g.box.h>25).map(g=>g.box).sort((a,b)=>a.w*a.h-b.w*b.h);assert.ok(boxes.length,'No containing shape for '+s);return boxes[0];};
  const outline=(p,b)=>{
    const s=shapes.find(s=>s.box===b);
    const points=s?.tag==='polygon'?s.points:s?.tag==='path'&&s.commands.at(-1)?.op==='Z'&&s.commands.every(c=>['M','L','Z'].includes(c.op))&&s.commands.filter(c=>c.op==='M').length===1?s.endpoints:null;
    return points?Math.min(...points.map((q,i)=>segmentDistance(p,q,points[(i+1)%points.length]))):boundaryDistance(p,b);
  };
  // Stable v13 puts an outlined backing around the edge caption, inside the edge group.
  const captionGroup=t=>{
    const group=t.ancestors?.indexOf(t.group);
    assert.ok(group>=0&&t.ancestors[group+1]!==undefined,'Missing relation caption owner');
    const frames=shapes.filter(s=>s.tag==='rect'&&s.group===t.group&&s.index<t.index&&contains(s.box,center(t.box)));
    assert.equal(frames.length,1,'Missing or ambiguous relation backing');
    return t.ancestors[group+1];
  };
  if(c.markerStyle){
    const lines=shapes.filter(g=>g.tag==='line'&&g.stroke===c.markerStyle.stroke);assert.equal(lines.length,1,'Missing or duplicated styled today marker');
    const text=label('Task'),bars=shapes.filter(g=>g.tag==='rect'&&g.group===text.group&&g.box?.w>0&&g.box?.h>0&&contains(g.box,[text.x,text.y]));
    assert.equal(bars.length,1,'Missing or ambiguous labelled task bar');
    const line=lines[0],[a,b]=line.points,task=bars[0].box;
    assert.equal(line.strokeWidth,c.markerStyle.strokeWidth);assert.equal(a[0],b[0]);
    assert.ok(a[0]>=task.x&&a[0]<=task.x+task.w&&Math.abs(b[1]-a[1])>task.h,'Today marker is outside its task window');
    return [{point:a,kind:'today marker',exactColor:c.markerStyle.stroke,segment:[a,b],strokeWidth:line.strokeWidth}];
  }
  if(c.styleChecks){
    for(const expected of c.styleChecks){
      const text=label(expected.label),box=node(expected.label),shape=shapes.find(g=>g.box===box);
      for(const key of ['fill','stroke','strokeWidth'])if(expected[key]!==undefined)assert.equal(shape[key],expected[key],expected.label+' '+key);
      if(expected.color)assert.equal(text.color,expected.color,expected.label+' text color');
      if(expected.fontSize)assert.equal(text.size,expected.fontSize,expected.label+' font size');
      marks.push({point:[box.x,box.y+box.h/2],kind:'authored style '+expected.label,region:box,exactColor:expected.stroke});
    }
    const heads=shapes.filter(g=>g.tag==='path'&&g.commands.at(-1)?.op==='Z'&&g.endpoints.length===3);
    const base=g=>[(g.endpoints[1][0]+g.endpoints[2][0])/2,(g.endpoints[1][1]+g.endpoints[2][1])/2];
    for(const expected of c.styledLinks??[]){
      const a=node(expected.fromLabel),b=node(expected.toLabel);
      const connections=shapes.filter(g=>g.tag==='path'&&g.commands.at(-1)?.op!=='Z'&&g.endpoints.length>1&&distance(g.endpoints[0],a)<1).flatMap(path=>
        heads.filter(head=>head.group===path.group&&distance(head.endpoints[0],b)<1&&segmentDistance(path.endpoints.at(-1),base(head),head.endpoints[0])<=1).map(head=>({path,head})));
      assert.equal(connections.length,1,'Styled link must join its source, arrowhead and destination');
      const {path,head}=connections[0],tip=head.endpoints[0],tail=base(head),destination=center(b);
      assert.ok((tip[0]-tail[0])*(destination[0]-tip[0])+(tip[1]-tail[1])*(destination[1]-tip[1])>0,'Styled link arrowhead is reversed');
      assert.equal(path.stroke,expected.stroke);
      if(expected.strokeWidth!==undefined)assert.equal(path.strokeWidth,expected.strokeWidth);
      if(expected.label){const text=label(expected.label);assert.equal(c.family==='c4'?captionGroup(text):text.group,path.group,'Styled label belongs to another relation');assert.equal(text.color,expected.color);}
      const point=path.endpoints[0].map((v,i)=>v+(path.endpoints[1][i]-v)*.1);
      marks.push({point,kind:'authored edge style',color:expected.stroke});
    }
    return marks;
  }
  const arrows=shapes.filter(g=>g.tag==='path'&&g.commands.at(-1)?.op==='Z'&&g.endpoints.length>=3&&g.endpoints.length<=4);
  // Block syntax relations use source IDs, not the representative's label tuples.
  // blockItems describe visible labels, column spans and geometric parent ownership.
  if(c.family==='block'&&c.blockItems){
    const declared=c.blockItems.filter(item=>item.type!=='space'),items=new Map(declared.filter(item=>!item.anonymous).map(item=>[item.id,{...item,span:item.span??1,box:node(item.label)}]));
    for(const item of declared.filter(item=>item.anonymous)){const children=[...items.values()].filter(child=>child.parent===item.id),boxes=shapes.filter(s=>s.tag==='rect'&&s.box&&children.length&&children.every(child=>s.box!==child.box&&contains(s.box,[child.box.x,child.box.y])&&contains(s.box,[child.box.x+child.box.w,child.box.y+child.box.h]))).map(s=>s.box).sort((a,b)=>a.w*a.h-b.w*b.h);assert.ok(boxes.length,'Missing anonymous composite');items.set(item.id,{...item,span:item.span??1,box:boxes[0]});}
    assert.equal(items.size,declared.length,'Duplicate block IDs');
    for(const item of items.values()){
      if(!item.anonymous)assert.ok(texts.some(t=>t.text===item.label),'Wrong block label '+item.id);
      if(item.parent){
        const parent=items.get(item.parent);assert.ok(parent?.composite,'Missing composite parent '+item.parent);
        assert.ok(parent.box!==item.box&&contains(parent.box,[item.box.x,item.box.y])&&contains(parent.box,[item.box.x+item.box.w,item.box.y+item.box.h]),'Block escapes its parent '+item.id);
      }
      for(const other of items.values())if(other.composite&&other.id!==item.id&&other.id!==item.parent){
        assert.ok(!contains(other.box,center(item.box)),'Block belongs to the wrong parent '+item.id);
      }
      const siblings=[...items.values()].filter(other=>other.parent===item.parent&&other.span);
      // The pinned grid uses eight-unit padding between columns (BLOCK_METRICS.padding).
      if(item.span)for(const other of siblings)assert.ok(Math.abs((item.box.w-8*(item.span-1))/item.span-(other.box.w-8*(other.span-1))/other.span)<.1,'Wrong block span '+item.id);
      marks.push({point:[item.box.x,item.box.y+item.box.h/2],kind:'block boundary '+item.label});
    }
    for(const level of c.columns??[]){
      const parent=level.level==='root'?undefined:level.level,columns=level.value==='inherited'?c.columns.find(c=>c.level==='root').value:level.value,layout=[];let position=0;
      for(const item of c.blockItems.filter(item=>item.parent===parent)){if(item.type==='space'){position+=item.cells??item.span??1;continue;}const col=position%columns,row=Math.floor(position/columns),span=item.span??1;layout.push({item:items.get(item.id),col,row});position+=Math.min(span,columns-col);}
      if(!layout.length)continue;const first=layout[0],unit=(first.item.box.w-8*(first.item.span-1))/first.item.span,left=first.item.box.x-first.col*(unit+8),rows=new Map();
      for(const {item,col,row} of layout){assert.ok(Math.abs(item.box.x-left-col*(unit+8))<.1,'Wrong block column or missing space');if(rows.has(row))assert.ok(Math.abs(center(item.box)[1]-rows.get(row))<.1,'Blocks escaped their grid row');else rows.set(row,center(item.box)[1]);}
      const ordered=[...rows].sort((a,b)=>a[0]-b[0]);for(let i=1;i<ordered.length;i++)assert.ok(ordered[i][1]>ordered[i-1][1],'Block grid row order reversed');
    }
    const captions=new Set((c.relations??[]).filter(e=>e.label).map(e=>{
      const t=label(e.label);captionGroup(t);return t.group;
    }));
    if(c.columns)assert.equal(shapes.filter(s=>s.box?.h>25&&s.box.w>20&&!(s.tag==='rect'&&captions.has(s.group))).length,items.size,'Space has a painted block or a grid block is missing');
    for(const relation of c.relations??[]){
      const from=items.get(relation.from),to=items.get(relation.to);
      assert.ok(from&&to,'Unknown block relation endpoint');
      if(relation.header)assert.ok(from.composite,'Header edge must originate at its composite');
      const connections=shapes.filter(p=>p.tag==='path'&&p.commands.at(-1)?.op!=='Z'&&p.endpoints.length>1&&outline(p.endpoints[0],from.box)<1).flatMap(path=>
        arrows.filter(head=>head.group===path.group&&outline(head.endpoints[0],to.box)<1&&segmentDistance(path.endpoints.at(-1),head.endpoints[0],[(head.endpoints[1][0]+head.endpoints[2][0])/2,(head.endpoints[1][1]+head.endpoints[2][1])/2])<=1).map(head=>({path,head})));
      assert.equal(connections.length,1,`Missing or ambiguous connected block edge ${relation.from} -> ${relation.to}`);
      const {path,head}=connections[0],tip=head.endpoints[0],base=[(head.endpoints[1][0]+head.endpoints[2][0])/2,(head.endpoints[1][1]+head.endpoints[2][1])/2],dest=center(to.box);
      assert.ok((tip[0]-base[0])*(dest[0]-tip[0])+(tip[1]-base[1])*(dest[1]-tip[1])>0,'Reversed block arrow');
      assert.ok(path.stroke!=='none'&&path.strokeWidth===1&&!path.a?.['stroke-dasharray']&&head.fill!=='none','Wrong block edge style');
      marks.push({point:[(tip[0]+base[0])/2,(tip[1]+base[1])/2],kind:'block arrow'});
    }
  }
  if(c.family==='flowchart'&&c.linkTokens){
    assert.equal(c.linkTokens.length,c.relations.length,'Link tokens must cover every relation');
    const stems=shapes.filter(s=>s.tag==='path'&&s.fill==='none'&&s.commands.at(-1)?.op!=='Z'&&s.commands.filter(c=>c.op==='M').length===1&&s.endpoints.length>1),used=new Set(),gaps=[];
    for(const [i,[from,to]] of c.relations.entries()){
      const a=node(from),b=node(to),token=c.linkTokens[i],kinds=[/^</.test(token)?'arrow':/^o/.test(token)?'circle':/^x/.test(token)?'cross':'none',/>$/.test(token)?'arrow':/o$/.test(token)?'circle':/x$/.test(token)?'cross':'none'];
      assert.ok(b.x>a.x,'LR link nodes are reversed');gaps.push(b.x-a.x-a.w);
      const trims={none:0,arrow:7,circle:6.6,cross:6.5},ends=s=>[0,1].map(end=>{const p=end?s.endpoints.at(-1):s.endpoints[0],q=end?s.endpoints.at(-2):s.endpoints[1],n=Math.hypot(p[0]-q[0],p[1]-q[1]),u=p.map((v,j)=>(v-q[j])/n);return {p,u,tip:p.map((v,j)=>v+u[j]*trims[kinds[end]])};});
      const candidates=stems.filter(s=>ends(s).every((e,j)=>outline(e.tip,j?b:a)<1));
      if(token==='~~~'){assert.equal(candidates.length,0,'Invisible relation has a painted stem');continue;}
      assert.equal(candidates.length,1,'Missing or detached '+token+' stem');const stem=candidates[0];used.add(stem);
      assert.equal(stem.strokeWidth,token.includes('=')?3.5:1,'Wrong link thickness');assert.equal(stem.a?.['stroke-dasharray'],token.includes('.')?'2':undefined,'Wrong link dash pattern');
      const own=shapes.filter(s=>s.group===stem.group&&s!==stem),matched=new Set();
      for(const [end,kind] of kinds.entries()){
        if(kind==='none')continue;const {p,u,tip}=ends(stem)[end],box=end?b:a;let found;
        if(kind==='arrow')found=own.filter(s=>arrows.includes(s)&&Math.hypot(...s.endpoints[0].map((v,j)=>v-tip[j]))<.1&&Math.hypot(...s.endpoints[1].map((v,j)=>(v+s.endpoints[2][j])/2-(tip[j]-8*u[j])))<.1);
        else if(kind==='circle')found=own.filter(s=>s.tag==='circle'&&Math.abs(s.box.w-11)<.1&&Math.abs(s.box.h-11)<.1&&Math.hypot(...center(s.box).map((v,j)=>v-p[j]))<.1);
        else found=own.filter(s=>s.tag==='path'&&s.commands.map(c=>c.op).join('')==='MLML'&&s.strokeWidth===2&&[0,2].every(n=>Math.hypot(...s.endpoints[n].map((v,j)=>(v+s.endpoints[n+1][j])/2-p[j]))<.1)&&Math.abs(Math.hypot(s.endpoints[1][0]-s.endpoints[0][0],s.endpoints[1][1]-s.endpoints[0][1])-9*Math.SQRT2)<.1);
        assert.equal(found.length,1,'Missing, detached or wrong '+kind+' marker');matched.add(found[0]);assert.ok((center(box)[0]-p[0])*u[0]+(center(box)[1]-p[1])*u[1]>0,'Marker points away from node');marks.push({point:kind==='arrow'?p.map((v,j)=>v+2*u[j]):p,kind:'flow '+kind});
      }
      assert.equal(matched.size,kinds.filter(k=>k!=='none').length,'Markers reused');assert.equal(own.length,matched.size,'Unexpected link marker');marks.push({point:stem.endpoints[0].map((v,j)=>(v+stem.endpoints.at(-1)[j])/2),kind:'flow stem'});
    }
    assert.equal(stems.length,used.size,'Unexpected link stem');
    for(const i of c.longerRelations??[])assert.ok(gaps[i]>gaps[0]+1,'Extra link length ignored');
  }
  if((c.family==='state'&&c.relations)||(['flowchart','agentflow','block'].includes(c.family)&&c.relations&&!c.blockItems&&!c.linkTokens)) {
    const pseudo=new Map(c.pseudoStates?.map(([id,kind])=>[id,kind])??[]),resolved=new Map();
    const candidates=name=>{
      if(resolved.has(name))return [resolved.get(name)];
      if(!pseudo.has(name))return [node(name)];
      const kind=pseudo.get(name);
      return shapes.filter(g=>g.box&&(kind==='choice'?g.tag==='polygon'&&g.points.length===4&&Math.abs(g.box.w-g.box.h)<1:g.tag==='rect'&&g.box.w===70&&g.box.h===10)).map(g=>g.box);
    };
    for(const [source,target] of c.relations){
      const from=c.stateDescriptions?.[source]??source,to=c.stateDescriptions?.[target]??target;
      const connections=candidates(from).flatMap(a=>candidates(to).flatMap(b=>arrows.filter(g=>outline(g.endpoints[0],b)<3&&shapes.some(p=>p.tag==='path'&&p.commands.at(-1)?.op!=='Z'&&p.group===g.group&&p!==g&&outline(p.endpoints[0],a)<3&&segmentDistance(p.endpoints.at(-1),g.endpoints[0],g.endpoints[1].map((v,i)=>(v+g.endpoints[2][i])/2))<=1)).map(found=>({a,b,found}))));
      assert.equal(connections.length,1,`Missing or ambiguous directed connection ${from} -> ${to}`);
      const {a,b,found}=connections[0];resolved.set(from,a);resolved.set(to,b);
      const tip=found.endpoints[0],base=[(found.endpoints[1][0]+found.endpoints[2][0])/2,(found.endpoints[1][1]+found.endpoints[2][1])/2],dest=center(b);
      assert.ok((tip[0]-base[0])*(dest[0]-tip[0])+(tip[1]-base[1])*(dest[1]-tip[1])>0,'Reversed arrow '+from+' -> '+to);
      marks.push({point:[(tip[0]+base[0])/2,(tip[1]+base[1])/2],kind:'arrow'});
    }
    if(pseudo.size){assert.ok([...pseudo.keys()].every(id=>resolved.has(id)),'Unresolved pseudo-state');assert.equal(new Set([...pseudo.keys()].map(id=>resolved.get(id))).size,pseudo.size,'Pseudo-states share one shape');}
    if(c.id==='state'){const outer=node('Active');for(const s of ['Running','Paused']){const b=node(s);assert.ok(contains(outer,[b.x,b.y])&&contains(outer,[b.x+b.w,b.y+b.h]),'Composite state escapes its parent');}}
  }
  if(c.family==='agentflow'){
    const follows=(a,b,d)=>{const x=center(a),y=center(b),axis=d==='LR'||d==='RL'?0:1;assert.ok((y[axis]-x[axis])*(d==='RL'||d==='BT'?-1:1)>1,'Wrong effective Agentflow direction');};
    if(c.headerDirection&&!c.flowDirection&&!c.agentNodes)for(const [a,b] of c.relations)follows(node(a),node(b),c.headerDirection);
    if(c.flowDirection){const frame=node('F');for(const [a,b] of c.relations){follows(node(a),node(b),c.flowDirection);for(const name of [a,b]){const child=node(name);assert.ok(contains(frame,[child.x,child.y])&&contains(frame,[child.x+child.w,child.y+child.h]),'Flow child escaped its frame');}}}
    if(c.agentNodes){
      const folded=new Map((c.flows??[]).filter(f=>f.view==='collapsed').flatMap(f=>f.members.map(id=>[id,f.id]))),nodes=new Map();
      for(const e of c.agentNodes){
        if(folded.has(e.id)){assert.ok(!texts.some(t=>t.text===e.label),'Collapsed child remains visible');continue;}
        const b=node(e.label),s=shapes.find(s=>s.box===b),own=shapes.filter(g=>g.group===s.group),ps=[...(s.points??[])];nodes.set(e.id,b);
        if(e.shape==='hex'){const left=ps.reduce((best,p,i)=>p[0]<ps[best][0]?i:best,0);ps.push(...ps.splice(0,left));}
        if(e.shape==='rounded')assert.ok(s.tag==='rect'&&Number(s.a?.rx)>0,'Lost rounded task shape');
        else if(e.shape==='fr-rect'){assert.equal(s.tag,'rect');assert.equal(own.filter(g=>g.tag==='path'&&g.commands.map(c=>c.op).join('')==='MLML').length,1,'Missing tool sidebars');}
        else if(e.shape==='lin-doc'){assert.equal(s.tag,'path');assert.equal(s.commands.filter(c=>c.op==='Q').length,2,'Missing document wave');assert.equal(own.filter(g=>g.tag==='path'&&g.commands.map(c=>c.op).join('')==='ML').length,1,'Missing reference document margin');}
        else {assert.equal(s.tag,'polygon');if(e.shape==='hex'){assert.equal(ps.length,6);assert.ok(ps[0][0]<ps[1][0]&&ps[2][0]<ps[3][0]&&ps[1][1]===ps[2][1]&&ps[4][1]===ps[5][1],'Wrong action hexagon');}else if(e.shape==='diam'){assert.equal(ps.length,4);assert.ok(ps[0][0]===ps[2][0]&&ps[1][1]===ps[3][1]&&ps[1][0]>ps[3][0]&&ps[2][1]>ps[0][1],'Wrong decision diamond');}else {assert.equal(e.shape,'lean-r');assert.equal(ps.length,4);assert.ok(ps[0][0]>ps[3][0]&&ps[1][0]>ps[2][0]&&ps[0][1]===ps[1][1]&&ps[2][1]===ps[3][1],'Wrong input parallelogram');}}
        marks.push({point:s.tag==='polygon'?ps[0]:[b.x,b.y+b.h/2],kind:'Agentflow node'});
      }
      for(const f of c.flows??[])if(f.view==='collapsed'){const b=node(f.title),s=shapes.find(s=>s.box===b),own=shapes.filter(g=>g.group===s.group),dots=own.filter(g=>g.tag==='circle'&&g.box.w===5);nodes.set(f.id,b);assert.equal(dots.length,3,'Missing collapsed ellipsis');assert.equal(own.filter(g=>g.tag==='line'&&g.a?.['stroke-dasharray']==='3, 3').length,1,'Missing collapsed separator');for(const dot of dots)marks.push({point:center(dot.box),kind:'Collapsed ellipsis'});}
      const outline=(p,b)=>{const s=shapes.find(s=>s.box===b);return s.tag==='polygon'?Math.min(...s.points.map((q,i)=>segmentDistance(p,q,s.points[(i+1)%s.points.length]))):boundaryDistance(p,b);};
      const drawn=c.agentEdges.map(e=>({...e,from:folded.get(e.from)??e.from,to:folded.get(e.to)??e.to})).filter((e,i)=>e.from!==e.to||c.agentEdges[i].from===c.agentEdges[i].to),used=new Set();
      const stems=shapes.filter(s=>s.tag==='path'&&s.fill==='none'&&s.commands.at(-1)?.op!=='Z'&&s.commands.filter(c=>c.op==='M').length===1&&s.endpoints.length>1);
      for(const e of drawn){
        const a=nodes.get(e.from),b=nodes.get(e.to);assert.ok(a&&b,'Missing authored endpoint');
        const matches=stems.filter(s=>outline(s.endpoints[0],a)<1).flatMap(s=>{
          const end=s.endpoints.at(-1);
          if(e.semantic==='reference')return outline(end,b)<1&&s.a?.['stroke-dasharray']==='2'?[{s,point:end}]:[];
          if(e.semantic==='failure'){
            // Pinned classic marker: 9px arms, 2px gap. Its center is 6.5px before the outline.
            const previous=s.endpoints.at(-2),length=Math.hypot(end[0]-previous[0],end[1]-previous[1]),direction=end.map((v,i)=>(v-previous[i])/length),tip=end.map((v,i)=>v+6.5*direction[i]);
            if(outline(tip,b)>=1)return [];
            return shapes.filter(g=>g.group===s.group&&g.tag==='path'&&g.commands.map(c=>c.op).join('')==='MLML'&&g.strokeWidth===2).filter(g=>{const p=g.endpoints;return Math.hypot(...p[0].map((v,i)=>(v+p[1][i])/2-end[i]))<.1&&Math.hypot(...p[2].map((v,i)=>(v+p[3][i])/2-end[i]))<.1&&Math.abs(Math.hypot(p[1][0]-p[0][0],p[1][1]-p[0][1])-9*Math.SQRT2)<.1&&Math.abs((p[1][0]-p[0][0])*(p[3][0]-p[2][0])+(p[1][1]-p[0][1])*(p[3][1]-p[2][1]))<.1;}).map(()=>({s,point:end}));
          }
          return arrows.filter(h=>{if(h.group!==s.group)return false;const tip=h.endpoints[0],base=h.endpoints[1].map((v,i)=>(v+h.endpoints[2][i])/2),target=center(b);return outline(tip,b)<1&&segmentDistance(end,base,tip)<.1&&(tip[0]-base[0])*(target[0]-tip[0])+(tip[1]-base[1])*(target[1]-tip[1])>0;}).map(h=>({s,point:h.endpoints[0].map((v,i)=>(v+(h.endpoints[1][i]+h.endpoints[2][i])/2)/2)}));
        });
        assert.equal(matches.length,1,'Wrong Agentflow connection '+e.from+' -> '+e.to);const {s,point}=matches[0];used.add(s);
        if(e.semantic!=='reference')assert.equal(s.a?.['stroke-dasharray'],undefined,'Unexpected reference styling');
        if(e.label){const t=label(e.label);assert.ok(Math.min(...s.endpoints.slice(1).map((p,i)=>segmentDistance(center(t.box),s.endpoints[i],p)))<16,'Edge label detached from its connection');}
        marks.push({point,kind:'Agentflow '+e.semantic});
      }
      assert.equal(used.size,drawn.length,'Agentflow connections reused');if(used.size){const group=[...used][0].group;assert.equal(stems.filter(s=>s.group===group).length,drawn.length,'Unexpected Agentflow connection');assert.equal(arrows.filter(s=>s.group===group).length,drawn.filter(e=>e.semantic==='sequence').length,'Unexpected Agentflow arrowhead');}
      for(const f of (c.flows??[]).filter(f=>f.view!=='collapsed')){
        const members=f.members.map(id=>nodes.get(id)),frames=f.anonymous?shapes.filter(s=>s.tag==='rect'&&s.fill==='none'&&members.every(b=>contains(s.box,[b.x,b.y])&&contains(s.box,[b.x+b.w,b.y+b.h]))).map(s=>s.box):[node(f.title)];assert.equal(frames.length,1,'Missing or ambiguous flow frame');const frame=frames[0];
        if(f.title){
          const t=label(f.title),b=t.box;assert.ok(contains(frame,[b.x,b.y])&&contains(frame,[b.x+b.w,b.y+b.h]),'Agentflow title escaped its frame');
          const crosses=(a,z)=>{
            let low=0,high=1;
            for(const [axis,min,max] of [[0,b.x+1,b.x+b.w-1],[1,b.y+1,b.y+b.h-1]]){
              const delta=z[axis]-a[axis];if(delta===0){if(a[axis]<min||a[axis]>max)return false;continue;}
              const ends=[(min-a[axis])/delta,(max-a[axis])/delta].sort((x,y)=>x-y);low=Math.max(low,ends[0]);high=Math.min(high,ends[1]);if(low>high)return false;
            }
            return true;
          };
          for(const stem of stems)assert.ok(!stem.endpoints.slice(1).some((p,i)=>crosses(stem.endpoints[i],p)),'Agentflow connector crosses flow title');
        }
        for(const [id,b] of nodes)assert.equal(contains(frame,[b.x,b.y])&&contains(frame,[b.x+b.w,b.y+b.h]),f.members.includes(id),'Wrong Agentflow ownership');
        const crossing=c.agentEdges.some(e=>f.members.includes(e.from)!==f.members.includes(e.to)),root=c.headerDirection??c.defaultDirection??'TB',effective=crossing?root:f.direction??root;assert.equal(f.effectiveDirection,effective,'Wrong declared/effective direction contract');
        for(const e of drawn.filter(e=>f.members.includes(e.from)&&f.members.includes(e.to)&&e.semantic!=='reference'))follows(nodes.get(e.from),nodes.get(e.to),effective);
      }
    }
  }
  if(c.family==='c4'&&(c.c4Elements||c.relations)){
    const elements=c.c4Elements??[{macro:'System',alias:'a',label:'Alpha'},{macro:'System',alias:'b',label:'Beta'}],nodes=new Map();
    const boundary=(p,b)=>{
      const s=shapes.find(s=>s.box===b),arc=s.commands?.find(c=>c.op==='A');
      if(arc){const [rx,ry]=arc.v,axis=rx>ry?0:1,cross=1-axis,u=(p[axis]-center(b)[axis])/(axis===0?rx:ry),radius=axis===0?ry:rx,low=(axis===0?b.y:b.x)+radius,high=low+(axis===0?b.h:b.w)-2*radius;if(Math.abs(u)>1)return Infinity;if(p[cross]<=low||p[cross]>=high){const bulge=radius*Math.sqrt(1-u*u);return Math.abs(p[cross]-(p[cross]<=low?low-bulge:high+bulge));}}
      const r=Math.min(Number(s.a?.rx??0),b.w/2,b.h/2),x=Math.max(b.x+r,Math.min(b.x+b.w-r,p[0])),y=Math.max(b.y+r,Math.min(b.y+b.h-r,p[1]));return r&&x!==p[0]&&y!==p[1]?Math.abs(Math.hypot(p[0]-x,p[1]-y)-r):boundaryDistance(p,b);
    };
    for(const e of elements){
      const b=node(e.label),s=shapes.find(s=>s.box===b),own=shapes.filter(g=>g.group===s.group);nodes.set(e.alias,b);
      const words=texts.filter(t=>contains(b,center(t.box))).map(t=>t.text).join(' ');
      for(const field of [e.technology,e.description].filter(Boolean))assert.ok(words.includes(field),'C4 field is outside its owning element');
      if(e.macro.startsWith('Person')){assert.equal(s.tag,'rect');assert.equal(own.filter(g=>g.tag==='circle'&&g.box.y<b.y&&Math.abs(center(g.box)[0]-center(b)[0])<1).length,1,'Missing C4 person head');}
      else if(/Db|Queue/.test(e.macro)){assert.equal(s.tag,'path');const arcs=s.commands.filter(c=>c.op==='A');assert.equal(arcs.length,2,'Missing cylinder arcs');assert.equal(own.filter(g=>g.tag==='path'&&g.fill==='none'&&g.commands.some(c=>c.op==='A')).length,1,'Missing cylinder rim');assert.ok(/Db/.test(e.macro)?arcs[0].v[0]>arcs[0].v[1]:arcs[0].v[0]<arcs[0].v[1],'Wrong C4 cylinder orientation');}
      else assert.equal(s.tag,'rect','Wrong C4 element shape');
      if(e.macro.endsWith('_Ext')){const internal=elements.find(n=>n.macro===e.macro.slice(0,-4));if(internal){const other=node(internal.label);assert.notEqual(s.fill,shapes.find(g=>g.box===other).fill,'External element lost its styling');}}
      marks.push({point:[b.x+2,b.y+b.h/2],color:s.fill,kind:'C4 element'});
    }
    if(c.layoutConfig){const cols=c.layoutConfig.shapesInRow;for(let i=1;i<elements.length;i++){const a=nodes.get(elements[i-1].alias),b=nodes.get(elements[i].alias);assert.ok(i%cols?b.x>a.x&&Math.abs(a.y-b.y)<1:b.y>a.y,'C4 row configuration ignored');}}
    for(const boundary of c.boundaries??[]){const b=node(boundary.label);nodes.set(boundary.alias,b);for(const field of [boundary.technology,boundary.description].filter(Boolean))assert.ok(texts.some(t=>t.text.includes(field)&&contains(b,center(t.box))),'Boundary metadata detached');}
    for(const [id,members] of Object.entries(c.boundaryMembers??{})){const b=nodes.get(id);for(const child of members){const childBox=nodes.get(child);assert.ok(childBox&&contains(b,[childBox.x,childBox.y])&&contains(b,[childBox.x+childBox.w,childBox.y+childBox.h]),'Wrong C4 boundary ownership');}}
    const relations=c.c4Elements?(c.relations??[]):[{from:'a',to:'b',label:'calls',macro:'Rel'}];
    for(const [i,e] of relations.entries()){
      const drawn=(c.header==='C4Dynamic'?`${i+1}: `:'')+e.label,t=label(drawn);
      assert.equal(t.labelText??t.text,drawn+(e.technology?` [${e.technology}]`:''),'Wrong dynamic numbering or technology');
      const group=captionGroup(t),own=shapes.filter(g=>g.group===group),lines=own.filter(g=>g.tag==='path'&&g.fill==='none'&&g.commands.at(-1)?.op!=='Z'),heads=own.filter(g=>arrows.includes(g));assert.equal(lines.length,1,'Missing relation line');
      const line=lines[0],a=nodes.get(e.from),b=nodes.get(e.to),start=e.macro==='BiRel'||e.macro==='Rel_Back',end=e.macro!=='Rel_Back';assert.equal(heads.length,Number(start)+Number(end),'Wrong C4 arrowhead count');
      for(const [box,p,required] of [[a,line.endpoints[0],start],[b,line.endpoints.at(-1),end]]){
        if(!required){assert.ok(boundary(p,box)<1,'Detached C4 endpoint');continue;}
        const candidates=heads.filter(h=>{const tip=h.endpoints[0],base=h.endpoints[1].map((v,k)=>(v+h.endpoints[2][k])/2),target=center(box);return boundary(tip,box)<1&&Math.hypot(...p.map((v,k)=>v-base[k]))<1&&(tip[0]-base[0])*(target[0]-tip[0])+(tip[1]-base[1])*(target[1]-tip[1])>0;});
        assert.equal(candidates.length,1,'C4 arrow is detached, reversed or on the wrong end');const h=candidates[0];marks.push({point:h.endpoints[0].map((v,k)=>(v+(h.endpoints[1][k]+h.endpoints[2][k])/2)/2),kind:'C4 arrow'});
      }
    }
  }
  if(c.family==='state'&&c.noteStatements)for(const note of c.noteStatements){
    const target=node(note.target),box=node(note.text);
    // Pinned prepareState documents before/after along the containing flow;
    // without a same-rank constraint, TB left/right are above/below.
    const direction=c.noteDirection??'TB',axis=['LR','RL'].includes(direction)?'x':'y',extent=axis==='x'?'w':'h';
    const before=(note.placement==='left')!==['RL','BT'].includes(direction);
    assert.ok(before?box[axis]+box[extent]<=target[axis]:box[axis]>=target[axis]+target[extent],'State note is on the wrong side along '+direction);
    const from=note.placement==='left'?box:target,to=note.placement==='left'?target:box;
    const connection=shapes.filter(g=>g.tag==='path'&&g.a?.['stroke-dasharray']==='5'&&g.endpoints.length>=2&&boundaryDistance(g.endpoints[0],from)<1&&boundaryDistance(g.endpoints.at(-1),to)<1);
    assert.equal(connection.length,1,'State note is detached or attached to the wrong target');
    marks.push({point:[box.x,box.y+box.h/2],kind:'state note'});
    const ends=connection[0].endpoints;marks.push({point:ends[0].map((v,i)=>(v+ends[1][i])/2),kind:'state note connector'});
  }
  if(c.family==='sequence') {
    // Fixture messages are [source label, target label, text, arrow token] in time order.
    // The sanitized SVG strips classes and IDs; associate its marks by ancestry and position.
    const contrast=Boolean(c.rectangles?.length||c.boxes?.some(b=>b.color!==undefined));
    let shapes=data.shapes;
    let lifelineCores=[];
    const lifelineLayer=contrast?data.layers?.at(-4):undefined;
    const halos=new Map(),backings=new Map();
    if(contrast){
      assert.equal(data.layers?.length,5,'Missing Sequence contrast layers');
      const [backingLayer,haloLayer,coreLayer]=data.layers.slice(-3);
      const plates=data.shapes.filter(g=>g.layer===backingLayer),outlines=data.shapes.filter(g=>g.layer===haloLayer);
      const lifelines=data.shapes.filter(g=>g.layer===lifelineLayer);
      const lifelineHalos=lifelines.filter(g=>g.stroke==='#ffffff');
      lifelineCores=lifelines.filter(g=>g.stroke==='#000000');
      assert.ok(lifelines.every(g=>g.tag==='line'&&g.points.length===2&&g.points[0][0]===g.points[1][0]),'Non-lifeline geometry beneath Sequence label backings');
      assert.equal(lifelineHalos.length,lifelineCores.length,'Missing or unexpected Sequence lifeline contrast halo');
      assert.equal(lifelines.length,lifelineCores.length+lifelineHalos.length,'Unexpected Sequence lifeline paint');
      shapes=data.shapes.filter(g=>g.layer!==backingLayer&&g.layer!==haloLayer&&(g.layer!==lifelineLayer||lifelineCores.includes(g)));
      const cores=shapes.filter(g=>g.layer===coreLayer),marks=cores.filter(g=>g.stroke==='#000000'||g.fill==='#000000');
      assert.equal(outlines.length,marks.length,'Missing or unexpected Sequence contrast halo');
      const opaque=(g,what)=>{
        for(const key of ['opacity','fillOpacity','strokeOpacity'])assert.equal(g[key],1,'Translucent Sequence '+what);
        for(const key of ['opacity','fill-opacity','stroke-opacity'])assert.equal(Number(g.a?.[key]??1),1,'Translucent Sequence '+what);
      };
      const firstCore=Math.min(...cores.map(g=>g.index));
      assert.ok([...plates,...outlines].every(g=>g.index<firstCore),'Sequence decoration paints over original geometry');
      assert.ok(plates.every(g=>g.index<Math.min(...outlines.map(g=>g.index))),'Sequence backing paints over a contrast halo');
      assert.ok(lifelines.every(g=>g.index<Math.min(firstCore,...plates.map(g=>g.index),...outlines.map(g=>g.index))),'Sequence lifeline paints over a label backing');
      const pairedCores=[...lifelineCores,...marks];
      for(const [i,halo] of [...lifelineHalos,...outlines].entries()){
        const core=pairedCores[i];opaque(halo,'contrast halo');opaque(core,'contrast core');
        assert.ok(halo.index<core.index,'Sequence contrast halo paints over its core');
        assert.ok(sameSequenceOwner(halo,core),'Sequence contrast halo has the wrong owner');
        assert.equal(halo.stroke,'#ffffff','Wrong Sequence halo paint');assert.equal(halo.fill,'none','Filled Sequence halo');
        for(const key of ['tag','matrix','points','commands','endpoints','box'])assert.deepEqual(halo[key],core[key],'Sequence halo geometry differs from its core');
        for(const key of ['stroke-dasharray','stroke-dashoffset','stroke-linecap','stroke-linejoin','stroke-miterlimit'])assert.equal(halo.a?.[key],core.a?.[key],'Sequence halo stroke style differs from its core');
        assert.equal(halo.strokeWidth,(core.stroke==='none'?0:core.strokeWidth)+2,'Wrong Sequence halo width');
        halos.set(core,halo);
      }
      for(const backing of plates){
        assert.ok(backing.tag==='rect'&&backing.stroke==='none'&&['#000000','#ffffff'].includes(backing.fill),'Invalid Sequence label backing');
        opaque(backing,'label backing');
        const chunks=texts.filter(t=>t.layer===coreLayer&&sequenceLabelBacking(data,t)===backing);
        assert.ok(chunks.length,'Sequence label backing bounds or owner do not match its text');
        const x=Math.min(...chunks.map(t=>t.box.x)),y=Math.min(...chunks.map(t=>t.box.y));
        const right=Math.max(...chunks.map(t=>t.box.x+t.box.w)),bottom=Math.max(...chunks.map(t=>t.box.y+t.box.h));
        const b=backing.box;
        assert.ok(Math.abs(b.w-(right-x+2))<2&&b.h<=bottom-y+Math.max(...chunks.map(t=>t.size))+2,'Sequence label backing bounds do not match its text');
        for(const t of chunks){opaque(t,'label');assert.ok(!backings.has(t),'Duplicate Sequence label backing');assert.equal(t.color,backing.fill==='#000000'?'#ffffff':'#000000','Sequence label backing has the wrong ink');assert.equal(t.stroke??'none','none','Sequence label has an unwanted text outline');backings.set(t,backing);}
      }
    }
    const near=(a,b,tolerance=1)=>Math.abs(a-b)<=tolerance;
    const midpoint=(a,b)=>a.map((v,i)=>(v+b[i])/2);
    const samePoint=(a,b)=>near(a[0],b[0])&&near(a[1],b[1]);
    const drawn=g=>g.stroke!=='none'&&g.stroke!=='transparent'&&g.strokeWidth>0;
    const filled=g=>g.fill!=='none'&&g.fill!=='transparent';
    const dashed=g=>String(g.a?.['stroke-dasharray']??'').split(/[\s,]+/).some(v=>Number(v)>0);
    const line=g=>g.tag==='line'&&g.points.length===2&&drawn(g);
    const horizontal=g=>line(g)&&near(g.points[0][1],g.points[1][1])&&!near(g.points[0][0],g.points[1][0]);
    const vertical=g=>line(g)&&near(g.points[0][0],g.points[1][0])&&!near(g.points[0][1],g.points[1][1]);
    const rect=g=>g.tag==='rect'&&g.box?.w>0&&g.box?.h>0&&drawn(g)&&filled(g);
    const below=(b,y)=>b.y+b.h<=y+1;
    const encloses=(a,b)=>contains(a,[b.x,b.y])&&contains(a,[b.x+b.w,b.y+b.h]);
    const bounds=points=>{
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);
      return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
    };
    const extent=g=>g.box??bounds(g.points.length?g.points:g.endpoints);
    const one=(matches,what)=>{assert.equal(matches.length,1,'Missing or ambiguous Sequence '+what);return matches[0];};
    const usedShapes=new Set(),usedTexts=new Set();
    const use=(g,kind,point)=>{
      assert.ok(!usedShapes.has(g),'Reused Sequence geometry: '+kind);usedShapes.add(g);
      const outlined=g.tag==='line'||/^(message |arrowhead |cross head |central |number )/.test(kind);
      assert.equal(halos.has(g),contrast&&outlined,'Missing or unexpected Sequence contrast halo: '+kind);
      if(point)marks.push({point,kind:'sequence '+kind});
    };
    const read=(t,exposed=false)=>{assert.ok(!usedTexts.has(t),'Reused Sequence label: '+t.text);assert.equal(backings.has(t),contrast&&exposed,'Missing or unexpected Sequence label backing: '+t.text);usedTexts.add(t);return t;};
    const exact=s=>texts.filter(t=>t.text===s);
    const word=(s,exposed=false)=>read(one(exact(s),s+' label'),exposed);
    const owns=(t,g)=>g.group>=0&&(t.group===g.group||t.ancestors?.includes(g.group));
    const inSymbol=(g,t)=>t.group>=0&&(t.group===g.group||g.ancestors?.includes(t.group));
    const rgb=s=>s.replace(/\s/g,'').toLowerCase();
    const colored=color=>one(shapes.filter(g=>rect(g)&&rgb(g.fill)===rgb(color)&&!usedShapes.has(g)),color+' background');
    assert.ok(Array.isArray(c.messages)&&(c.messages.length||c.policyCase),'Sequence diagram has no independent message contract: '+c.id);
    const declarations=c.participants??[...new Set(c.messages.flatMap(([from,to])=>[from,to]))].map(name=>[name,name,'participant']);
    assert.ok(declarations.length,'Sequence diagram has no independent participant contract: '+c.id);
    const created=new Map((c.creates??[]).map(([name,kind,message])=>[name,{kind,message}]));
    const destroyed=new Map(c.destroys??[]);
    const participants=new Map();
    const glyphKinds={participant:'rect',actor:'circle,line,line,line,line',boundary:'circle,line,line',control:'circle,polygon',entity:'circle,line',database:'path',collections:'rect,rect',queue:'path,path'};
    for(const [id,name,declaredKind] of declarations){
      const kind=created.get(name)?.kind??declaredKind;
      const headers=exact(name).sort((a,b)=>a.y-b.y);
      assert.equal(headers.length,2,'Missing top or mirrored Sequence participant: '+name);
      if(id!==name)assert.equal(exact(id).length,0,'Sequence participant ID drawn in place of its alias: '+id);
      const [top,bottom]=headers.map(t=>read(t,!['participant','collections','queue'].includes(kind)));
      const ownsWire=(t,g)=>contrast?g.layer===lifelineLayer&&Array.isArray(t.owner)&&Array.isArray(g.owner)&&g.owner.length>0&&g.owner.every((v,i)=>t.owner[i]===v):owns(t,g);
      const wire=one(shapes.filter(g=>vertical(g)&&ownsWire(top,g)&&ownsWire(bottom,g)),'lifeline for '+name);
      const [[x,start],[,end]]=wire.points;
      assert.ok(top.y<start&&start<end&&end<bottom.y,'Sequence lifeline outside its participants: '+name);
      assert.ok(!participants.size||x>[...participants.values()].at(-1).x,'Sequence participants reordered: '+name);
      use(wire,'lifeline '+name,[x,start+Math.min(9,(end-start)/2)]);
      const glyphs=headers.map(t=>{
        const glyph=shapes.filter(g=>inSymbol(g,t));
        assert.equal(glyph.map(g=>g.tag).sort().join(','),glyphKinds[kind],'Wrong Sequence participant glyph: '+name);
        assert.ok(glyph.every(drawn),'Invisible Sequence participant glyph: '+name);
        const boxes=glyph.map(extent),box=bounds(boxes.flatMap(b=>[[b.x,b.y],[b.x+b.w,b.y+b.h]]));
        if(kind==='participant'||kind==='collections'){
          const [back,front=back]=glyph;
          assert.ok(glyph.every(rect)&&near(center(back.box)[0],x)&&near(center(front.box)[0],t.x)&&contains(front.box,[t.x,t.y]),'Sequence participant label or box detached: '+name);
          if(kind==='collections')assert.ok(front.box.x<back.box.x&&front.box.y>back.box.y&&encloses(box,t.box),'Sequence collection is not a stack: '+name);
        }else if(kind==='database'||kind==='queue'){
          const arcs=glyph.map(g=>g.commands.filter(p=>p.op==='A').length).sort();
          assert.deepEqual(arcs,kind==='database'?[3]:[1,2],'Wrong Sequence cylinder or queue outline: '+name);
          assert.ok(filled(glyph[0])&&near(center(extent(glyph[0]))[0],x)&&near(t.x,x)&&(kind==='queue'?contains(box,[t.x,t.y]):below(box,t.y)),'Sequence path glyph detached: '+name);
        }else{
          const head=one(glyph.filter(g=>g.tag==='circle'),'glyph circle for '+name);
          const [cx,cy]=center(head.box),r=head.box.w/2;
          assert.ok(filled(head)&&near(cx,x)&&near(t.x,x)&&r>0&&near(head.box.h,2*r)&&below(box,t.y),'Sequence round glyph detached: '+name);
          const limbs=glyph.filter(g=>g.tag==='line'),h=limbs.filter(horizontal),vert=limbs.filter(vertical);
          if(kind==='actor'){
            const body=one(vert,'actor body'),arms=one(h,'actor arms'),diagonals=limbs.filter(g=>!horizontal(g)&&!vertical(g));
            const [neck,hip]=body.points;
            const feet=diagonals.map(g=>g.points.find(p=>!samePoint(p,hip)));
            assert.ok(samePoint(neck,[x,cy+r])&&segmentDistance([x,arms.points[0][1]],...arms.points)<1&&arms.points[0][1]>neck[1]&&arms.points[0][1]<hip[1]&&diagonals.length===2&&diagonals.every(g=>g.points.some(p=>samePoint(p,hip)))&&feet.some(p=>p?.[0]<x&&p[1]>hip[1])&&feet.some(p=>p?.[0]>x&&p[1]>hip[1]),'Disconnected Sequence actor limbs: '+name);
          }else if(kind==='boundary'||kind==='entity'){
            const [a,b]=one(h,kind+' bar').points;
            if(kind==='boundary'){
              const stem=one(vert,'boundary stem');
              assert.ok(a[0]<x-r&&near(a[1],cy)&&b[0]>x-r&&b[0]<x&&segmentDistance(a,...stem.points)<1,'Detached Sequence boundary symbol: '+name);
            }else assert.ok(samePoint(a,[x-r,cy+r])&&samePoint(b,[x+r,cy+r]),'Detached Sequence entity underline: '+name);
          }else{
            const arrow=one(glyph.filter(g=>g.tag==='polygon'),'control glyph arrow');
            assert.ok(filled(arrow)&&arrow.points.length===4&&arrow.points.some(p=>p[1]<head.box.y)&&arrow.points.some(p=>contains(head.box,p)),'Detached Sequence control glyph: '+name);
          }
        }
        for(const g of glyph){
          const b=extent(g),point=kind==='collections'&&g===glyph[0]?[center(b)[0],b.y]:g.tag==='line'||g.tag==='polygon'?midpoint(g.points[0],g.points[1]):g.tag==='path'?g.endpoints[0]:[b.x,center(b)[1]];
          use(g,kind+' glyph '+name,point);
        }
        const eventY=kind==='actor'?glyph.find(horizontal).points[0][1]:center(box)[1];
        return {box,eventY};
      });
      const [first,last]=glyphs.map(g=>g.box);
      if(kind==='participant'||kind==='collections'||kind==='queue')assert.ok(near(start,first.y+first.h,7)&&near(end,last.y),'Sequence lifeline detached from its boxes: '+name);
      else assert.ok(near(start,top.y,12)&&near(end,last.y,kind==='actor'?6:16),'Sequence lifeline detached from its glyphs: '+name);
      assert.ok(!participants.has(name),'Duplicate Sequence participant contract: '+name);
      participants.set(name,{x,start,end,first,last,eventY:glyphs.map(g=>g.eventY)});
    }
    assert.ok(lifelineCores.every(g=>usedShapes.has(g)),'Unexpected geometry in the Sequence lifeline layer');
    const participant=name=>{const p=participants.get(name);assert.ok(p,'Unknown Sequence participant: '+name);return p;};
    // The token names are independent of SVG. Reverse half-heads still occupy the
    // authored vertical half when the source-to-target axis points rightward.
    const baseArrows={
      '->>':'solid','<<->>':'bidirectional-solid','-->>':'dotted','<<-->>':'bidirectional-dotted',
      '->':'solid-open','-->':'dotted-open','-x':'solid-cross','--x':'dotted-cross','-)':'solid-point','--)':'dotted-point',
    };
    const halfArrows=new Map([['|\\','solid-top'],['|/','solid-bottom'],[String.raw`\\`,'stick-top'],['//','stick-bottom'],['/|','solid-top-reverse'],[String.raw`\|`,'solid-bottom-reverse']]);
    const arrowName=token=>{
      if(Object.hasOwn(baseArrows,token))return baseArrows[token];
      const m=/^(-{1,2})(.*)$|^(.*?)(-{1,2})$/.exec(token??'');
      assert.ok(m,'Unknown Sequence arrow token: '+token);
      const reverse=!m[1],half=m[2]??m[3];
      let name=halfArrows.get(half);
      if(reverse&&name?.startsWith('stick-'))name=(half==='//'?'stick-top':'stick-bottom')+'-reverse';
      assert.ok(name&&reverse===name.endsWith('-reverse'),'Unknown Sequence half arrow: '+token);
      return name+((m[1]??m[4]).length===2?'-dotted':'');
    };
    const arrowNames=c.messages.map(([, , ,token])=>arrowName(token));
    if(c.arrowHeads)assert.deepEqual(arrowNames,c.arrowHeads,'Sequence arrow tokens disagree with their declared meanings');
    const rows=new Map(),numbers=new Map(c.numbering??[]);let previousY=-Infinity;
    for(const [index,[from,to,name]] of c.messages.entries()){
      assert.ok(!rows.has(name),'Duplicate Sequence message contract: '+name);
      const chunks=texts.filter(t=>(t.labelText??t.text)===name).sort((a,b)=>a.y-b.y);
      assert.deepEqual(chunks.map(t=>t.text),c.messageLines?.[name]??[name],'Wrong visible Sequence message lines: '+name);
      chunks.forEach(t=>read(t,true));
      const stem=one(shapes.filter(g=>horizontal(g)&&chunks.every(t=>owns(t,g))),'message stem for '+name);
      const [start,end]=stem.points,y=start[1],side=Math.sign(participant(to).x-participant(from).x),a=arrowNames[index];
      const lo=Math.min(start[0],end[0]),hi=Math.max(start[0],end[0]);
      assert.ok(side!==0&&Math.sign(end[0]-start[0])===side,'Wrong Sequence message direction: '+name);
      assert.ok(chunks.every((t,i)=>t.y>previousY&&t.y<y&&t.x>=lo&&t.x<=hi&&(!i||t.y>chunks[i-1].y))&&y-chunks.at(-1).y<30,'Sequence messages or lines reordered/detached: '+name);
      assert.equal(dashed(stem),a.includes('dotted'),'Wrong Sequence message line style: '+name);
      previousY=y;
      use(stem,'message '+name,midpoint(start,end));
      const ornaments=shapes.filter(g=>g.group===stem.group&&['polygon','polyline'].includes(g.tag));
      const half=/^(solid|stick)-(top|bottom)(-reverse)?(?:-dotted)?$/.exec(a);
      const type=half?half[1]:a.endsWith('-open')?'none':a.endsWith('-cross')?'cross':a.endsWith('-point')?'point':'triangle';
      const ends=type==='none'?[]:a.startsWith('bidirectional-')?[[start,-side],[end,side]]:half?.[3]?[[start,-side]]:[[end,side]];
      assert.equal(ornaments.length,ends.length*(type==='cross'?2:1),'Wrong number of Sequence arrowhead parts: '+name);
      for(const [at,outward] of ends){
        if(type==='cross'){
          const crossing=ornaments.map(g=>{
            assert.ok(g.tag==='polyline'&&g.points.length===2&&g.fill==='none'&&drawn(g)&&g.stroke===stem.stroke,'Wrong Sequence cross head: '+name);
            const [p,q]=g.points;
            const mid=midpoint(p,q);
            assert.ok(near(mid[0],at[0],4)&&near(mid[1],y)&&Math.abs(p[0]-q[0])>3&&Math.abs(p[1]-q[1])>3,'Sequence cross detached or flattened: '+name);
            use(g,'cross head '+name,mid);
            return (q[0]-p[0])*(q[1]-p[1]);
          });
          assert.ok(crossing[0]*crossing[1]<0,'Sequence cross has duplicate strokes: '+name);
          continue;
        }
        const count=type==='point'?4:type==='stick'?2:3;
        const candidates=ornaments.filter(g=>!usedShapes.has(g)&&g.tag===(type==='stick'?'polyline':'polygon')&&g.points.length===count);
        const tipOf=g=>g.points.reduce((p,q)=>q[0]*outward>p[0]*outward?q:p);
        const head=one(candidates.filter(g=>{const tip=tipOf(g);return near(tip[0],at[0],5)&&near(tip[1],y,1.5);}), 'attached arrowhead for '+name);
        const tip=tipOf(head),tails=head.points.filter(p=>p!==tip),levels=tails.map(p=>p[1]-y);
        assert.ok(tails.every(p=>(tip[0]-p[0])*outward>3),'Reversed or collapsed Sequence arrowhead: '+name);
        assert.ok(type==='stick'?head.fill==='none'&&drawn(head)&&head.stroke===stem.stroke:filled(head)&&head.fill===stem.stroke,'Wrong Sequence arrowhead paint: '+name);
        if(half){
          const verticalSide=(half[2]==='top'?-1:1)*side;
          assert.equal(levels.filter(d=>d*verticalSide>3).length,1,'Wrong Sequence half-arrow side: '+name);
          assert.ok(levels.every(d=>near(d,0,1.5)||d*verticalSide>3),'Full arrow in a Sequence half-arrow slot: '+name);
        }else{
          assert.ok(Math.min(...levels)<-3&&Math.max(...levels)>3,'Sequence arrowhead is missing a wing: '+name);
          if(type==='point'){
            const notch=tails.find(p=>near(p[1],y));
            assert.ok(notch&&tails.filter(p=>p!==notch).every(p=>(notch[0]-p[0])*outward>1),'Sequence point head has no notch: '+name);
          }
        }
        const point=type==='stick'?midpoint(tip,tails[0]):head.points.reduce((p,q)=>p.map((v,i)=>v+q[i]/count),[0,0]);
        use(head,'arrowhead '+name,point);
      }
      const central=c.centralConnections?.[name]??[];
      const value=numbers.get(name)??null;
      const circles=shapes.filter(g=>g.group===stem.group&&g.tag==='circle');
      assert.equal(circles.length,central.length+Number(value!==null),'Wrong Sequence connection circles or number badges: '+name);
      assert.ok(circles.every(g=>g.box?.w>0&&near(g.box.w,g.box.h)&&g.fill===stem.stroke),'Invisible or distorted Sequence circle: '+name);
      const radii={};
      for(const endName of central){
        assert.ok(endName==='source'||endName==='target','Unknown Sequence central endpoint');
        const p=participant(endName==='source'?from:to);
        const g=one(circles.filter(g=>!usedShapes.has(g)&&samePoint(center(g.box),[p.x,y])),'central '+endName+' of '+name);
        radii[endName]=g.box.w/2;
        use(g,'central '+endName+' '+name,center(g.box));
      }
      if(value!==null){
        const g=one(circles.filter(g=>!usedShapes.has(g)&&samePoint(center(g.box),[participant(from).x,y])),'number badge of '+name);
        const t=read(one(exact(String(value)).filter(t=>owns(t,g)&&contains(g.box,[t.x,t.y])),'autonumber '+value+' for '+name));
        assert.ok(t.color!==g.fill,'Invisible Sequence autonumber: '+name);
        use(g,'number '+value,[g.box.x+2,y]);
      }
      rows.set(name,{from,to,texts:chunks,y,points:[start,end],side,radii,value});
    }
    const row=name=>{const r=rows.get(name);assert.ok(r,'Unknown Sequence message: '+name);return r;};
    for(const [name,{message}] of created)assert.equal(row(message).to,name,'Sequence creation must be an incoming message');
    for(const [name,message] of destroyed)assert.ok([row(message).from,row(message).to].includes(name),'Sequence destruction must involve its participant');
    const bars=[];
    for(const a of c.activations??[]){
      const p=participant(a.participant),start=row(a.start),index=c.messages.findIndex(m=>m[2]===a.start);
      const prev=index?row(c.messages[index-1][2]).y:p.start;
      const next=c.messages[index+1]?row(c.messages[index+1][2]).y:p.end;
      const end=a.end===null?null:row(a.end);
      if(!a.explicit)assert.ok(start.to===a.participant&&end?.from===a.participant,'Sequence modifier activation attaches to the wrong side');
      const bar=one(shapes.filter(g=>!usedShapes.has(g)&&rect(g)&&g.box.w<g.box.h&&near(center(g.box)[0],p.x)&&g.box.y>=p.start&&g.box.y+g.box.h<=p.end&&
        (a.explicit?near(g.box.y,prev,.05)&&g.box.y<start.texts[0].y:near(g.box.y,start.y,3))&&
        (end?near(g.box.y+g.box.h,end.y,2):g.box.y+g.box.h>=start.y-1&&g.box.y+g.box.h<next)), 'activation for '+a.participant+' at '+a.start);
      bars.push({name:a.participant,box:bar.box});
      use(bar,'activation '+a.participant,[bar.box.x,center(bar.box)[1]]);
    }
    for(const [name,r] of rows)for(const [i,who] of [r.from,r.to].entries()){
      const p=participant(who),toward=i?-r.side:r.side,[x]=r.points[i];
      const birth=created.get(who)?.message===name,death=destroyed.get(who)===name;
      if(birth||death){
        const glyph=birth?p.first:p.last,face=toward>0?glyph.x+glyph.w:glyph.x;
        assert.ok(near(r.y,p.eventY[birth?0:1],2)&&near(x,face,8)&&(birth?r.y<p.start:r.y>p.end),'Sequence message misses its creation or destruction glyph: '+name);
      }else{
        const active=bars.find(b=>b.name===who&&r.y>=b.box.y-3&&r.y<=b.box.y+b.box.h+1);
        const radius=r.radii[i?'target':'source']??(active?active.box.w/2:0);
        const extra=!i&&r.value!==null?5:0;
        const offset=(x-p.x)*toward;
        assert.ok(r.y>=p.start-1&&r.y<=p.end+1&&offset>=radius-1&&offset<=radius+5+extra,'Sequence message endpoint misses '+who+': '+name);
      }
    }
    let lastNote=c.notesAfter===undefined?-Infinity:row(c.notesAfter).y;
    for(const [name,where,people] of c.notePlacements??[]){
      const t=word(name),ps=(Array.isArray(people)?people:[people]).map(participant);
      // A long over-note can exceed the panel width in this renderer. Check its anchor and vertical band.
      const g=one(shapes.filter(g=>!usedShapes.has(g)&&rect(g)&&owns(t,g)&&near(center(g.box)[0],t.x)&&t.box.y>=g.box.y&&below(t.box,g.box.y+g.box.h)),'note box for '+name);
      const b=g.box,[x,y]=center(b);
      const correct=where==='left'?b.x+b.w<ps[0].x:where==='right'?b.x>ps[0].x:where==='over'&&
        near(x,(ps[0].x+ps.at(-1).x)/2)&&ps.every(p=>contains(b,[p.x,y]));
      assert.ok(correct&&ps.every(p=>b.y>=p.start-1&&b.y+b.h<=p.end+1)&&b.y>lastNote,'Sequence note misplaced or reordered: '+name);
      lastNote=b.y+b.h;
      use(g,'note '+name,[b.x,y]);
    }
    let lastBox=-Infinity;
    for(const spec of c.boxes??[]){
      const g=colored(spec.color),b=g.box;
      const inside=[...participants].filter(([,p])=>contains(b,[p.x,p.start])&&encloses(b,p.first)&&encloses(b,p.last)).map(([name])=>name);
      assert.deepEqual(inside,spec.participants,'Wrong Sequence box ownership');
      assert.ok(b.x>=lastBox-1,'Sequence participant boxes overlap or are reordered');lastBox=b.x+b.w;
      const titles=texts.filter(t=>contrast?sameSequenceOwner(t,g)&&t.layer===data.layers.at(-1):owns(t,g));
      assert.deepEqual(titles.map(t=>t.text),spec.label===null?[]:[spec.label],'Wrong Sequence box label');
      for(const t of titles){read(t,true);assert.ok(encloses(b,t.box)&&t.y<Math.min(...inside.map(n=>participant(n).first.y)),'Sequence box title is outside its header');}
      use(g,'participant box',[b.x,b.y+b.h/2]);
    }
    const inRegion=(r,b)=>r.y>b.y&&r.y<b.y+b.h&&r.points.every(p=>contains(b,p))&&r.texts.every(t=>encloses(b,t.box));
    for(const spec of c.rectangles??[]){
      const g=colored(spec.color),b=g.box;
      assert.deepEqual([...rows].filter(([,r])=>inRegion(r,b)).map(([name])=>name),spec.messages,'Wrong Sequence highlight ownership');
      use(g,'highlight rectangle',[b.x+10,b.y]);
    }
    if(c.sequenceTitle){const t=word(c.sequenceTitle);assert.ok(t.y<Math.min(...[...participants.values()].map(p=>p.first.y)),'Sequence title is not above the diagram');}
    let lastFrame=-Infinity;
    for(const spec of c.fragments??[]){
      const title=word('['+spec.label+']',true),edges=shapes.filter(g=>g.group===title.group&&(horizontal(g)||vertical(g))&&dashed(g));
      assert.equal(edges.length,4,'Missing Sequence fragment border: '+spec.label);
      const b=bounds(edges.flatMap(g=>g.points)),{x,y,w,h}=b;
      const corners=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
      assert.ok(y>lastFrame&&encloses(b,title.box),'Sequence fragment reordered or title outside frame: '+spec.label);lastFrame=y+h;
      for(const [i,p] of corners.entries()){
        const q=corners[(i+1)%4],edge=one(edges.filter(g=>g.points.some(a=>samePoint(a,p))&&g.points.some(a=>samePoint(a,q))),'fragment edge for '+spec.label);
        use(edge,'fragment boundary '+spec.label,midpoint(p,q));
      }
      const tab=one(shapes.filter(g=>g.group===title.group&&g.tag==='polygon'&&g.points.length===5&&drawn(g)&&filled(g)), 'fragment tab for '+spec.label);
      const tabBox=extent(tab),kind=spec.kind==='par_over'?'par':spec.kind;
      const type=read(one(exact(kind).filter(t=>t.group===title.group&&contains(tabBox,[t.x,t.y])),'fragment kind '+kind));
      assert.ok(samePoint([tabBox.x,tabBox.y],corners[0])&&encloses(b,type.box)&&title.y>=type.y,'Sequence fragment tab/title detached: '+spec.label);
      use(tab,'fragment tab '+spec.label,[tabBox.x,center(tabBox)[1]]);
      const sections=spec.sections??[spec.messages],sectionNames=spec.sectionLabels??[spec.elseLabel??spec.andLabel??spec.optionLabel].filter(v=>v!==undefined);
      assert.equal(sectionNames.length,sections.length-1,'Sequence section contract is incomplete');
      const cuts=[y];
      for(const name of sectionNames){
        const t=word('['+name+']',true);
        assert.ok(t.ancestors?.includes(title.group)&&t.group!==title.group,'Sequence section has the wrong fragment: '+name);
        const cut=one(shapes.filter(g=>g.group===t.group&&horizontal(g)&&dashed(g)),'separator for '+name),[a,z]=cut.points;
        assert.ok(samePoint(a,[x,a[1]])&&samePoint(z,[x+w,a[1]])&&a[1]>cuts.at(-1)&&a[1]<t.y&&encloses(b,t.box),'Sequence section separator detached: '+name);
        cuts.push(a[1]);use(cut,'section separator '+name,midpoint(a,z));
      }
      cuts.push(y+h);
      for(const [i,expected] of sections.entries()){
        const section={x,y:cuts[i],w,h:cuts[i+1]-cuts[i]};
        assert.ok(section.h>0&&expected.length,'Empty Sequence fragment section: '+spec.label);
        assert.deepEqual([...rows].filter(([,r])=>inRegion(r,section)).map(([name])=>name),expected,'Wrong Sequence fragment message ownership: '+spec.label);
        const caption=i?one(exact('['+sectionNames[i-1]+']'),'section label'):title;
        assert.ok(encloses(section,caption.box)&&expected.every(name=>row(name).texts[0].y>caption.y),'Sequence section title outside its header');
      }
    }
    for(const name of Object.keys(c.wrapping??{}))row(name);
    for(const absent of c.wrapping?['wrap:','nowrap:']:[])assert.ok(!texts.some(t=>t.text.includes(absent)),'Sequence syntax leaked into a painted label: '+absent);
    assert.equal(usedShapes.size,shapes.length,'Unexpected Sequence geometry');
    assert.equal(usedTexts.size,texts.length,'Unexpected Sequence labels');
    assert.ok(marks.length,'Sequence diagram has no visible marks');
    return marks;
  }
  {
  // Class/ER contracts come from authored fixture metadata and pinned class.md/er.md only.
  // Representative controls stay verbatim; aliases, syntax and upstream cases need metadata.
  const along=(p,s)=>Math.min(...s.endpoints.slice(1).map((q,i)=>segmentDistance(p,s.endpoints[i],q)));
  const dashed=s=>String(s.a?.['stroke-dasharray']??'').split(/[\s,]+/).some(v=>Number(v)>0);
  const follows=(a,b,d)=>{const x=center(a),y=center(b),axis=d==='LR'||d==='RL'?0:1;return (y[axis]-x[axis])*(d==='RL'||d==='BT'?-1:1)>1;};
  const frameOf=boxes=>shapes.filter(g=>g.tag==='rect'&&g.box&&boxes.every(b=>b!==g.box&&contains(g.box,[b.x,b.y])&&contains(g.box,[b.x+b.w,b.y+b.h]))).map(g=>g.box).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
  const openPaths=shapes.filter(s=>s.tag==='path'&&s.fill==='none'&&s.commands.at(-1)?.op!=='Z'&&s.commands.filter(p=>p.op==='M').length===1&&s.endpoints.length>1&&!shapes.some(r=>r.tag==='rect'&&r.group===s.group&&r.box?.h>25));
  if(c.family==='class') {
  if(c.id==='class') {
    const animal=node('Animal'),duck=node('Duck'),wing=node('Wing');
    for(const [owner,members] of [['Animal',['+int age','+eat()']],['Duck',['+swim()']]])for(const member of members)assert.equal(label(member).group,label(owner).group,'Class member has the wrong owner: '+member);
    const inheritance=arrows.find(g=>g.fill==='none'&&distance(g.endpoints[0],animal)<3);
    assert.ok(inheritance&&shapes.some(g=>g.group===inheritance.group&&g!==inheritance&&distance(g.endpoints.at(-1),duck)<3),'Inheritance does not point from Duck to Animal');
    const diamond=arrows.find(g=>g.endpoints.length===4&&distance(g.endpoints[0],duck)<3);
    assert.ok(diamond&&shapes.some(g=>g.group===diamond.group&&g!==diamond&&distance(g.endpoints.at(-1),wing)<3),'Composition is not owned by Duck');
    marks.push({point:inheritance.endpoints[0],kind:'inheritance'},{point:diamond.endpoints[1],kind:'composition'});
  }
    assert.ok(c.id==='class'||c.relations||c.classes||c.namespaces||c.noteStatements,'Class diagram has no independent semantic contract: '+c.id);
    const display=k=>k.label??(k.generic?k.id+'<'+k.generic+'>':k.id);
    const classBox=name=>{const k=c.classes?.find(k=>k.id===name);return node(k?display(k):name);};
    const norm=s=>s.replace(/[~<>:\s]/g,'');
    for(const k of c.classes??[]){
      const header=label(display(k)),box=classBox(k.id);
      if(k.label)assert.ok(!texts.some(t=>t.text===k.id),'Class id is drawn instead of its label: '+k.id);
      for(const m of k.members??[])assert.ok(texts.some(t=>t!==header&&t.y>header.y&&contains(box,[t.x,t.y])&&norm(t.text)===norm(m)),'Class member has the wrong owner: '+m);
      if(k.annotation){const t=texts.find(t=>['«'+k.annotation+'»','<<'+k.annotation+'>>'].includes(t.text));assert.ok(t&&t.y<header.y&&contains(box,[t.x,t.y]),'Class annotation is not in its header: '+k.annotation);}
      marks.push({point:[box.x,box.y+box.h/2],kind:'class box'});
    }

    const kindOf=m=>{
      if(!m)return null;if(m.tag==='circle')return 'lollipop';
      const e=m.endpoints,hollow=m.fill==='none';if(m.tag!=='path'||m.commands.at(-1)?.op!=='Z')return 'unknown';
      if(e.length===3)return hollow?'extension':'unknown';
      if(e.length===4)return Math.hypot(e[2][0]-e[0][0],e[2][1]-e[0][1])>12?(hollow?'aggregation':'composition'):(hollow?'unknown':'dependency');
      return 'unknown';
    };
    const onOutline=(p,m)=>m.tag==='circle'?Math.abs(Math.hypot(p[0]-center(m.box)[0],p[1]-center(m.box)[1])-m.box.w/2)<=1.5:m.endpoints.some((q,i,e)=>segmentDistance(p,q,e[(i+1)%e.length])<=1);
    const touches=(p,m,end)=>{
      if(end.interface)return m?.tag==='circle'&&distance(center(m.box),end.interface)<20;
      if(!m)return boundaryDistance(p,end.box)<3;
      if(m.tag!=='path')return false;
      const tip=m.endpoints[0],far=m.endpoints.reduce((f,q)=>Math.hypot(q[0]-tip[0],q[1]-tip[1])>Math.hypot(f[0]-tip[0],f[1]-tip[1])?q:f);
      return boundaryDistance(tip,end.box)<3&&distance(far,end.box)>distance(tip,end.box)+5;
    };
    // The representative's two-element pairs stay with its preserved control above.
    const relations=(c.relations??[]).filter(r=>r.length>=5),used=new Set();
    assert.ok(c.id==='class'||relations.length===(c.relations??[]).length,'Class relation contract lacks kind, end or line: '+c.id);
    for(const [from,to,kind,end,line,text,multFrom,multTo] of relations){
      // end names the class carrying kind; 'both' or [fromKind,toKind] describe two-ended relations.
      const want=Array.isArray(kind)?kind:[['source','both'].includes(end)?kind:null,['target','both'].includes(end)?kind:null];
      const anchor=(name,k)=>k==='lollipop'?{interface:label(name).box}:{box:classBox(name)},A=anchor(from,want[0]),B=anchor(to,want[1]),found=[];
      for(const s of openPaths)if(!used.has(s)){
        const own=shapes.filter(g=>g.group===s.group&&g!==s);
        for(const [pa,pb] of [[s.endpoints[0],s.endpoints.at(-1)],[s.endpoints.at(-1),s.endpoints[0]]]){
          const ma=own.filter(m=>onOutline(pa,m)),mb=own.filter(m=>onOutline(pb,m));
          if(ma.length>1||mb.length>1||ma.length+mb.length!==own.length||kindOf(ma[0])!==want[0]||kindOf(mb[0])!==want[1])continue;
          if(touches(pa,ma[0],A)&&touches(pb,mb[0],B))found.push({s,pa,pb,ma:ma[0],mb:mb[0]});
        }
      }
      assert.equal(found.length,1,`Missing, ambiguous or wrong class relation ${from} -> ${to}`);
      const {s,pa,pb,ma,mb}=found[0];used.add(s);
      assert.equal(dashed(s),line==='dotted','Wrong class relation line style '+from+' -> '+to);
      if(text){const p=center(label(text).box),d=along(p,s);assert.ok(d<12&&openPaths.every(o=>o===s||along(p,o)>d),'Class relation label is detached: '+text);}
      const tipA=ma?.tag==='path'?ma.endpoints[0]:pa,tipB=mb?.tag==='path'?mb.endpoints[0]:pb;
      for(const [m,near,far] of [[multFrom,tipA,tipB],[multTo,tipB,tipA]])if(m){const q=center(label(m).box),d=Math.hypot(q[0]-near[0],q[1]-near[1]);assert.ok(d<45&&d<Math.hypot(q[0]-far[0],q[1]-far[1]),'Multiplicity is on the wrong end: '+m);}
      if(c.direction&&A.box&&B.box)assert.ok(follows(A.box,B.box,c.direction),'Wrong class layout direction '+c.direction);
      for(const m of [ma,mb])if(m)marks.push({point:m.tag==='circle'?[m.box.x+m.box.w,m.box.y+m.box.h/2]:m.endpoints[0],kind:'class '+kindOf(m)});
      marks.push({point:s.endpoints[0],kind:'class relation line'});
    }
    const visit=(ns,parent)=>{
      const members=n=>[...(n.classes??[]),...(n.children??[]).flatMap(members)],frame=frameOf(members(ns).map(classBox));
      assert.ok(frame&&frame!==parent,'Namespace does not enclose its classes: '+ns.name);
      if(parent)assert.ok(contains(parent,[frame.x,frame.y])&&contains(parent,[frame.x+frame.w,frame.y+frame.h]),'Nested namespace escapes its parent: '+ns.name);
      const children=(ns.children??[]).map(n=>visit(n,frame));
      for(const name of ns.classes??[])assert.ok(children.every(f=>!contains(f,center(classBox(name)))),'Class is drawn in the wrong namespace: '+name);
      if(ns.label){const t=label(ns.label);assert.ok(contains(frame,[t.x,t.y])&&children.every(f=>!contains(f,[t.x,t.y])),'Namespace label is outside its own frame: '+ns.label);}
      const outline=shapes.find(s=>s.box===frame);
      marks.push({point:[frame.x,frame.y+frame.h/2],kind:'class namespace',exactColor:outline.stroke,background:outline.fill,strokeWidth:outline.strokeWidth,segment:[[frame.x,frame.y+4],[frame.x,frame.y+frame.h-4]]});
      return frame;
    };
    for(const ns of c.namespaces??[])visit(ns,null);
    for(const note of c.noteStatements??[]){
      const box=node(note.text),links=openPaths.filter(s=>[s.endpoints[0],s.endpoints.at(-1)].some(p=>boundaryDistance(p,box)<3));
      if(note.target==null)assert.equal(links.length,0,'Floating class note is connected');
      else{
        const target=classBox(note.target),ends=links.map(s=>[s.endpoints[0],s.endpoints.at(-1)]);
        assert.ok(links.length===1&&ends[0].some(p=>boundaryDistance(p,box)<3)&&ends[0].some(p=>boundaryDistance(p,target)<3),'Class note is not attached to '+note.target);
        marks.push({point:links[0].endpoints[0],kind:'class note connector'});
      }
      const outline=shapes.find(s=>s.box===box);
      marks.push({point:[box.x,box.y+box.h/2],kind:'class note',exactColor:outline.stroke,background:outline.fill,strokeWidth:outline.strokeWidth,segment:[[box.x,box.y+4],[box.x,box.y+box.h-4]]});
    }
  }
  if(c.family==='er') {
  if(c.id==='er') {
    const customer=node('CUSTOMER'),order=node('ORDER');assert.ok(customer.y<order.y,'Entity order changed');
    for(const [owner,b,expected] of [['CUSTOMER',customer,['int id PK','string name']],['ORDER',order,['int id PK','int customer FK']]]){
      const rows=Map.groupBy(texts.filter(t=>t.text!==owner&&contains(b,[t.x,t.y])),t=>t.group);
      assert.deepEqual([...rows.values()].map(ts=>ts.sort((a,b)=>a.x-b.x).map(t=>t.text).join(' ')),expected,'Entity attributes have the wrong owner: '+owner);
    }
    const one=shapes.find(g=>g.tag==='path'&&g.commands.filter(p=>p.op==='M').length===2&&g.commands.length===4);
    const many=shapes.find(g=>g.tag==='path'&&g.commands.filter(p=>p.op==='Q').length===2);
    const zero=shapes.find(g=>g.tag==='circle');
    assert.ok(one&&many&&zero,'Missing exactly-one / zero-or-more marks');
    assert.ok(distance(one.endpoints[0],customer)<20&&distance(many.endpoints[0],order)<3&&Number(zero.a.cy)<order.y,'Cardinalities attached to wrong entities');
    marks.push({point:one.endpoints[0],kind:'one'},{point:many.endpoints[0],kind:'many'},{point:[+zero.a.cx+(+zero.a.r),+zero.a.cy],kind:'zero'});
  }
    assert.ok(c.id==='er'||c.relationships||c.attributes||c.entities||c.subgraphs,'ER diagram has no independent semantic contract: '+c.id);
    const display=n=>c.entities?.find(e=>e.name===n)?.alias??n,entity=n=>node(display(n));
    for(const e of c.entities??[]){const b=entity(e.name);if(e.alias)assert.ok(!texts.some(t=>t.text===e.name),'Entity name is drawn instead of its alias: '+e.name);marks.push({point:[b.x,b.y+b.h/2],kind:'ER entity'});}
    for(const at of c.attributes??[]){
      const box=entity(at.entity),inside=texts.filter(t=>contains(box,[t.x,t.y])),name=inside.find(t=>t.text===at.name);
      assert.ok(name,'Attribute has the wrong owner: '+at.entity+'.'+at.name);
      const row=inside.filter(t=>t.group===name.group).sort((a,b)=>a.x-b.x),rest=row.slice(2).map(t=>t.text);
      assert.ok(row[0]?.text===(at.displayType??at.type)&&row[1]===name,'Attribute type and name changed: '+at.entity+'.'+at.name);
      assert.ok(!at.comment||rest.includes(at.comment),'Attribute comment has the wrong owner: '+at.name);
      assert.deepEqual(rest.filter(s=>s!==at.comment).join(',').split(/[\s,]+/).filter(Boolean).sort(),[...(at.keys??[])].sort(),'Attribute keys changed: '+at.entity+'.'+at.name);
    }
    // The pinned renderer draws one mark group per end and none at a `u` (mdParent) end.
    const erEnd=g=>{
      const n={bars:0,crows:0,circles:0,other:0},axis=[],points=[];let mark;
      for(const s of shapes.filter(s=>s.group===g)){
        if(s.tag==='circle'){const p=center(s.box);n.circles++;axis.push(p);points.push(p);mark??=[s.box.x+s.box.w,p[1]];continue;}
        if(s.tag!=='path'||s.commands.at(-1)?.op==='Z'){n.other++;continue;}
        mark??=s.endpoints[0];
        s.commands.forEach((m,i)=>{if(m.op!=='M')return;const next=s.commands[i+1]?.op,a=s.endpoints[i],b=s.endpoints[i+1];
          if(next==='L'){n.bars++;axis.push([(a[0]+b[0])/2,(a[1]+b[1])/2]);points.push(a,b);}
          else if(next==='Q'){n.crows++;axis.push(b);points.push(a,b);}
          else n.other++;});
      }
      const is=(...v)=>[n.bars,n.crows,n.circles,n.other].join()===[...v,0].join();
      return {counts:n,axis,points,mark,kind:is(2,0,0)?'onlyOne':is(1,0,1)?'zeroOrOne':is(1,2,0)?'oneOrMore':is(0,2,1)?'zeroOrMore':'unknown'};
    };
    const stems=openPaths.filter(s=>shapes.some(g=>g.parent===s.group)),usedLines=new Set();
    for(const [from,to,fromCard,toCard,line,text] of c.relationships??[]){
      const a=entity(from),b=entity(to),found=stems.filter(s=>!usedLines.has(s)&&[[a,b],[b,a]].some(([x,y])=>boundaryDistance(s.endpoints[0],x)<3&&boundaryDistance(s.endpoints.at(-1),y)<3));
      assert.equal(found.length,1,`Missing or ambiguous ER relationship ${from} -> ${to}`);
      const s=found[0],ends=[...new Set(shapes.filter(g=>g.parent===s.group).map(g=>g.group))].map(erEnd);usedLines.add(s);
      assert.equal(ends.length,[fromCard,toCard].filter(k=>k!=='parent').length,'ER relationship needs one cardinality per marked end: '+from+' -> '+to);
      for(const [card,own,other,name] of [[fromCard,a,b,from],[toCard,b,a,to]]){
        const at=ends.filter(e=>e.points.length&&e.points.every(p=>distance(p,own)<36&&distance(p,own)<distance(p,other)));
        if(card==='parent'){assert.equal(at.length,0,'Unexpected cardinality mark at the parent end: '+name);continue;}
        assert.equal(at.length,1,'Cardinality is attached to the wrong endpoint: '+name);
        assert.equal(at[0].kind,card,'Wrong ER cardinality at '+name+' '+JSON.stringify(at[0].counts));
        assert.ok(at[0].axis.every(p=>along(p,s)<=1.5),'Cardinality is detached from its relationship line: '+name);
        marks.push({point:at[0].mark,kind:'ER '+card});
      }
      assert.equal(dashed(s),line==='nonIdentifying','Wrong identifying line style '+from+' -> '+to);
      if(text){const p=center(label(text).box),d=along(p,s);assert.ok(d<12&&stems.every(o=>o===s||along(p,o)>d),'Relationship label is detached: '+text);}
      marks.push({point:s.endpoints[0],kind:'ER relationship line'});
    }
    for(const sg of c.subgraphs??[]){
      const boxes=sg.entities.map(entity),frame=frameOf(boxes);
      assert.ok(frame,'ER subgraph does not enclose its entities: '+sg.id);
      for(const name of c.subgraphs.flatMap(s=>s===sg?[]:s.entities))assert.ok(!contains(frame,center(entity(name))),'ER subgraph encloses a foreign entity: '+name);
      if(sg.title){const t=label(sg.title);assert.ok(contains(frame,[t.x,t.y])&&boxes.every(b=>!contains(b,[t.x,t.y])),'ER subgraph title is outside its frame: '+sg.title);}
      if(sg.direction)for(let i=1;i<boxes.length;i++)assert.ok(follows(boxes[i-1],boxes[i],sg.direction),'Wrong effective ER subgraph direction: '+sg.id);
      marks.push({point:[frame.x,frame.y+frame.h/2],kind:'ER subgraph'});
    }
  }
  }
  if(c.family==='pie'&&c.proportions) {
    const slices=shapes.filter(g=>g.tag==='path'&&g.commands.some(p=>p.op==='A'));
    assert.equal(slices.length,c.proportions.length);
    for(const [i,g] of slices.entries()){
      const arc=g.commands.find(p=>p.op==='A'),first=g.commands[0].v,end=arc.v.slice(-2),radius=arc.v[0];
      let angle=Math.atan2(end[1],end[0])-Math.atan2(first[1],first[0]);if(angle<=0)angle+=Math.PI*2;
      assert.ok(Math.abs(angle/(Math.PI*2)-c.proportions[i])<0.001,'Wrong pie proportion '+i);
      const middle=Math.atan2(first[1],first[0])+angle/2;
      marks.push({point:[g.offset.x+Math.cos(middle)*radius*.45,g.offset.y+Math.sin(middle)*radius*.45],kind:'slice',color:g.fill});
    }
  }
  if(c.family==='gantt')marks.push(...ganttVerdict(c,data));
  if(c.family==='architecture'){
    const services=c.services??c.serviceIcons?.map((s,i)=>({...s,label:c.labels[i]}))??[{id:'a',label:'Server',icon:'server'},{id:'b',label:'Store',icon:'database'}];
    const nodes=new Map(),groups=new Map();
    const icon=(name,backdrop,textIcon=false)=>{
      assert.ok(architectureArt.has(name),'Unknown pinned artwork');
      const expected=artLeaves(architectureArt.get(name)),actual=shapes.filter(s=>s.group===backdrop.group||s.ancestors?.includes(backdrop.group));
      assert.equal(actual.length,expected.filter(e=>e.tag!=='text').length,'Missing or extra artwork primitive '+name);
      const remaining=[...actual];
      for(const primitive of expected){
        if(primitive.tag==='text'){
          assert.ok(texts.some(t=>t.text==='?'&&t.ancestors?.includes(backdrop.group)&&contains(backdrop.box,[t.x,t.y])),'Missing unknown-icon question mark');continue;
        }
        const index=remaining.findIndex(s=>s.tag===primitive.tag&&Object.entries(primitive.attrs).every(([k,v])=>String(s.a[k])===String(v)));
        assert.ok(index>=0,'Wrong pinned '+name+' artwork');
        const [shape]=remaining.splice(index,1);assert.deepEqual(shape.matrix,backdrop.matrix,'Detached icon primitive '+name);
      }
      marks.push({point:center(backdrop.box),region:backdrop.box,asset:name,textIcon,kind:'bundled '+name+' icon'});
    };
    for(const item of services){
      const t=label(item.label);assert.equal(t.text,item.label,'Wrong service name');
      const squares=shapes.filter(s=>s.tag==='rect'&&Math.abs(s.box.w-80)<.1&&Math.abs(s.box.h-80)<.1&&s.fill==='#087ebf'&&t.ancestors?.includes(s.parent));
      assert.equal(squares.length,1,'Missing service icon square '+item.label);
      const square=squares[0],b=square.box;assert.ok(Math.abs(t.x-center(b)[0])<1&&t.y>b.y+b.h,'Wrong service label placement');
      nodes.set(item.id,{...item,box:b,region:{...b,h:t.y+t.fontDescent-b.y}});
      icon(item.icon??'blank',square,!!item.textIcon);
      if(item.textIcon)assert.ok(texts.some(s=>s.text===item.textIcon&&contains(b,[s.x,s.y])),'Missing service text icon');
    }
    for(const group of c.groups??[]){
      const t=label(group.label),regions=shapes.filter(s=>s.tag==='rect'&&s.fill==='none'&&s.a['stroke-dasharray']&&contains(s.box,[t.x,t.y]));
      regions.sort((a,b)=>a.box.w*a.box.h-b.box.w*b.box.h);assert.ok(regions.length,'Missing architecture group');
      groups.set(group.id,{...group,box:regions[0].box});
      const square=shapes.find(s=>s.tag==='rect'&&s.fill==='#087ebf'&&s.box.w<80&&t.ancestors?.includes(s.parent));
      assert.ok(square,'Missing group artwork');icon(group.icon,square);
      marks.push({point:[regions[0].box.x,regions[0].box.y+regions[0].box.h/2],kind:'architecture group boundary'});
    }
    const junctions=shapes.filter(s=>s.tag==='rect'&&s.a['fill-opacity']==='0'&&s.box.w===80&&s.box.h===80);
    assert.equal(junctions.length,c.junctions?.length??0,'Wrong junction count');
    for(const [i,item] of (c.junctions??[]).entries())nodes.set(item.id,{...item,box:junctions[i].box,region:junctions[i].box,junction:true});
    for(const item of [...nodes.values(),...groups.values()])for(const group of groups.values())if(group.id!==item.id){
      const parent=item.group??item.parent,inside=contains(group.box,[item.box.x,item.box.y])&&contains(group.box,[item.box.x+item.box.w,item.box.y+item.box.h]);
      if(parent===group.id)assert.ok(inside,'Wrong architecture group ownership '+item.id);
      if(!parent)assert.ok(!inside,'Ungrouped item moved into a group');
    }
    for(const alignment of c.alignments??[]){const values=alignment.members.map(id=>center(nodes.get(id).box)[alignment.axis==='row'?1:0]);assert.ok(Math.max(...values)-Math.min(...values)<1,'Architecture alignment lost');}
    const edges=c.architectureEdges??(c.serviceIcons?[]:[{from:'a',fromSide:'R',to:'b',toSide:'L',arrowheads:[]}]);
    const anchor=(id,side,group)=>{const n=nodes.get(id);assert.ok(n,'Unknown architecture endpoint');const b=group?groups.get(n.group).box:n.region,[x,y]=center(n.box);if(n.junction)return [x,y];return side==='L'?[b.x,y]:side==='R'?[b.x+b.w,y]:side==='T'?[x,b.y]:[x,b.y+b.h];};
    for(const relation of edges){
      const a=anchor(relation.from,relation.fromSide,relation.fromGroup),b=anchor(relation.to,relation.toSide,relation.toGroup);
      const matches=shapes.filter(s=>s.tag==='path'&&s.fill==='none'&&s.endpoints.length>=2&&Math.hypot(s.endpoints[0][0]-a[0],s.endpoints[0][1]-a[1])<1&&Math.hypot(s.endpoints.at(-1)[0]-b[0],s.endpoints.at(-1)[1]-b[1])<1);
      assert.equal(matches.length,1,'Architecture link disconnected or attached to wrong side');const edge=matches[0];
      const heads=shapes.filter(s=>s.tag==='polygon'&&s.group===edge.group);assert.equal(heads.length,relation.arrowheads.length,'Wrong architecture arrow count');
      for(const end of relation.arrowheads){
        const p=end==='start'?edge.endpoints[0]:edge.endpoints.at(-1),near=end==='start'?edge.endpoints[1]:edge.endpoints.at(-2),out=[p[0]-near[0],p[1]-near[1]];
        const found=heads.find(head=>{const ps=head.points;if(ps.length!==3)return false;const lengths=ps.map((v,i)=>Math.hypot(v[0]-ps[(i+1)%3][0],v[1]-ps[(i+1)%3][1])),baseIndex=lengths.indexOf(Math.min(...lengths)),tip=ps[(baseIndex+2)%3],base=ps[baseIndex].map((v,i)=>(v+ps[(baseIndex+1)%3][i])/2);return Math.hypot(tip[0]-p[0],tip[1]-p[1])<3&&(tip[0]-base[0])*out[0]+(tip[1]-base[1])*out[1]>0;});
        assert.ok(found,'Architecture arrow reversed or on wrong endpoint');
      }
      if(relation.label)assert.ok(label(relation.label).ancestors?.includes(edge.group),'Architecture edge label has wrong owner');
      marks.push({point:edge.endpoints[0].map((v,i)=>(v+edge.endpoints[1][i])/2),kind:'architecture connector'});
    }
  }
  if(c.packetFields){
    const segments=c.packetFields.flatMap(([name,first,last])=>{const out=[];for(let start=first;start<=last;){const row=Math.floor(start/32),end=Math.min(last,(row+1)*32-1);out.push({name,first:start,last:end,bits:end-start+1,row});start=end+1;}return out;});
    const boxes=shapes.filter(s=>s.tag==='rect'&&s.box.h>25).map(s=>s.box).sort((a,b)=>a.y-b.y||a.x-b.x);assert.equal(boxes.length,segments.length,'Wrong packet field segment count');
    const fields=segments.map((seg,i)=>{const box=boxes[i];assert.ok(texts.some(t=>t.text===seg.name&&contains(box,[t.x,t.y-3])),'Missing packet field label '+seg.name);
      const a=label(String(seg.first)),b=label(String(seg.last));
      assert.ok(a.y<box.y&&box.y-a.y<10&&b.y<box.y&&box.y-b.y<10,'Packet bit labels left their row');
      assert.ok(seg.bits===1?Math.abs(center(box)[0]-a.x)<1:Math.abs(box.x-a.x)<1&&Math.abs(box.x+box.w-b.x)<1,'Packet bit range is mislabelled');return {...seg,box};});
    // The pinned, non-configurable default leaves five SVG units between fields.
    const unit=(fields[0].box.w+5)/fields[0].bits,origin=fields[0].box.x-(fields[0].first%32)*unit,rows=new Map();
    for(const f of fields){assert.ok(Math.abs(f.box.w+5-f.bits*unit)<1&&Math.abs(f.box.x-origin-(f.first%32)*unit)<1,'Packet widths or columns lose bit positions');if(rows.has(f.row))assert.ok(Math.abs(rows.get(f.row)-f.box.y)<1,'Packet field escaped its row');else rows.set(f.row,f.box.y);marks.push({point:[f.box.x,f.box.y+f.box.h/2],kind:'packet field'});}
    const ordered=[...rows].sort((a,b)=>a[0]-b[0]);for(let i=1;i<ordered.length;i++)assert.ok(ordered[i][1]>ordered[i-1][1],'Packet rows reversed');
  }
  if(c.family==='eventmodeling')marks.push(...eventModelVerdict(c,data));
  if(c.railroadTerminal){
    const terminal=node(c.railroadTerminal),ends=shapes.filter(g=>g.tag==='circle');assert.equal(ends.length,2,'Railroad start/end missing');
    for(const end of ends){const link=shapes.find(g=>g.tag==='path'&&g.endpoints.some(p=>distance(p,end.box)<1)&&g.endpoints.some(p=>distance(p,terminal)<1));assert.ok(link,'Railroad terminal disconnected');marks.push({point:link.endpoints[0],kind:'railroad track'});}
  }
  if(c.family==='railroad'){
    assert.ok(c.railroadRules?.length,'Railroad diagram has no independent rule contract');
    // Trees are hand-written from fixture source and pinned notation docs; geometry is only measured.
    const near=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<1,ruleName=t=>t.text.replace(/\s*(?:=|::=|<-)$/,'');
    const rules=[...Map.groupBy(shapes.filter(g=>g.tag==='circle'),g=>g.parent)].sort((a,b)=>a[0]-b[0]),seen=new Set(),words=new Set();
    assert.equal(rules.length,c.railroadRules.length,'Railroad rules missing or duplicated');
    const operation={sequence:n=>n[0]==='sequence',choice:n=>n[0]==='choice',optional:n=>n[0]==='optional'||n[0]==='repeat'&&n[1]===0&&n[2]===1,oneOrMore:n=>n[0]==='repeat'&&n[1]===1&&n[2]===null,zeroOrMore:n=>n[0]==='repeat'&&n[1]===0&&n[2]===null,terminal:n=>n[0]==='terminal',nonterminal:n=>n[0]==='nonterminal',special:n=>n[0]==='special'};
    let previous=-Infinity;
    for(const rule of c.railroadRules){
      assert.ok(rule.tree,'Missing railroad expression tree for '+rule.name);
      // Declared leaves, operations and repetition bounds must agree with the tree, so neither drifts alone.
      const all=[],walk=(n,wrap)=>{all.push({n,wrap});if(n[0]==='optional')walk(n[1],[0,1]);else if(n[0]==='repeat')walk(n[3],[n[1],n[2]]);else if(n[0]==='sequence'||n[0]==='choice')n.slice(1).forEach(a=>walk(a,null));};
      walk(rule.tree,null);
      const leaves=all.filter(({n})=>['terminal','nonterminal','special'].includes(n[0])).map(({n,wrap})=>({op:n[0],text:n[1],wrap}));
      if(rule.root)assert.equal(rule.tree[0],rule.root,rule.name+' tree changes its declared root');
      for(const op of rule.operations??[])if(operation[op])assert.ok(all.some(({n})=>operation[op](n)),rule.name+' tree omits declared operation '+op);
      for(const [key,op] of [['terminals','terminal'],['nonterminals','nonterminal'],['specials','special'],['numericValues','terminal']])for(const text of rule[key]??[])assert.ok(leaves.some(l=>l.op===op&&l.text===text),rule.name+' tree omits declared '+op+' '+text);
      for(const p of rule.predicates??[])assert.ok(leaves.some(l=>l.op==='special'&&l.text===p.drawn),rule.name+' tree omits predicate '+p.drawn);
      for(const text of [rule.left,rule.except].filter(Boolean))assert.ok(leaves.some(l=>l.text===text),rule.name+' tree omits exception operand '+text);
      for(const list of [rule.alternatives,rule.orderedAlternatives].filter(Boolean))assert.ok(all.some(({n})=>n[0]==='choice'&&n.slice(1).map(a=>a[1]).join('\n')===list.join('\n')),rule.name+' tree changes declared alternatives');
      for(const r of rule.repetitions??[]){const text=r.text.match(/"([^"]*)"/)[1];assert.ok(leaves.some(l=>l.text===text&&l.wrap?.[0]===r.min&&l.wrap?.[1]===r.max),rule.name+' tree changes repetition '+r.text);}
      const owned=id=>g=>g.ancestors.includes(id),boxed=id=>t=>shapes.some(s=>s.tag==='rect'&&owned(id)(s)&&contains(s.box,[t.x,t.y]));
      const found=rules.find(([id])=>!seen.has(id)&&texts.some(t=>owned(id)(t)&&ruleName(t)===rule.name&&!boxed(id)(t)));
      assert.ok(found,'Missing railroad rule '+rule.name);
      const [id,ends]=found,inRule=owned(id);seen.add(id);
      assert.equal(ends.length,2,'Railroad start/end missing for '+rule.name);
      const [start,end]=ends.toSorted((a,b)=>a.box.x-b.box.x),y=center(start.box)[1],name=texts.find(t=>inRule(t)&&ruleName(t)===rule.name&&!boxed(id)(t));
      assert.ok(Math.abs(center(end.box)[1]-y)<1&&y>previous,'Railroad rule track or rule order changed for '+rule.name);previous=y;
      assert.ok(name.x<start.box.x&&Math.abs(name.y-y)<2,'Railroad rule name is detached from its track '+rule.name);words.add(name);
      const boxes=shapes.filter(g=>g.tag==='rect'&&inRule(g)).map(g=>({g,text:texts.find(t=>t.group===g.group&&contains(g.box,[t.x,t.y]))}));
      const open=new Set(shapes.filter(g=>g.tag==='path'&&inRule(g))),used=new Set();
      for(const t of open)assert.ok(t.commands.every((k,i)=>i?k.op==='L'||k.op==='A':k.op==='M'),'Railroad track is not one line-and-arc path');
      const joins=(t,a,b)=>near(t.endpoints[0],a)&&near(t.endpoints.at(-1),b)||near(t.endpoints[0],b)&&near(t.endpoints.at(-1),a);
      const take=(a,b)=>{if(near(a,b))return true;const t=[...open].find(t=>joins(t,a,b));open.delete(t);return t;};
      const across=(p,dir)=>[...open].flatMap(t=>near(t.endpoints[0],p)?[t.endpoints.at(-1)]:near(t.endpoints.at(-1),p)?[t.endpoints[0]]:[]).find(q=>dir*(q[0]-p[0])>1&&Math.abs(q[1]-p[1])<1);
      const branch=(p,dir)=>across(p,dir)??[...open].flatMap(t=>dir<0&&near(t.endpoints.at(-1),p)?[t.endpoints[0]]:dir>0&&near(t.endpoints[0],p)?[t.endpoints.at(-1)]:[])[0];
      const ys=t=>t.endpoints.map(p=>p[1]),dashed=g=>!!g.a['stroke-dasharray']&&g.a['stroke-dasharray']!=='none',round=g=>Number(g.a.rx)>0;
      const kinds={terminal:g=>round(g)&&!dashed(g),nonterminal:g=>!round(g)&&!dashed(g),special:dashed};
      const resolve=([op,...args])=>{
        if(kinds[op]){
          const drawn=op==='special'?['? '+args[0]+' ?',args[0]]:[args[0]],leaf=boxes.find(b=>!used.has(b)&&drawn.includes(b.text?.text));
          assert.ok(leaf,'Missing railroad '+op+' '+args[0]+' in '+rule.name);assert.ok(kinds[op](leaf.g),'Railroad '+args[0]+' is not drawn as a '+op);
          used.add(leaf);words.add(leaf.text);const b=leaf.g.box,cy=b.y+b.h/2;marks.push({point:[b.x,cy],kind:'railroad '+op+' '+args[0]});
          return {entry:[b.x,cy],exit:[b.x+b.w,cy],top:b.y,bottom:b.y+b.h};
        }
        if(op==='sequence'){
          const parts=args.map(resolve);
          for(let i=1;i<parts.length;i++)assert.ok(parts[i].entry[0]>=parts[i-1].exit[0]-1&&take(parts[i-1].exit,parts[i].entry),'Railroad sequence is broken in '+rule.name);
          return {entry:parts[0].entry,exit:parts.at(-1).exit,top:Math.min(...parts.map(p=>p.top)),bottom:Math.max(...parts.map(p=>p.bottom))};
        }
        if(op==='choice'){
          const parts=args.map(resolve),E=branch(parts[0].entry,-1),X=branch(parts[0].exit,1);
          assert.ok(E&&X&&Math.abs(E[1]-X[1])<1&&E[0]<X[0],'Railroad choice has no shared entry and exit in '+rule.name);
          for(const [i,p] of parts.entries()){
            assert.ok(take(E,p.entry)&&take(p.exit,X),'Railroad choice branch is detached in '+rule.name);
            assert.ok(!i||p.top>parts[i-1].bottom-1,'Railroad choice branches are not stacked in source order in '+rule.name);
          }
          return {entry:E,exit:X,top:Math.min(...parts.map(p=>p.top)),bottom:Math.max(...parts.map(p=>p.bottom))};
        }
        assert.ok(op==='optional'||op==='repeat','Unknown railroad expression '+op);
        const [min,max,item]=op==='optional'?[0,1,args[0]]:args,p=resolve(item),E=across(p.entry,-1),X=across(p.exit,1);
        assert.ok(E&&X&&take(E,p.entry)&&take(p.exit,X),'Railroad '+op+' is detached from its track in '+rule.name);
        let loop;
        if(!(min===0&&max===1)){
          loop=[...open].find(t=>(joins(t,p.exit,p.entry)||joins(t,X,E))&&Math.max(...ys(t))>p.bottom+1);
          assert.ok(loop,'Railroad repetition has no loop below in '+rule.name);open.delete(loop);
          const low=Math.max(...ys(loop));marks.push({point:[loop.endpoints.find(q=>Math.abs(q[1]-low)<.5)[0],low],kind:'railroad loop'});
        }
        const skip=[...open].find(t=>joins(t,E,X)&&Math.min(...ys(t))<p.top-1);
        assert.equal(!!skip,min===0,'Railroad '+op+' bypass does not match its minimum in '+rule.name);
        if(skip){open.delete(skip);const high=Math.min(...ys(skip));marks.push({point:[skip.endpoints.find(q=>Math.abs(q[1]-high)<.5)[0],high],kind:'railroad bypass'});}
        return {entry:E,exit:X,top:skip?high(skip):p.top,bottom:loop?Math.max(...ys(loop)):p.bottom};
        function high(t){return Math.min(...ys(t));}
      };
      const tree=resolve(rule.tree);
      assert.ok(take([start.box.x+start.box.w,y],tree.entry)&&take(tree.exit,[end.box.x,y]),'Railroad rule track does not run from start to end in '+rule.name);
      assert.equal(open.size,0,'Unexpected railroad track in '+rule.name);assert.equal(used.size,boxes.length,'Unexpected railroad box in '+rule.name);
      marks.push({point:[start.box.x,y],kind:'railroad start '+rule.name},{point:[end.box.x+end.box.w,y],kind:'railroad end '+rule.name});
    }
    assert.ok(texts.every(t=>words.has(t)),'Unexpected railroad text');
  }
  if(c.family==='usecase'){
    assert.ok(c.usecaseRelations||c.actors||c.useCases,'Use-case diagram has no independent element contract');
    // Elements, owners, markers and directions come from fixture source and pinned docs; geometry is only measured.
    const hull=ps=>{const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);return {x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};};
    const corners=b=>[[b.x,b.y],[b.x+b.w,b.y],[b.x,b.y+b.h],[b.x+b.w,b.y+b.h]],accounted=new Set();
    const nodes=new Map([...(c.actors??[]).map(n=>({...n,actor:true})),...(c.useCases??[])].map(n=>{
      const t=label(n.label),own=shapes.filter(s=>s.ancestors.includes(t.group)),words=texts.filter(u=>u.ancestors.includes(t.group));
      const body=own.find(s=>s.group===t.group&&(s.tag==='ellipse'||s.tag==='rect'));
      const box=n.actor?hull([...own.flatMap(s=>s.box?corners(s.box):s.endpoints),...words.flatMap(u=>corners(u.box))]):body?.box;
      words.forEach(u=>accounted.add(u));return [n.id,{...n,t,own,words,body,box}];
    })),all=[...nodes.values()];
    for(const n of all){
      const paths=n.own.filter(s=>s.tag==='path'),z=s=>s.commands.filter(k=>k.op==='Z').length,strokes=paths.filter(s=>s.commands.length===2&&s.commands[1].op==='L'),stereo=n.words.filter(u=>/^«.*»$/.test(u.text));
      assert.deepEqual(stereo.map(u=>u.text),n.stereotype?['«'+n.stereotype+'»']:[],'Wrong use-case stereotype for '+n.id);
      for(const u of stereo)assert.ok(u.y<n.t.y,'Use-case stereotype is not above '+n.id);
      assert.equal(strokes.length,n.business?1:0,'Wrong business marker for '+n.id);
      if(n.actor){
        assert.ok(!n.body,'Actor '+n.id+' is drawn as a use case');
        const variant=n.own.some(s=>s.tag==='circle')&&paths.some(s=>z(s)===1&&s.commands.every(k=>'MLZ'.includes(k.op)))?'hollow':paths.some(s=>z(s)===2&&s.commands.some(k=>k.op==='C'))?'awesome':paths.some(s=>z(s)===1&&s.commands.some(k=>k.op==='C')&&s.commands.at(-1).op!=='Z')?'normal':'none';
        assert.equal(variant,n.type??'normal','Wrong actor glyph for '+n.id);
        const glyph=hull(n.own.filter(s=>!strokes.includes(s)).flatMap(s=>s.box?corners(s.box):s.endpoints));
        assert.ok(glyph.y+glyph.h<=Math.min(...n.words.map(u=>u.box.y))+3,'Actor label is not below its glyph '+n.id);
        marks.push({point:[glyph.x+glyph.w/2,glyph.y+1],kind:'use-case actor '+n.id});
      }else{
        assert.ok(n.body,'Missing use-case outline for '+n.id);
        assert.equal(n.body.tag,n.shape==='rect'?'rect':'ellipse','Wrong use-case shape for '+n.id);
        assert.ok(n.words.every(u=>contains(n.box,[u.x,u.y])),'Use-case text escaped '+n.id);
        marks.push({point:[n.box.x,n.box.y+n.box.h/2],kind:'use-case '+n.body.tag+' '+n.id});
      }
    }
    // Ellipse distance is measured along the ray from its center; markers keep the pinned 1.1-2px outline gap.
    const outline=(p,n)=>{if(n.actor)return distance(p,n.box);if(n.body.tag==='rect')return boundaryDistance(p,n.box);const [cx,cy]=center(n.box),dx=p[0]-cx,dy=p[1]-cy,k=Math.hypot(dx/(n.box.w/2),dy/(n.box.h/2));return k?Math.hypot(dx,dy)*Math.abs(1-1/k):Math.min(n.box.w,n.box.h)/2;};
    const nearest=p=>all.toSorted((a,b)=>outline(p,a)-outline(p,b))[0],reach=(p,n)=>outline(p,n)<(n.actor?40:2.5)&&nearest(p)===n;
    const owned=new Set(all.flatMap(n=>n.own)),edges=shapes.filter(s=>s.tag==='path'&&!owned.has(s)&&s.commands.at(-1)?.op!=='Z'&&s.commands.filter(k=>k.op==='M').length===1&&s.endpoints.length>1);
    const markersOf=e=>shapes.filter(s=>s!==e&&s.tag==='path'&&s.group===e.group&&!owned.has(s));
    const kind=m=>m.commands.some(k=>k.op==='A')?'circle':m.commands.filter(k=>k.op==='M').length===2?'cross':m.commands.at(-1)?.op==='Z'&&m.endpoints.length===3?(Math.max(m.box.w,m.box.h)>12?'extension':'point'):'unknown';
    const apex=m=>{const [p,q,r]=m.endpoints,side=(u,v)=>Math.hypot(u[0]-v[0],u[1]-v[1]),s=[side(q,r),side(p,r),side(p,q)];return m.endpoints[s.indexOf(Math.min(...s))];};
    const toward=(m,n)=>{const k=kind(m);if(k==='point'||k==='extension')return apex(m);const ps=m.endpoints.toSorted((a,b)=>outline(a,n)-outline(b,n));return k==='cross'?[(ps[0][0]+ps[1][0])/2,(ps[0][1]+ps[1][1])/2]:ps[0];};
    const visual={point:['none','point'],reversedPoint:['point','none'],line:['none','none'],circle:['none','circle'],reversedCircle:['circle','none'],cross:['none','cross'],reversedCross:['cross','none']};
    const used=new Set(),drawn=[],segments=e=>e.endpoints.slice(1).map((p,i)=>[e.endpoints[i],p]);
    for(const r of c.usecaseRelations??[]){
      const a=nodes.get(r.from),b=nodes.get(r.to);assert.ok(a&&b,'Undeclared use-case endpoint '+(a?r.to:r.from));
      const want=r.type==='generalization'?['none','extension']:visual[r.arrowType];assert.ok(want,'Unknown use-case arrow '+r.arrowType);
      const options=edges.filter(e=>!used.has(e)).map(e=>{
        const ms=markersOf(e),p=e.endpoints[0],q=e.endpoints.at(-1),[s,t]=outline(p,b)+outline(q,a)<outline(p,a)+outline(q,b)?[q,p]:[p,q];
        const side=m=>{const mc=center(hull(m.endpoints));return Math.hypot(mc[0]-s[0],mc[1]-s[1])<Math.hypot(mc[0]-t[0],mc[1]-t[1])?0:1;};
        const at=[ms.filter(m=>side(m)===0),ms.filter(m=>side(m)===1)];
        return {e,at,points:[at[0].length?toward(at[0][0],a):s,at[1].length?toward(at[1][0],b):t]};
      }).filter(o=>reach(o.points[0],a)&&reach(o.points[1],b));
      assert.equal(options.length,1,'Use-case relation '+r.from+' -> '+r.to+' is missing or ambiguous');
      const {e,at,points}=options[0];used.add(e);
      for(const i of [0,1]){
        const n=i?b:a,ms=at[i];
        assert.deepEqual(ms.map(kind),want[i]==='none'?[]:[want[i]],'Wrong use-case '+(i?'end':'start')+' marker for '+r.from+' -> '+r.to);
        if(ms.length&&(want[i]==='point'||want[i]==='extension')){const tip=apex(ms[0]),base=ms[0].endpoints.filter(p=>p!==tip),mid=[(base[0][0]+base[1][0])/2,(base[0][1]+base[1][1])/2];assert.ok(outline(tip,n)<outline(mid,n),'Use-case arrowhead is reversed for '+r.from+' -> '+r.to);}
        if(ms.length)marks.push({point:center(hull(ms[0].endpoints)),kind:'use-case '+want[i]+' marker'});
      }
      assert.equal(!!e.a['stroke-dasharray'],r.type==='include'||r.type==='extend','Wrong use-case line pattern for '+r.from+' -> '+r.to);
      drawn.push({r,a,b,e});marks.push({point:points[0],kind:'use-case relation '+r.from+' -> '+r.to});
    }
    for(const {r,e} of drawn.filter(d=>d.r.label)){
      const t=texts.find(u=>u.text===r.label||r.type&&u.text==='«'+r.label+'»');assert.ok(t,'Missing use-case relation label '+r.label);accounted.add(t);
      const gap=f=>Math.min(...segments(f).map(([p,q])=>segmentDistance(center(t.box),p,q)));
      assert.ok(gap(e)<24&&drawn.every(o=>o.e===e||gap(o.e)>gap(e)),'Use-case relation label '+r.label+' is detached');
    }
    const axis={LR:[0,1],RL:[0,-1],TB:[1,1],BT:[1,-1]}[c.direction];
    if(c.direction){assert.ok(axis,'Unknown use-case direction '+c.direction);for(const {r,a,b} of drawn)assert.ok((center(b.box)[axis[0]]-center(a.box)[axis[0]])*axis[1]>20,'Use-case direction '+c.direction+' lost for '+r.from+' -> '+r.to);}
    const longer=drawn.filter(d=>(d.r.minlen??1)>1);
    if(longer.length){
      const ones=drawn.filter(d=>(d.r.minlen??1)===1),spread=i=>Math.max(...ones.map(d=>center(d.b.box)[i]))-Math.min(...ones.map(d=>center(d.b.box)[i])),i=axis?axis[0]:spread(0)<spread(1)?0:1;
      const sep=d=>Math.abs(center(d.b.box)[i]-center(d.a.box)[i]);
      for(const d of longer){const base=Math.max(...ones.filter(o=>o.r.from===d.r.from).map(sep));assert.ok(sep(d)>base*1.5,'Use-case minlen '+d.r.minlen+' is not longer for '+d.r.from+' -> '+d.r.to);}
    }
    for(const note of c.usecaseNotes??[]){
      const t=label(note.text),frame=shapes.find(s=>s.tag==='rect'&&s.group===t.group&&contains(s.box,[t.x,t.y])),target=nodes.get(note.for);
      assert.ok(frame&&target,'Missing use-case note or target for '+note.text);texts.filter(u=>u.group===t.group).forEach(u=>accounted.add(u));
      const links=edges.filter(e=>!used.has(e)&&[[e.endpoints[0],e.endpoints.at(-1)],[e.endpoints.at(-1),e.endpoints[0]]].some(([p,q])=>boundaryDistance(p,frame.box)<1.5&&reach(q,target)));
      assert.equal(links.length,1,'Use-case note is not connected to '+note.for);used.add(links[0]);
      assert.ok(links[0].a['stroke-dasharray'],'Use-case note connector is not dashed');assert.equal(markersOf(links[0]).length,0,'Use-case note connector has a marker');
      marks.push({point:[frame.box.x,center(frame.box)[1]],kind:'use-case note'});
    }
    assert.equal(edges.filter(e=>!used.has(e)).length,0,'Unexpected use-case connector');
    for(const b of c.boundaries??[]){
      const t=texts.find(u=>u.text===b.label);assert.ok(t,'Missing use-case boundary '+b.label);accounted.add(t);
      const rects=shapes.filter(s=>s.tag==='rect'&&t.ancestors.includes(s.group)).sort((p,q)=>q.box.h-p.box.h),body=rects[0]?.box;
      assert.equal(rects.length,b.type==='package'?2:1,'Wrong use-case boundary form for '+b.label);
      if(b.type==='package'){const tab=rects[1].box;assert.ok(Math.abs(tab.y+tab.h-body.y)<1&&contains(tab,[t.x,t.y]),'Use-case package tab is detached from '+b.label);}
      else assert.ok(contains(body,[t.x,t.y]),'Use-case boundary title escaped '+b.label);
      for(const id of b.members)assert.ok(nodes.has(id),'Undeclared boundary member '+id);
      for(const n of all){
        const inside=corners(n.box).every(p=>contains(body,p));
        assert.equal(inside,b.members.includes(n.id),'Wrong use-case boundary membership for '+n.id+' in '+b.label);
        if(n.parent!==undefined)assert.equal(inside,n.parent===b.id,'Use-case parent disagrees with boundary membership for '+n.id);
      }
      marks.push({point:[body.x,center(body)[1]],kind:'use-case boundary '+b.label});
    }
    for(const table of c.jsonTables??[]){
      const t=texts.find(u=>u.text===table.id);assert.ok(t,'Missing use-case JSON table '+table.id);accounted.add(t);
      const frame=shapes.filter(s=>s.tag==='rect'&&t.ancestors.includes(s.group)).sort((p,q)=>q.box.w*q.box.h-p.box.w*p.box.h)[0]?.box;
      const rows=[...Map.groupBy(texts.filter(u=>u!==t&&u.ancestors.includes(t.group)),u=>u.group)].map(([g,ts])=>({ts,cells:shapes.filter(s=>s.tag==='rect'&&s.group===g).sort((p,q)=>p.box.x-q.box.x)})).sort((p,q)=>(p.cells[0]?.box.y??0)-(q.cells[0]?.box.y??0));
      assert.equal(rows.length,table.rows.length,'Wrong use-case JSON row count in '+table.id);
      for(const [i,row] of table.rows.entries()){
        const {ts,cells}=rows[i];assert.equal(cells.length,2,'Use-case JSON row is not a key/value pair');
        const key=ts.filter(u=>contains(cells[0].box,[u.x,u.y])),value=ts.filter(u=>contains(cells[1].box,[u.x,u.y]));
        assert.deepEqual([key.map(u=>u.text).join(' '),value.map(u=>u.text).join(' ')],[row.key,row.value],'Wrong use-case JSON row '+i+' in '+table.id);
        assert.equal(key.length+value.length,ts.length,'Use-case JSON text escaped its cell');
        assert.ok(frame&&cells.every(s=>corners(s.box).every(p=>contains(frame,p)))&&cells[0].box.y>t.y,'Use-case JSON row escaped '+table.id);
        ts.forEach(u=>accounted.add(u));marks.push({point:[cells[1].box.x,center(cells[1].box)[1]],kind:'use-case JSON row'});
      }
    }
    assert.ok(texts.every(u=>accounted.has(u)),'Unexpected use-case text');
  }
  if(c.family==='ishikawa'){
    assert.ok(c.effect&&Array.isArray(c.causes),'Ishikawa diagram has no independent cause contract');
    // Effect lines and parent/child causes come from fixture indentation; the head and bones are only measured.
    const heads=shapes.filter(s=>s.tag==='path'&&s.commands.at(-1)?.op==='Z'&&s.commands.some(k=>k.op==='Q'));
    assert.equal(heads.length,1,'Missing or duplicated Ishikawa head');
    const head=heads[0],[m,l,end]=head.endpoints,[ma,mb,mc,md,me,mf]=head.matrix,q=head.commands.find(k=>k.op==='Q').v,control=[ma*q[0]+mc*q[1]+me,mb*q[0]+md*q[1]+mf];
    const apex=[0,1].map(i=>.25*l[i]+.5*control[i]+.25*end[i]),xs=[m[0],l[0],apex[0]],ys=[m[1],l[1],apex[1]],region={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
    const effect=texts.filter(t=>t.group===head.group);
    assert.deepEqual(effect.map(t=>t.text),c.effect.lines??[c.effect.label],'Ishikawa effect text changed');
    for(const [i,t] of effect.entries())assert.ok(contains(region,[t.x,t.y])&&(!i||t.y>effect[i-1].y),'Ishikawa effect escaped its head or changed line order');
    marks.push({point:apex,kind:'ishikawa effect head'});
    const segs=shapes.filter(s=>s.tag==='line'),spines=segs.filter(s=>Math.abs(s.points[0][1]-s.points[1][1])<.5&&s.points.some(p=>segmentDistance(p,m,l)<1));
    assert.equal(spines.length,1,'Missing Ishikawa spine');const spine=spines[0];
    marks.push({point:[(spine.points[0][0]+spine.points[1][0])/2,spine.points[0][1]],kind:'ishikawa spine'});
    const parents=new Map();
    for(const k of c.causes){assert.ok(!parents.has(k.label)||parents.get(k.label)===k.parent,'Inconsistent Ishikawa parent for '+k.label);parents.set(k.label,k.parent);}
    for(const k of c.causes)for(const child of k.children){assert.ok(!parents.has(child)||parents.get(child)===k.label,'Inconsistent Ishikawa child '+child);parents.set(child,k.label);}
    for(const parent of parents.values())assert.ok(parent===null||parents.has(parent),'Unknown Ishikawa parent '+parent);
    const bones=segs.filter(s=>s!==spine),found=new Map();
    for(const name of parents.keys()){
      const own=texts.filter(u=>u.text===name);assert.equal(own.length,1,'Missing or duplicated Ishikawa cause '+name);
      const t=own[0],frame=shapes.find(s=>s.tag==='rect'&&s.group===t.group&&contains(s.box,[t.x,t.y]))?.box??t.box;
      const hits=bones.flatMap(s=>s.points.map((p,i)=>({s,far:p,near:s.points[1-i],d:distance(p,frame)}))).filter(h=>h.d<=4);
      assert.equal(hits.length,1,'Ishikawa cause '+name+' has no unique bone');found.set(name,{...hits[0],t});
    }
    for(const [name,parent] of parents){
      const bone=found.get(name),host=parent===null?spine:found.get(parent).s;
      assert.ok(segmentDistance(bone.near,...host.points)<1,'Ishikawa cause '+name+' is not attached to '+(parent??'the spine'));
      assert.ok([spine,...bones].every(o=>o===host||o===bone.s||segmentDistance(bone.near,...o.points)>1||o.points.some(p=>Math.hypot(p[0]-bone.near[0],p[1]-bone.near[1])<1&&segmentDistance(p,...host.points)<1)),'Ishikawa cause '+name+' touches another bone');
      // Opposite top and bottom causes share one spine junction; each arrowhead lies along its own bone.
      const tips=arrows.filter(a=>a!==head&&a.endpoints.some(p=>Math.hypot(p[0]-bone.near[0],p[1]-bone.near[1])<1)&&segmentDistance([0,1].map(i=>a.endpoints.reduce((s,p)=>s+p[i],0)/a.endpoints.length),bone.near,bone.far)<4);
      assert.equal(tips.length,1,'Missing Ishikawa arrowhead for '+name);
      const mid=[0,1].map(i=>tips[0].endpoints.reduce((s,p)=>s+p[i],0)/tips[0].endpoints.length);
      assert.ok((mid[0]-bone.near[0])*(bone.far[0]-bone.near[0])+(mid[1]-bone.near[1])*(bone.far[1]-bone.near[1])>0,'Ishikawa arrowhead for '+name+' points away from '+(parent??'the spine'));
      marks.push({point:[(bone.near[0]+bone.far[0])/2,(bone.near[1]+bone.far[1])/2],kind:'ishikawa cause '+name});
    }
    const drawnBones=new Set([...found.values()].map(b=>b.s));
    assert.equal(bones.filter(s=>!drawnBones.has(s)).length,0,'Unexpected Ishikawa bone');
    assert.equal(arrows.filter(a=>a!==head).length,parents.size,'Unexpected Ishikawa arrowhead');
    assert.ok(texts.every(t=>effect.includes(t)||[...found.values()].some(b=>b.t===t)),'Unexpected Ishikawa text');
  }
  if(c.wardleyNodes){
    const axis=shapes.filter(g=>g.tag==='line'),horizontal=axis.find(g=>g.points[0][1]===g.points[1][1]),vertical=axis.find(g=>g.group===horizontal?.group&&g.points[0][0]===g.points[1][0]);assert.ok(horizontal&&vertical,'Missing map axes');
    const xs=horizontal.points.map(p=>p[0]).sort((a,b)=>a-b),ys=vertical.points.map(p=>p[1]).sort((a,b)=>a-b),project=(v,e)=>[xs[0]+e*(xs[1]-xs[0]),ys[1]-v*(ys[1]-ys[0])];
    const declarations=c.wardleyNodes.map(n=>Array.isArray(n)?{name:n[0],visibility:n[1],evolution:n[2]}:n),nodes=new Map(),pipelineParents=new Set((c.pipelines??[]).map(p=>p.parent));
    for(const p of c.pipelines??[])for(const child of p.components)declarations.push({...child,visibility:declarations.find(n=>n.name===p.parent).visibility});
    for(const n of declarations){
      const t=label(n.name),own=shapes.filter(s=>s.group===t.group),core=pipelineParents.has(n.name)?own.find(s=>s.tag==='rect'):own.find(s=>s.tag==='circle'&&Number(s.a.r)===(n.strategy==='market'?12:6));assert.ok(core,'Missing Wardley component '+n.name);
      const point=center(core.box),expected=project(n.visibility,n.evolution);if(!pipelineParents.has(n.name))assert.ok(Math.hypot(point[0]-expected[0],point[1]-expected[1])<.03,'Wrong Wardley coordinates');
      nodes.set(n.name,{point,radius:core.tag==='rect'?core.box.w/Math.SQRT2:6,core});
      if(n.labelOffset)assert.ok(Math.abs(t.x-point[0]-n.labelOffset[0])<.03&&Math.abs(t.y-point[1]-n.labelOffset[1])<.03,'Wrong Wardley label offset');
      if(n.strategy){const overlay=own.find(s=>s.tag==='circle'&&Number(s.a.r)===12);assert.ok(overlay,'Missing strategy overlay');assert.equal(overlay.fill,{build:'#eee',buy:'#ccc',outsource:'#666',market:'white'}[n.strategy],'Wrong strategy');marks.push({point:[overlay.box.x,point[1]],kind:'Wardley strategy'});
        if(n.strategy==='market'){const dots=own.filter(s=>s.tag==='circle'&&Number(s.a.r)===4.2),lines=own.filter(s=>s.tag==='line');assert.equal(dots.length,3,'Missing market dots');assert.equal(lines.length,3,'Missing market triangle');for(const line of lines)for(const p of line.points)assert.ok(dots.some(s=>Math.hypot(p[0]-center(s.box)[0],p[1]-center(s.box)[1])<.03),'Detached market triangle');}
      }
      const inertia=own.filter(s=>s.tag==='line'&&s.strokeWidth===6);assert.equal(inertia.length,n.inertia?1:0,'Wrong inertia glyph');if(n.inertia){assert.ok(inertia[0].points[0][0]>point[0]&&inertia[0].points[0][0]===inertia[0].points[1][0],'Wrong inertia placement');marks.push({point:inertia[0].points[0].map((v,i)=>(v+inertia[0].points[1][i])/2),kind:'Wardley inertia'});}
      marks.push({point:[core.box.x,point[1]],kind:'Wardley component'});
    }
    for(const n of c.anchors??[]){const point=project(n.visibility,n.evolution),t=label(n.name);assert.ok(Math.abs(t.x-point[0])<.03&&Math.abs(t.y-point[1])<6,'Wrong Wardley anchor');nodes.set(n.name,{point,radius:6});}
    for(const p of c.pipelines??[]){
      const children=p.components.map(n=>nodes.get(n.name).point),parent=nodes.get(p.parent).point,boxes=shapes.filter(s=>s.tag==='rect'&&s.fill==='none'&&children.every(p=>contains(s.box,p)));assert.equal(boxes.length,1,'Missing pipeline frame');const box=boxes[0].box;
      assert.ok(Math.abs(parent[0]-box.x-box.w/2)<.03&&parent[1]<box.y&&box.y-parent[1]<6,'Pipeline parent is not above its children');
      const sorted=[...children].sort((a,b)=>a[0]-b[0]);for(let i=1;i<sorted.length;i++){const line=axis.find(s=>s.a?.['stroke-dasharray']==='4 4'&&Math.hypot(s.points[0][0]-sorted[i-1][0],s.points[0][1]-sorted[i-1][1])<.03&&Math.hypot(s.points[1][0]-sorted[i][0],s.points[1][1]-sorted[i][1])<.03);assert.ok(line,'Missing pipeline join');marks.push({point:line.points[0],kind:'Wardley pipeline'});}
    }
    const used=new Set(),usedHeads=new Set();
    for(const e of c.wardleyLinks??[]){
      const a=nodes.get(e.from),b=nodes.get(e.to);assert.ok(a&&b,'Unknown Wardley endpoint');const dx=b.point[0]-a.point[0],dy=b.point[1]-a.point[1],length=Math.hypot(dx,dy),u=[dx/length,dy/length],start=a.point.map((v,i)=>v+u[i]*a.radius),end=b.point.map((v,i)=>v-u[i]*b.radius);
      const line=axis.find(s=>!used.has(s)&&Math.hypot(s.points[0][0]-start[0],s.points[0][1]-start[1])<.03&&Math.hypot(s.points[1][0]-end[0],s.points[1][1]-end[1])<.03);assert.ok(line,'Detached Wardley link');used.add(line);assert.equal(line.a?.['stroke-dasharray'],e.arrow==='-.->'?'6 6':undefined,'Wrong Wardley link pattern');
      const direction=e.flowDirection??({'+>':'forward','+<':'backward','+<>':'both'}[e.toPort??e.fromPort]);
      for(const [point,sign] of [...(direction==='backward'||direction==='both'?[[start,-1]]:[]),...(direction==='forward'||direction==='both'?[[end,1]]:[])]){
        const head=arrows.find(s=>!usedHeads.has(s)&&s.group===line.group&&s.endpoints.length===3&&Math.hypot(s.endpoints[1][0]-point[0]-.5*sign*u[0],s.endpoints[1][1]-point[1]-.5*sign*u[1])<.03);assert.ok(head,'Missing or reversed Wardley flow head');const base=head.endpoints[0].map((v,i)=>(v+head.endpoints[2][i])/2);assert.ok((head.endpoints[1][0]-base[0])*sign*u[0]+(head.endpoints[1][1]-base[1])*sign*u[1]>4,'Reversed Wardley flow head');usedHeads.add(head);marks.push({point:head.endpoints.reduce((p,q)=>p.map((v,i)=>v+q[i]/3),[0,0]),kind:'Wardley flow head'});
      }
      if(e.label||e.flowLabel){const t=label(e.label??e.flowLabel);assert.equal(t.group,line.group);assert.ok(segmentDistance([t.x,t.y],...line.points)<=48.1,'Wardley label detached from link');}
      marks.push({point:start.map((v,i)=>(v+end[i])/2),kind:'Wardley link'});
    }
    if(used.size){const group=[...used][0].group;assert.equal(axis.filter(s=>s.group===group).length,used.size,'Extra Wardley link');assert.equal(arrows.filter(s=>s.group===group).length,usedHeads.size,'Extra Wardley flow head');}
    for(const n of declarations.filter(n=>n.evolveTo!==undefined)){
      const start=nodes.get(n.name).point,target=project(n.visibility,n.evolveTo),length=Math.hypot(target[0]-start[0],target[1]-start[1]),end=target.map((v,i)=>v-8*(v-start[i])/length),line=axis.find(s=>s.a?.['stroke-dasharray']==='4 4'&&Math.hypot(s.points[0][0]-start[0],s.points[0][1]-start[1])<.03&&Math.hypot(s.points[1][0]-end[0],s.points[1][1]-end[1])<.03);assert.ok(line,'Wrong evolution trend');assert.ok(arrows.some(s=>s.group===line.group&&segmentDistance(s.endpoints[1],start,target)<.03&&Math.hypot(s.endpoints[1][0]-end[0],s.endpoints[1][1]-end[1])<1),'Missing evolution trend head');marks.push({point:end,kind:'Wardley trend'});
    }
    for(const [items,sign] of [[c.accelerators??[],1],[c.deaccelerators??[],-1]])for(const item of items){const t=label(item.name),p=shapes.find(s=>s.tag==='path'&&s.group===t.group&&s.endpoints.length===7),at=project(item.visibility,item.evolution);assert.ok(p,'Missing evolution force');assert.ok(Math.abs(p.box.x-at[0])<.03&&Math.abs(center(p.box)[1]-at[1])<.03&&Math.abs(p.endpoints[3][1]-at[1])<.03&&(p.endpoints[3][0]-center(p.box)[0])*sign>20,'Wrong evolution force direction');marks.push({point:p.endpoints[3],kind:'Wardley force'});}
    for(const item of c.annotations?.items??[]){const t=label(String(item.number)),circle=shapes.find(s=>s.tag==='circle'&&s.group===t.group),at=project(item.visibility,item.evolution);assert.ok(circle&&Math.hypot(center(circle.box)[0]-at[0],center(circle.box)[1]-at[1])<.03,'Wrong annotation marker');const text=label(item.number+'. '+item.text),box=shapes.find(s=>s.tag==='rect'&&s.group===text.group);assert.ok(box&&contains(box.box,[text.x,text.y]),'Annotation list is missing its item');marks.push({point:[circle.box.x,at[1]],kind:'Wardley annotation'});}
    if(c.annotations?.position){const text=label(c.annotations.items[0].number+'. '+c.annotations.items[0].text),box=shapes.find(s=>s.tag==='rect'&&s.group===text.group).box,at=project(...c.annotations.position);assert.ok(Math.abs(box.x-Math.max(xs[0],Math.min(at[0],xs[1]-box.w)))<.03&&Math.abs(box.y-Math.max(ys[0],Math.min(at[1],ys[1]-box.h)))<.03,'Wrong annotation list position');}
    for(const note of c.mapNotes??[]){const t=label(note.text),at=project(note.visibility,note.evolution);assert.ok(Math.hypot(t.x-at[0],t.y-at[1])<.03,'Wrong map note position');}
    if(c.evolutionStages){const dividers=axis.filter(s=>s.a?.['stroke-dasharray']==='5 5'),stages=c.evolutionStages;assert.equal(dividers.length,stages.length-1,'Wrong evolution stage count');for(const [i,stage] of stages.entries()){const t=label(stage.name+(stage.alias?' / '+stage.alias:'')),left=i?dividers[i-1].points[0][0]:xs[0],right=i<stages.length-1?dividers[i].points[0][0]:xs[1];assert.ok(t.x>left&&t.x<right&&t.y>ys[1],'Stage label in wrong span');if(stage.boundary!==undefined)assert.ok(Math.abs(right-project(0,stage.boundary)[0])<.03,'Wrong evolution stage boundary');}}
    if(c.mapSize){const paper=shapes.find(s=>s.tag==='rect'&&s.box.x===0&&s.box.y===0);assert.deepEqual([paper?.box.w,paper?.box.h],c.mapSize,'Wrong authored map size');}
  }
  if(c.family==='cynefin'){
    const regions=new Map(),titles=new Map(),gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const descriptions={complex:['Probe → Sense → Respond','Emergent Practices'],complicated:['Sense → Analyse → Respond','Good Practices'],chaotic:['Act → Sense → Respond','Novel Practices'],clear:['Sense → Categorise → Respond','Best Practices'],confusion:['Disorder']};
    for(const domain of ['complex','complicated','chaotic','clear']){
      const t=logicalLabel(domain[0].toUpperCase()+domain.slice(1)),matches=shapes.filter(s=>s.tag==='rect'&&encloses(s.box,t.box));
      assert.equal(matches.length,1,'Missing Cynefin quadrant '+domain);regions.set(domain,matches[0]);titles.set(domain,t);
    }
    const q=regions.get('complex').box;
    for(const [domain,x,y] of [['complex',q.x,q.y],['complicated',q.x+q.w,q.y],['chaotic',q.x,q.y+q.h],['clear',q.x+q.w,q.y+q.h]]){
      const r=regions.get(domain).box;assert.ok(Math.abs(r.x-x)<.03&&Math.abs(r.y-y)<.03&&Math.abs(r.w-q.w)<.03&&Math.abs(r.h-q.h)<.03,'Wrong Cynefin quadrant position '+domain);
    }
    const ellipses=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MAAZ');
    assert.equal(ellipses.length,1,'Missing Cynefin confusion ellipse');
    const ellipse=ellipses[0],mid=[q.x+q.w,q.y+q.h],arcs=ellipse.commands.filter(k=>k.op==='A');
    assert.ok(ellipse.box.w>0&&ellipse.box.h>0&&gap(center(ellipse.box),mid)<.03&&arcs.every(k=>k.v[0]===arcs[0].v[0]&&k.v[1]===arcs[0].v[1])&&ellipse.a['stroke-dasharray'],'Malformed Cynefin confusion region');
    regions.set('confusion',ellipse);titles.set('confusion',logicalLabel('Confusion'));
    const inRegion=(name,b)=>{
      const r=regions.get(name)?.box;if(!r||!encloses(r,b))return false;
      return name!=='confusion'||[[b.x,b.y],[b.x+b.w,b.y],[b.x,b.y+b.h],[b.x+b.w,b.y+b.h]].every(p=>((p[0]-mid[0])/(r.w/2))**2+((p[1]-mid[1])/(r.h/2))**2<=1.01);
    };
    const lastText=new Map();
    for(const [name,title] of titles){
      assert.ok(inRegion(name,title.box),'Cynefin title is outside its domain');let bottom=title.box.y+title.box.h;
      for(const description of descriptions[name]){const t=logicalLabel(description);assert.ok(inRegion(name,t.box)&&t.box.y>bottom,'Cynefin description is misplaced');bottom=t.box.y+t.box.h;}
      lastText.set(name,bottom);
    }
    const usedBadges=new Set();
    for(const {domain,items} of c.domains){
      assert.ok(regions.has(domain),'Unknown Cynefin domain');let bottom=lastText.get(domain);
      for(const item of items){
        const t=logicalLabel(item,t=>inRegion(domain,t.box)),matches=shapes.filter(s=>s.tag==='rect'&&s.group===t.group&&s.index<t.index&&encloses(s.box,t.box));
        assert.equal(matches.length,1,'Missing Cynefin item badge '+item);const s=matches[0];
        assert.ok(!usedBadges.has(s)&&inRegion(domain,s.box)&&s.box.y>bottom,'Cynefin item order or ownership lost');bottom=s.box.y+s.box.h;usedBadges.add(s);
        assert.equal(s.fill,regions.get(domain).fill,'Cynefin badge has wrong domain colour');assert.ok(Number(s.a.rx)>0,'Cynefin item badge is not rounded');
        marks.push({point:[s.box.x,s.box.y+s.box.h/2],kind:'cynefin item '+item,color:s.stroke});
      }
    }
    assert.equal(shapes.filter(s=>s.tag==='rect').length,regions.size-1+usedBadges.size,'Extra Cynefin badge');
    const boundaries=shapes.filter(s=>s.tag==='path'&&s.commands.some(k=>k.op==='C')&&!s.box);
    assert.equal(boundaries.length,3,'Missing Cynefin domain boundaries');
    assert.equal(boundaries.filter(s=>s.a['stroke-dasharray']).length,2,'Wrong Cynefin boundary pattern');
    const roles=new Set();
    for(const boundary of boundaries){
      const a=boundary.endpoints[0],b=boundary.endpoints.at(-1);
      const fold=Math.abs(a[1]-q.y)<.03&&Math.abs(b[1]-q.y-2*q.h)<.03&&[a,b].every(p=>Math.abs(p[0]-mid[0])<q.w*.05);
      const horizon=Math.abs(a[0]-q.x)<.03&&Math.abs(b[0]-q.x-2*q.w)<.03&&[a,b].every(p=>Math.abs(p[1]-mid[1])<q.h*.05);
      const cliff=gap(a,mid)<.03&&gap(b,[mid[0],q.y+2*q.h])<.03;
      const role=fold?'fold':horizon?'horizon':cliff?'cliff':null;
      assert.ok(role&&!roles.has(role),'Detached or duplicate Cynefin boundary');roles.add(role);
      assert.equal(!!boundary.a['stroke-dasharray'],role!=='cliff','Wrong Cynefin boundary pattern');
      const visible=boundary.strokeSamples.filter(p=>distance(p,ellipse.box)>5);
      assert.ok(visible.length,'Cynefin boundary has no visible stroke sample');
      for(const point of visible)marks.push({point,kind:'cynefin '+role+' boundary',color:boundary.stroke});
    }
    marks.push({point:[ellipse.box.x,mid[1]],kind:'cynefin confusion outline',color:ellipse.stroke});
    const curves=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MQ'),heads=shapes.filter(s=>s.tag==='path'&&s.commands.map(k=>k.op).join('')==='MLLZ'),used=new Set(),usedHeads=new Set();
    for(const transition of c.transitions??[]){
      const a=center(regions.get(transition.from).box),b=center(regions.get(transition.to).box),matches=curves.filter(s=>!used.has(s)&&gap(s.endpoints[0],a)<.03&&gap(s.endpoints[1],b)<.03);
      assert.equal(matches.length,1,'Missing, reversed or ambiguous Cynefin transition');const line=matches[0];used.add(line);
      const control=world(line,line.commands[1].v.slice(0,2)),delta=b.map((v,i)=>v-control[i]),length=Math.hypot(...delta),u=delta.map(v=>v/length);
      const along=p=>(p[0]-b[0])*u[0]+(p[1]-b[1])*u[1],across=p=>(p[0]-b[0])*u[1]-(p[1]-b[1])*u[0];
      const arrows=heads.filter(s=>!usedHeads.has(s)&&s.group===line.group&&s.endpoints.some(p=>gap(p,b)<=line.strokeWidth));
      assert.equal(arrows.length,1,'Missing Cynefin transition arrow');const head=arrows[0],points=[...head.endpoints].sort((a,b)=>along(b)-along(a));usedHeads.add(head);
      assert.ok(gap(points[0],b)<=line.strokeWidth&&along(points[1])<0&&along(points[2])<0&&across(points[1])*across(points[2])<0,'Reversed Cynefin transition arrow');
      assert.equal(head.fill,line.stroke,'Wrong Cynefin arrow colour');
      if(transition.label){const t=logicalLabel(transition.label,t=>t.group===line.group);assert.ok(Math.abs(center(t.box)[0]-control[0])<.03&&t.y<control[1]&&control[1]-t.y<t.size,'Detached or misowned Cynefin transition label');}
      for(const t of [.25,.75])marks.push({point:a.map((v,i)=>(1-t)**2*v+2*t*(1-t)*control[i]+t*t*b[i]),kind:'cynefin transition',color:line.stroke});
      marks.push({point:head.endpoints.reduce((p,q)=>p.map((v,i)=>v+q[i]/3),[0,0]),kind:'cynefin transition arrow',color:head.fill});
    }
    assert.equal(used.size,curves.length,'Extra Cynefin transition');assert.equal(usedHeads.size,heads.length,'Extra Cynefin arrow');
  }
  if(c.scores){
    const faces=c.scores.map(([task,score])=>{const t=label(task),face=shapes.find(g=>g.tag==='circle'&&g.group===t.group&&Number(g.a.r)===15);assert.ok(face,'Journey score missing');marks.push({point:[face.box.x,center(face.box)[1]],kind:'journey score'});return {score,y:center(face.box)[1]};});
    for(const a of faces)for(const b of faces)assert.equal(Math.sign(a.y-b.y),Math.sign(b.score-a.score),'Journey scores have wrong order');
  }
  if(c.family==='requirement'){
    const title=s=>s[0].toUpperCase()+s.slice(1),gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const captions=new Set((c.requirementRelations??[]).map(e=>'<<'+e.kind+'>>'));
    const boxes=new Map(),dividers=new Set(),rects=shapes.filter(s=>s.tag==='rect'&&s.stroke!=='none'&&!texts.some(t=>t.group===s.group&&captions.has(t.text)&&encloses(s.box,t.box)));
    assert.equal(shapes.filter(s=>s.tag==='rect').length,rects.length+(c.requirementRelations??[]).length,'Wrong number of requirement backings');
    const declarations=[...(c.requirements??[]),...(c.requirementElements??[]).map(n=>({...n,kind:'element'}))];
    assert.ok(declarations.length,'Missing requirement node contract');
    assert.equal(rects.length,declarations.length,'Wrong requirement node count');
    for(const n of declarations){
      const name=logicalLabel(n.name),own=rects.filter(s=>s.group===name.group);
      assert.equal(own.length,1,'Missing requirement outline '+n.name);const s=own[0],b=s.box;
      const kind=title(n.kind.replace(/([a-z])([A-Z])/g,'$1 $2'));
      const fields=(n.kind==='element'?[['Type',n.type],['Doc Ref',n.docRef]]:[['ID',n.id],['Text',n.text],['Risk',n.risk&&title(n.risk)],['Verification',n.verifyMethod&&title(n.verifyMethod)]]).filter(([,v])=>v!==undefined&&v!=='');
      const expected=['<<'+kind+'>>',n.name,...fields.map(([k,v])=>k+': '+v)],content=expected.map(value=>logicalLabel(value,t=>t.group===s.group));
      assert.equal(new Set(texts.filter(t=>t.group===s.group).map(t=>t.index)).size,expected.length,'Unexpected requirement field '+n.name);
      assert.ok(name.weight==='bold'||Number(name.weight)>=600,'Requirement name is not distinguished');
      let bottom=b.y;
      for(const t of content){assert.ok(encloses(b,t.box)&&t.box.y>=bottom,'Requirement fields escape or change order '+n.name);bottom=t.box.y+t.box.h;}
      const rules=shapes.filter(g=>g.tag==='path'&&g.parent===s.group&&g.commands.map(k=>k.op).join('')==='ML');
      assert.equal(rules.length,fields.length?1:0,'Missing or extra requirement divider '+n.name);
      if(rules.length){
        const line=rules[0],[a,z]=line.endpoints;
        assert.ok(Math.abs(a[0]-b.x)<.03&&Math.abs(z[0]-b.x-b.w)<.03&&Math.abs(a[1]-z[1])<.03&&a[1]>content[1].box.y+content[1].box.h&&a[1]<content[2].box.y,'Detached requirement divider '+n.name);
        dividers.add(line);marks.push({point:a.map((v,i)=>(v+z[i])/2),kind:'requirement divider '+n.name,color:line.stroke});
      }
      assert.ok(!boxes.has(n.name),'Duplicate requirement name');boxes.set(n.name,s);
      marks.push({point:[b.x,b.y+b.h/2],kind:'requirement node '+n.name,color:s.stroke});
    }
    const paths=shapes.filter(s=>s.tag==='path'&&!dividers.has(s)),stems=paths.filter(s=>s.commands.filter(k=>k.op==='M').length===1),markers=paths.filter(s=>s.commands.filter(k=>k.op==='M').length===2),circles=shapes.filter(s=>s.tag==='circle');
    const used=new Set(),usedMarks=new Set(),usedCircles=new Set(),usedLabels=new Set();
    for(const relation of c.requirementRelations??[]){
      const a=boxes.get(relation.from),b=boxes.get(relation.to);assert.ok(a&&b,'Unknown requirement relation endpoint');
      const matches=stems.filter(s=>!used.has(s)&&s.endpoints.length>=2&&boundaryDistance(s.endpoints[0],a.box)<.03&&boundaryDistance(s.endpoints.at(-1),b.box)<.03);
      assert.equal(matches.length,1,'Missing, reversed or ambiguous requirement relation '+relation.from+' -> '+relation.to);
      const line=matches[0],start=line.endpoints[0],end=line.endpoints.at(-1);used.add(line);
      assert.equal(line.a['stroke-dasharray'],relation.kind==='contains'?undefined:'10,7','Wrong requirement line pattern');
      if(c.direction){const axis=['LR','RL'].includes(c.direction)?0:1,sign=['RL','BT'].includes(c.direction)?-1:1;assert.ok((center(b.box)[axis]-center(a.box)[axis])*sign>0,'Wrong requirement direction');}
      const distanceToLine=t=>Math.min(...line.endpoints.slice(1).map((p,i)=>segmentDistance(center(t.box),line.endpoints[i],p)));
      const labelText=logicalLabel('<<'+relation.kind+'>>',t=>!usedLabels.has(t.index)&&distanceToLine(t)<=t.size/2);
      const backings=shapes.filter(s=>s.tag==='rect'&&s.group===labelText.group&&s.index<labelText.index&&encloses(s.box,labelText.box));
      assert.equal(backings.length,1,'Misowned requirement relationship label');usedLabels.add(labelText.index);
      if(relation.kind==='contains'){
        const next=line.endpoints[1],length=gap(start,next),u=next.map((v,i)=>(v-start[i])/length);
        const rings=circles.filter(s=>!usedCircles.has(s)&&s.parent===line.group&&segmentDistance(center(s.box),start,next)<.03&&Math.abs(gap(center(s.box),start)-s.box.w/2-1)<.03);
        assert.equal(rings.length,1,'Missing or detached requirement contains circle');const ring=rings[0];usedCircles.add(ring);
        const cross=markers.filter(s=>!usedMarks.has(s)&&s.group===ring.group&&s.commands.map(k=>k.op).join('')==='MLML');
        assert.equal(cross.length,1,'Missing requirement contains cross');const marker=cross[0];usedMarks.add(marker);
        const [p,q,r,s]=marker.endpoints,mid=(a,b)=>a.map((v,i)=>(v+b[i])/2),o=center(ring.box);
        assert.ok(gap(mid(p,q),o)<.03&&gap(mid(r,s),o)<.03&&Math.abs(gap(p,q)-ring.box.w)<.03&&Math.abs(gap(r,s)-ring.box.h)<.03&&Math.abs((q[0]-p[0])*(s[0]-r[0])+(q[1]-p[1])*(s[1]-r[1]))<.03,'Malformed requirement contains cross');
        assert.ok((o[0]-start[0])*u[0]+(o[1]-start[1])*u[1]>0,'Reversed requirement contains marker');
        marks.push({point:p.map((v,i)=>(v+o[i])/2),kind:'requirement contains marker',color:ring.stroke});
      }else{
        const heads=markers.filter(s=>!usedMarks.has(s)&&s.group===line.group&&s.commands.map(k=>k.op).join('')==='MLML'&&gap(s.endpoints[1],end)<.03&&gap(s.endpoints[2],end)<.03);
        assert.equal(heads.length,1,'Missing or detached requirement open chevron');const head=heads[0];usedMarks.add(head);
        const p=head.endpoints[0],q=head.endpoints[3],last=line.endpoints.at(-2),v=end.map((x,i)=>x-last[i]),cross=p=>(p[0]-end[0])*v[1]-(p[1]-end[1])*v[0];
        assert.ok((end[0]-p[0])*v[0]+(end[1]-p[1])*v[1]>0&&(end[0]-q[0])*v[0]+(end[1]-q[1])*v[1]>0&&cross(p)*cross(q)<0,'Reversed or malformed requirement chevron');
        assert.equal(head.fill,'none','Requirement chevron must be open');
        for(const side of [p,q])marks.push({point:side.map((v,i)=>(v+end[i])/2),kind:'requirement open chevron',strokeLine:[side,end],color:head.stroke});
      }
      // Sample the first painted dash, not an arbitrary fraction that may land in a gap.
      const p=line.endpoints[1],length=gap(start,p),step=Math.min(5,length/2);
      marks.push({point:start.map((v,i)=>v+(p[i]-v)*step/length),kind:'requirement relation '+relation.kind,color:line.stroke});
    }
    assert.equal(used.size,stems.length,'Extra requirement connector');
    assert.equal(usedMarks.size,markers.length,'Extra requirement marker');
    assert.equal(usedCircles.size,circles.length,'Extra requirement contains circle');
  }
  if(c.family==='mindmap'){
    assert.ok(c.mindmapNodes?.length,'Missing mindmap node contract');
    const nodes=new Map(),outlines=shapes.filter(s=>s.box&&s.fill!=='none'),used=new Set();
    assert.equal(outlines.length,c.mindmapNodes.length,'Wrong mindmap node count');
    for(const item of c.mindmapNodes){
      const t=logicalLabel(item.label),own=outlines.filter(s=>s.group===t.group);
      assert.equal(own.length,1,'Missing or misowned mindmap outline '+item.label);
      const s=own[0],ops=s.commands.map(k=>k.op).join('');
      assert.ok(encloses(s.box,t.box),'Mindmap label escapes '+item.label);
      if(item.shape==='circle')assert.equal(s.tag,'circle','Wrong mindmap circle');
      else if(item.shape==='rect'||item.shape==='rounded'){
        assert.equal(s.tag,'rect','Wrong mindmap rectangle');
        assert.equal(Number(s.a.rx??0)>0,item.shape==='rounded','Wrong mindmap corner shape');
      }else if(item.shape==='hexagon')assert.ok(s.tag==='polygon'&&s.points.length===6,'Wrong mindmap hexagon');
      else if(item.shape==='cloud'||item.shape==='bang'){
        const arcs=s.commands.filter(k=>k.op==='A'),cloud=item.shape==='cloud';
        assert.equal(ops,'M'+'A'.repeat(cloud?10:14)+'Z','Wrong mindmap '+item.shape+' outline');
        assert.ok(arcs.every(k=>k.v[0]>0&&k.v[1]>0&&k.v[4]===(cloud?1:0)),'Wrong mindmap '+item.shape+' arc direction');
      }else{
        assert.equal(item.shape,'default','Unknown mindmap shape');
        assert.equal(ops,'MLQLQLQLQZ','Wrong mindmap default outline');
      }
      const underlines=shapes.filter(g=>g.tag==='line'&&g.group===s.group);
      assert.equal(underlines.length,item.shape==='default'?1:0,'Wrong mindmap underline count');
      if(underlines.length){
        const line=underlines[0],[a,b]=line.points;
        assert.ok(Math.abs(a[0]-s.box.x)<.03&&Math.abs(b[0]-s.box.x-s.box.w)<.03&&Math.abs(a[1]-s.box.y-s.box.h)<.03&&Math.abs(b[1]-a[1])<.03,'Detached mindmap underline');
        marks.push({point:a.map((v,i)=>(v+b[i])/2),kind:'mindmap default underline',color:line.stroke});
      }
      const id=item.id??item.label;assert.ok(!nodes.has(id),'Duplicate mindmap node');nodes.set(id,s);
      marks.push({point:[t.box.x-3,t.box.y+t.box.h/2],kind:'mindmap '+item.shape+' '+item.label,color:s.fill});
    }
    const branches=shapes.filter(s=>s.tag==='path'&&s.commands.at(-1)?.op!=='Z');
    assert.equal(c.mindmapNodes.filter(n=>n.parent===null).length,1,'Mindmap needs one root');
    for(const item of c.mindmapNodes.filter(n=>n.parent!==null)){
      const parent=nodes.get(item.parent),child=nodes.get(item.id??item.label);assert.ok(parent,'Unknown mindmap parent');
      // The pinned tree engine attaches to the layout box, not the painted cloud's indentations.
      const matches=branches.filter(s=>!used.has(s)&&boundaryDistance(s.endpoints[0],parent.box)<.03&&boundaryDistance(s.endpoints.at(-1),child.box)<.03);
      assert.equal(matches.length,1,'Missing, detached or ambiguous mindmap branch '+item.label);
      const edge=matches[0];used.add(edge);
      assert.equal(edge.commands.map(k=>k.op).join(''),'MC','Wrong mindmap branch curve');
      assert.equal(edge.stroke,child.fill,'Mindmap branch has wrong owner colour');
      assert.ok(edge.strokeWidth>0,'Invisible mindmap branch');
      const [a,b]=edge.endpoints,q=edge.commands[1].v,u=world(edge,q.slice(0,2)),v=world(edge,q.slice(2,4));
      marks.push({point:a.map((x,i)=>(x+3*u[i]+3*v[i]+b[i])/8),kind:'mindmap branch '+item.label,color:edge.stroke});
    }
    assert.equal(used.size,branches.length,'Extra mindmap branch');
  }
  if(c.family==='timeline'){
    const td=c.direction==='TD',periods=c.periods??[{label:'2024',events:['Start']},{label:'2025',events:['Finish']}],sections=[...new Set(periods.map(p=>p.section).filter(Boolean))].map(s=>[s,node(s)]);
    for(let i=1;i<sections.length;i++)assert.ok(td?sections[i-1][1].y<sections[i][1].y:sections[i-1][1].x<sections[i][1].x,'Timeline sections reversed');
    for(const [i,p] of periods.entries()){const pt=label(p.label),box=node(p.label);if(i){const previous=label(periods[i-1].label);assert.ok(td?previous.y<pt.y&&Math.abs(previous.x-pt.x)<10:previous.x<pt.x,'Timeline periods reversed');}
      if(p.section)for(const [name,b] of sections)assert.equal(pt.x>=b.x&&pt.x<=b.x+b.w&&pt.y>b.y+b.h,name===p.section,'Period assigned to wrong timeline section '+p.label);
      let last=td?pt.x:pt.y;for(const ev of p.events){const t=label(ev);assert.ok(td?t.x>last&&Math.abs(t.y-pt.y)<10:Math.abs(t.x-pt.x)<10&&t.y>last,'Event attached to wrong period '+ev);last=td?t.x:t.y;}
      const baselines=shapes.filter(s=>s.tag==='line'&&s.group===pt.group&&s.stroke!=='none'&&s.strokeWidth>0);
      assert.equal(baselines.length,1,'Missing or extra timeline period baseline');
      assert.ok(baselines[0].points.length===2&&baselines[0].points.every((p,i)=>Math.hypot(p[0]-box.x-i*box.w,p[1]-box.y-box.h)<.03),'Detached timeline period baseline');
      marks.push({point:[box.x+box.w/4,box.y+box.h],kind:'timeline period'});
    }
  }
  if(c.family==='gitGraph'){
    const expected=c.commits??(c.commitOrder??['first','next']).map((id,i,a)=>({id,branch:'main',type:'NORMAL',parents:i?[a[i-1]]:[],tags:[]}));
    const history=expected.map(e=>({...e}));let head=history.at(-1).id;
    for(const [i,pick] of (c.cherryPicks??[]).entries()){const id='cherry-pick:'+i;history.push({id,branch:pick.branch,type:'CHERRY_PICK',parents:[head,pick.source],tags:pick.tags});head=id;}
    const axis=c.direction==='TB'||c.direction==='BT'?1:0,cross=1-axis,sign=c.direction==='BT'?-1:1;
    const commits=shapes.filter(g=>['circle','rect'].includes(g.tag)&&Math.abs(g.box.w-20)<.01&&Math.abs(g.box.h-20)<.01&&g.a?.opacity===undefined).sort((a,b)=>sign*(center(a.box)[axis]-center(b.box)[axis]));
    assert.equal(commits.length,history.length,'Wrong commit count');
    const nodes=new Map(history.map((e,i)=>[e.id,commits[i]])),branches=c.branches??[{name:'main',order:0}];
    const lanes=new Map();
    for(const branch of branches){const t=label(branch.name),lines=shapes.filter(s=>s.tag==='line'&&s.a?.['stroke-dasharray']==='2'&&t.ancestors?.includes(s.group));assert.equal(lines.length,1,'Missing branch lane '+branch.name);lanes.set(branch.name,lines[0].points[0][cross]);}
    const ordered=[...branches].sort((a,b)=>a.order-b.order);for(let i=1;i<ordered.length;i++)assert.ok(lanes.get(ordered[i].name)>lanes.get(ordered[i-1].name),'Wrong branch order');
    for(const e of history){
      const s=nodes.get(e.id),p=center(s.box),own=shapes.filter(g=>g.group===s.group),kind=e.customType??e.type;
      assert.ok(Math.abs(p[cross]-lanes.get(e.branch))<.1,'Commit assigned to wrong branch');
      if(e.type!=='CHERRY_PICK')assert.ok(distance(p,label(e.id).box)<30,'Commit id detached or reordered');
      if(kind==='HIGHLIGHT'){assert.equal(s.tag,'rect');assert.equal(own.filter(g=>g.tag==='rect'&&g.box.w===12&&g.box.h===12).length,1,'Missing highlight inset');}
      else {assert.equal(s.tag,'circle');if(kind==='REVERSE')assert.equal(own.filter(g=>g.tag==='path'&&g.commands.map(c=>c.op).join('')==='MLML'&&g.strokeWidth===3).length,1,'Missing reverse cross');}
      if(kind==='CHERRY_PICK'){assert.equal(own.filter(g=>g.tag==='circle'&&Math.abs(g.box.w-5.5)<.01).length,2,'Missing cherry-pick glyph');assert.equal(own.filter(g=>g.tag==='line').length,2,'Missing cherry stems');}
      for(const tag of e.tags??[])assert.ok(Math.abs(center(label(tag).box)[axis]-p[axis])<8,'Tag belongs to wrong commit');
      marks.push({point:[p[0],p[1]-9],kind:'commit',color:s.fill});
    }
    const edges=shapes.filter(g=>g.tag==='path'&&g.strokeWidth===8&&g.fill==='none'),relations=history.flatMap(e=>(e.parents??[]).map(parent=>[parent,e.id]));
    assert.equal(edges.length,relations.length,'Wrong ancestry edge count');const used=new Set();
    for(const [a,b] of relations){const start=center(nodes.get(a).box),end=center(nodes.get(b).box),edge=edges.filter(g=>Math.hypot(...g.endpoints[0].map((v,i)=>v-start[i]))<.1&&Math.hypot(...g.endpoints.at(-1).map((v,i)=>v-end[i]))<.1);assert.equal(edge.length,1,'Missing parent/copy-source connection '+a+' -> '+b);used.add(edge[0]);}
    assert.equal(used.size,edges.length,'Unexpected ancestry edge');
  }
  if(c.family==='kanban'&&c.columns){
    let right=-Infinity;
    for(const column of c.columns){
      assert.ok(texts.some(t=>t.text===column.label),'Wrong column label');
      const region=node(column.label);assert.ok(region.x>=right,'Kanban column order lost');right=region.x+region.w;
      let bottom=label(column.label).y,shape;
      for(const name of column.cards){
        assert.ok(texts.some(t=>t.text===name),'Wrong card label '+name);
        const card=node(name),s=shapes.find(g=>g.box===card);
        assert.ok(card!==region&&contains(region,[card.x,card.y])&&contains(region,[card.x+card.w,card.y+card.h])&&card.y>bottom,'Card is in wrong column or order '+name);
        assert.equal(s.tag,'rect','Kanban delimiter must still draw a card');
        if(c.uniformCardShape&&shape)assert.deepEqual([card.w,Math.round(card.h*100),s.a?.rx,s.a?.ry],[shape.box.w,Math.round(shape.box.h*100),shape.a?.rx,shape.a?.ry],'Kanban delimiters changed the card shape');
        shape=s;bottom=card.y+card.h;
        const metadata=c.cardData?.find(d=>d.label===name);
        for(const text of [metadata?.ticket,metadata?.assigned].filter(Boolean))assert.ok(contains(card,[label(text).x,label(text).y]),'Card metadata has wrong owner');
        if(metadata){
          const bars=shapes.filter(g=>g.tag==='line'&&g.group===s.group&&g.points.every(p=>contains(card,p)));
          assert.equal(bars.length,metadata.bar?1:0,'Wrong card priority bar');
          if(metadata.bar){
            const bar=bars[0],color={'Very High':'red',High:'orange',Low:'blue','Very Low':'lightblue'}[metadata.priority];
            assert.equal(bar.stroke,color,'Wrong priority color');assert.equal(bar.strokeWidth,4,'Wrong priority width');
            assert.ok(Math.abs(bar.points[0][0]-bar.points[1][0])<.1&&Math.abs(bar.points[0][0]-card.x-2)<.1,'Wrong priority position');
            marks.push({point:bar.points[0].map((v,i)=>(v+bar.points[1][i])/2),kind:'kanban priority',color});
          }
        }
        marks.push({point:[card.x,card.y+card.h/2],kind:'kanban card '+name});
      }
    }
  }else if(c.family==='kanban'){
    const card=node('Card');assert.ok(label('Todo').x<label('Done').x&&card.y>label('Todo').y&&Math.abs(center(card)[0]-label('Todo').x)<Math.abs(center(card)[0]-label('Done').x),'Card is in wrong column');
    marks.push({point:[card.x,card.y+card.h/2],kind:'kanban card'});
  }
  if(c.family==='treeView'&&c.treeNodes){
    const rows=new Map();let y=-Infinity;
    for(const item of c.treeNodes){
      const text=label(item.name);assert.equal(text.text,item.name,'Wrong tree label');assert.ok(text.y>y,'Tree row order lost');y=text.y;
      const icons=shapes.filter(g=>g.tag==='path'&&g.parent===text.group&&g.fill!=='none');
      assert.equal(icons.length,item.icon&&item.icon!=='none'?1:0,'Missing or unexpected tree icon '+item.name);
      const origin=text.x-(icons.length?18:0);rows.set(item.name,{text,origin});
      if(item.parent){
        const parent=rows.get(item.parent);assert.ok(parent&&origin>parent.origin,'Tree hierarchy lost');
        const line=shapes.find(g=>g.tag==='line'&&Math.abs(g.points[0][0]-parent.origin)<1&&Math.abs(g.points[0][1]-text.y)<1&&Math.abs(g.points[1][0]-(origin-5))<1&&Math.abs(g.points[1][1]-text.y)<1);
        assert.ok(line,'Tree child connector missing or wrongly owned');
        const trunk=shapes.find(g=>g.tag==='line'&&Math.abs(g.points[0][0]-parent.origin)<1&&Math.abs(g.points[1][0]-parent.origin)<1&&g.points[0][1]>parent.text.y&&g.points[0][1]<text.y&&g.points[1][1]>=text.y);
        assert.ok(trunk,'Tree parent trunk missing');marks.push({point:[(line.points[0][0]+line.points[1][0])/2,text.y],kind:'tree connector'});
      }
      if(item.description){const description=label(item.description);assert.equal(description.group,text.group,'Tree description has wrong owner');assert.ok(description.x>text.x&&Math.abs(description.y-text.y)<1);}
      const highlight=shapes.filter(g=>g.tag==='rect'&&g.group===text.group&&contains(g.box,[text.x,text.y]));assert.equal(highlight.length,item.highlight?1:0,'Wrong tree highlight');
      for(const icon of icons){assert.equal(icon.commands.filter(c=>c.op==='M').length,item.icon==='folder'?1:2,'Wrong tree icon kind');marks.push({point:center(icon.box),kind:'tree icon',color:icon.fill});}
    }
  }else if(c.family==='treeView'){
    const parent=label('root'),child=label('file.txt');assert.ok(child.x>parent.x&&child.y>parent.y,'Tree hierarchy lost');
    const line=shapes.find(g=>g.tag==='line'&&Math.abs(g.points[0][0]-parent.x)<1&&Math.abs(g.points[1][1]-child.y)<1);assert.ok(line,'Tree child connector missing');marks.push({point:line.points[0],kind:'tree connector'});
  }
  if(c.family==='quadrantChart'&&c.points){
    const quadrants=shapes.filter(g=>g.tag==='rect');assert.equal(quadrants.length,4);
    const x=Math.min(...quadrants.map(g=>g.box.x)),y=Math.min(...quadrants.map(g=>g.box.y));
    const w=Math.max(...quadrants.map(g=>g.box.x+g.box.w))-x,h=Math.max(...quadrants.map(g=>g.box.y+g.box.h))-y;
    for(const [name,px,py] of c.points){const t=label(name),dot=shapes.find(g=>g.tag==='circle'&&g.group===t.group);assert.ok(dot,'Missing quadrant point');
      assert.ok(Math.abs(+dot.a.cx-(x+px*w))<1&&Math.abs(+dot.a.cy-(y+(1-py)*h))<1,'Wrong quadrant coordinates');
      const style=c.pointStyles?.[name];
      if(style){assert.equal(+dot.a.r,style.radius,'Wrong quadrant radius');assert.equal(dot.fill,style.color,'Wrong quadrant fill');assert.equal(dot.stroke,style['stroke-color'],'Wrong quadrant stroke');assert.equal(dot.strokeWidth,parseFloat(style['stroke-width']),'Wrong quadrant stroke width');}
      marks.push({point:[+dot.a.cx,+dot.a.cy],kind:'quadrant point',exactColor:dot.fill,region:{x:+dot.a.cx-1,y:+dot.a.cy-1,w:2,h:2}});
      if(style){
        const backdrop=quadrants.find(q=>contains(q.box,[+dot.a.cx,+dot.a.cy]));assert.ok(backdrop,'Missing quadrant backing');
        marks.push({point:[+dot.a.cx+Number(dot.a.r),+dot.a.cy],kind:'quadrant point outline',color:dot.stroke,background:dot.fill,outerBackground:backdrop.fill,strokePoints:[-.35,0,.35].map(a=>[+dot.a.cx+Number(dot.a.r)*Math.cos(a),+dot.a.cy+Number(dot.a.r)*Math.sin(a)])});
      }
    }
  }
  if(c.family==='radar')marks.push(...radarVerdict(c,data));
  if(c.family==='sankey'&&c.flows){
    const norm=s=>(s??'').replace(/\s+/g,' ').trim(),names=[...new Set(c.flows.flatMap(([a,b])=>[a,b]))];
    const totals=new Map(names.map(name=>{const total=Math.max(c.flows.filter(([,to])=>to===name).reduce((n,[,,v])=>n+v,0),c.flows.filter(([from])=>from===name).reduce((n,[,,v])=>n+v,0));if(c.nodeTotals?.[name]!==undefined)assert.equal(total,c.nodeTotals[name],'Wrong Sankey node total');return [name,total];}));
    const nodes=shapes.filter(s=>s.tag==='rect'),links=shapes.filter(s=>s.tag==='path'),boxes=new Map();assert.equal(nodes.length,names.length,'Wrong Sankey node count');assert.equal(links.length,c.flows.length,'Wrong Sankey link count');
    for(const name of names){
      const expected=norm(name)+' '+totals.get(name),parts=texts.filter(t=>norm(t.labelText??t.text)===expected);
      assert.equal(new Set(parts.map(t=>t.index)).size,1,'Missing or ambiguous Sankey node label '+expected);
      const left=Math.min(...parts.map(t=>t.box.x)),right=Math.max(...parts.map(t=>t.box.x+t.box.w));
      const adjacent=nodes.filter(({box:b})=>Math.min(Math.abs(left-b.x-b.w),Math.abs(right-b.x))<12&&parts.every(t=>t.y>=b.y-1&&t.y<=b.y+b.h+1));
      assert.equal(adjacent.length,1,'Missing or ambiguous Sankey bar '+name);boxes.set(name,adjacent[0].box);
    }
    assert.equal(new Set(boxes.values()).size,names.length,'Sankey nodes share a bar');const unit=boxes.get(names[0]).h/totals.get(names[0]),used=new Set();assert.ok(Number.isFinite(unit)&&unit>0,'Invalid Sankey scale');
    for(const name of names)assert.ok(Math.abs(boxes.get(name).h-totals.get(name)*unit)<1,'Wrong Sankey node height');
    for(const [from,to,value] of c.flows){const a=boxes.get(from),b=boxes.get(to);assert.ok(a.x+a.w<=b.x,'Sankey columns reversed');const link=links.find(s=>!used.has(s)&&Math.abs(s.endpoints[0][0]-a.x-a.w)<1&&s.endpoints[0][1]>=a.y-1&&s.endpoints[0][1]<=a.y+a.h+1&&Math.abs(s.endpoints.at(-1)[0]-b.x)<1&&s.endpoints.at(-1)[1]>=b.y-1&&s.endpoints.at(-1)[1]<=b.y+b.h+1);assert.ok(link,'Sankey endpoints disconnected');used.add(link);assert.ok(Math.abs(link.strokeWidth-value*unit)<1,'Sankey flow width loses data');marks.push({point:[(a.x+a.w+b.x)/2,(link.endpoints[0][1]+link.endpoints.at(-1)[1])/2],kind:'Sankey flow',color:link.stroke});}
  }
  if(c.family==='treemap'&&c.keyRows){
    treemapKeyVerdict(c,data.key);
    const tiles=shapes.filter(s=>s.tag==='rect'&&s.fill!=='none'&&s.stroke!=='none'&&s.box.w>0&&s.box.h>0);
    assert.equal(tiles.length,c.keyRows.length,'Missing or extra treemap tile');
    const parents=new Map(tiles.map(s=>[s,tiles.filter(p=>p!==s&&p.box.w*p.box.h>s.box.w*s.box.h&&contains(p.box,[s.box.x,s.box.y])&&contains(p.box,[s.box.x+s.box.w,s.box.y+s.box.h])).sort((a,b)=>a.box.w*a.box.h-b.box.w*b.box.h)[0]]));
    const expected=c.keyRows.map(r=>({...r,children:[]})),roots=[],stack=[];
    for(const row of expected){stack.length=row.depth;if(row.depth)stack.at(-1).children.push(row);else roots.push(row);stack.push(row);}
    const match=(siblings,actual)=>{
      assert.equal(actual.length,siblings.length,'Wrong treemap hierarchy');
      const rows=[...siblings].sort((a,b)=>b.value-a.value),boxes=[...actual].sort((a,b)=>b.box.w*b.box.h-a.box.w*a.box.h);
      const total=rows.reduce((n,r)=>n+r.value,0),area=boxes.reduce((n,s)=>n+(s.box.w+10)*(s.box.h+10),0),rounding=boxes.reduce((n,s)=>n+s.box.w+s.box.h+21,0);
      for(const [i,row] of rows.entries()){
        const s=boxes[i],b=s.box,content=texts.filter(t=>t.group===s.group),share=row.value/total;
        // Default d3 gutters are 10; each rounded tile edge contributes at most
        // one unit of width/height error. Compare within siblings, not the root.
        if(rows.length>1)assert.ok(Math.abs((b.w+10)*(b.h+10)-share*area)<=b.w+b.h+21+share*rounding,'Wrong treemap allocation '+row.label);
        if(content.length){const name=content[0].labelText??content[0].text;assert.ok(name===row.label||(name.endsWith('...')&&row.label.startsWith(name.slice(0,-3))),'Tile label assigned to wrong value');}
        const displayedValue=content.find(t=>t!==content[0]&&Number.isFinite(Number(t.text.replaceAll(',',''))));
        if(displayedValue)assert.equal(Number(displayedValue.text.replaceAll(',','')),row.value,'Wrong formatted tile value');
        match(row.children,tiles.filter(t=>parents.get(t)===s));
        marks.push({point:[b.x+Math.min(2,b.w/2),b.y+Math.min(2,b.h/2)],color:s.fill,kind:'treemap tile'});
      }
    };
    match(roots,tiles.filter(t=>!parents.get(t)));
  }else if(c.family==='treemap'&&c.leaves){
    const areas=c.leaves.map(([name,value])=>{const t=label(name),r=shapes.find(g=>g.tag==='rect'&&g.group===t.group);assert.ok(r,'Missing treemap leaf');assert.ok(texts.some(s=>s.group===t.group&&s.text===String(value)),'Wrong treemap value');marks.push({point:[r.box.x+5,r.box.y+5],kind:'treemap leaf',color:r.fill});return r.box.w*r.box.h;});
    const sum=areas.reduce((a,b)=>a+b),total=c.leaves.reduce((a,b)=>a+b[1],0);
    for(const [i,area] of areas.entries())assert.ok(Math.abs(area/sum-c.leaves[i][1]/total)<.02,'Wrong treemap area');
  }
  if(c.family==='venn'&&c.sets){
    const sets=c.sets.map(s=>Array.isArray(s)?s:[s,s]),circles=new Map(),areas=new Map(),paint=(id,shape,text)=>{
      const style=c.styles?.[id];if(!style)return;
      if(shape)for(const [key,value] of Object.entries(style)){
        if(key==='color')continue;
        const actual=key==='stroke-width'?shape.strokeWidth:key==='fill-opacity'?Number(shape.a?.[key]):shape[key];assert.equal(actual,value,'Wrong Venn style '+id+' '+key);
      }
      if(text&&style.color)assert.equal(text.color,style.color,'Wrong Venn text color');
    };
    for(const [id,name,value] of sets){
      const t=label(name),p=shapes.find(g=>g.tag==='path'&&g.group===t.group),arcs=p?.commands.filter(c=>c.op==='A');assert.ok(p&&arcs.length===2&&Math.abs(arcs[0].v[0]-arcs[1].v[0])<.01,'Missing Venn set');
      const a={x:(p.endpoints[0][0]+p.endpoints[1][0])/2,y:p.endpoints[0][1],r:arcs[0].v[0],value};assert.ok(Math.abs(p.endpoints[1][0]-p.endpoints[0][0]-2*a.r)<.03&&Math.hypot(p.endpoints[2][0]-p.endpoints[0][0],p.endpoints[2][1]-p.endpoints[0][1])<.03,'Malformed Venn circle');circles.set(id,a);areas.set(id,p);paint(id,p,t);marks.push({point:[a.x,a.y-a.r],kind:'Venn outline',color:p.stroke});
    }
    const valued=[...circles.values()].filter(c=>c.value!==undefined);for(const a of valued)assert.ok(Math.abs(a.r*a.r/valued[0].r**2-a.value/valued[0].value)<.002,'Wrong Venn set area ratio');
    const centreOf=s=>{const t=label(s),parts=texts.filter(p=>p.labelText===s||p===t),x=Math.min(...parts.map(t=>t.box.x)),y=Math.min(...parts.map(t=>t.box.y)),right=Math.max(...parts.map(t=>t.box.x+t.box.w)),bottom=Math.max(...parts.map(t=>t.box.y+t.box.h));return [x+(right-x)/2,y+(bottom-y)/2];};
    const member=(point,ids)=>ids.every(id=>{const c=circles.get(id);assert.ok(c,'Unknown Venn member '+id);return Math.hypot(point[0]-c.x,point[1]-c.y)<c.r;});
    for(const [id,ids,name] of c.unions??[]){
      const members=ids.map(id=>circles.get(id));assert.ok(members.every(Boolean),'Unknown union member');
      const p=name?shapes.find(s=>s.tag==='path'&&s.group===label(name).group):shapes.find(s=>s.tag==='path'&&s.commands.filter(c=>c.op==='A').length===ids.length&&s.commands.filter(c=>c.op==='A').every(a=>members.some(c=>Math.abs(c.r-a.v[0])<.02))&&s.endpoints.every(p=>members.every(c=>Math.hypot(p[0]-c.x,p[1]-c.y)<=c.r+.03)));
      assert.ok(p,'Missing Venn intersection '+id);areas.set(id,p);
      if(name)assert.ok(member(centreOf(name),ids),'Venn union label outside member set');paint(id,p,name?label(name):undefined);
      if(p.fill!=='none'&&p.fill!=='transparent'&&Number(p.a?.['fill-opacity']??1)>0){const ps=p.endpoints.slice(0,-1);marks.push({point:[ps.reduce((n,p)=>n+p[0],0)/ps.length,ps.reduce((n,p)=>n+p[1],0)/ps.length],kind:'Venn filled intersection',color:p.fill});}
    }
    for(const [id,ids,name] of c.textNodes??[]){assert.ok(member(centreOf(name),ids),'Venn text outside member set');paint(id,undefined,label(name));}
    if(!c.unions){const [a,b]=circles.values();assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r,'Venn sets do not intersect');}
  }
  if(c.family==='xychart'&&c.bars) {
    const horizontal=c.horizontal===true;
    const axisGroup=(keys,vary,fixed)=>{const groups=[...Map.groupBy(texts,t=>t.group).values()].filter(ts=>keys.every(k=>ts.some(t=>t.text===String(k)))&&(keys.length===1||Math.max(...ts.map(t=>t[vary]))-Math.min(...ts.map(t=>t[vary]))>1)&&Math.max(...ts.map(t=>t[fixed]))-Math.min(...ts.map(t=>t[fixed]))<1);assert.equal(groups.length,1,'Missing or ambiguous XY axis '+keys.join(','));return key=>groups[0].find(t=>t.text===String(key));};
    const catTick=axisGroup(c.categories,horizontal?'y':'x',horizontal?'x':'y'),valTick=axisGroup(c.range,horizontal?'x':'y',horizontal?'y':'x'),low=valTick(c.range[0]),high=valTick(c.range[1]);
    const value=v=>horizontal?low.x+(high.x-low.x)*(v-c.range[0])/(c.range[1]-c.range[0]):low.y+(high.y-low.y)*(v-c.range[0])/(c.range[1]-c.range[0]);
    const catSpan=(horizontal?catTick(c.categories.at(-1)).y-catTick(c.categories[0]).y:catTick(c.categories.at(-1)).x-catTick(c.categories[0]).x)||1;
    const bars=shapes.filter(g=>g.tag==='rect'&&(horizontal?g.box.h>15:g.box.w>15)&&g.a['stroke-width']==='0').sort((a,b)=>Math.sign(catSpan)*(horizontal?a.box.y-b.box.y:a.box.x-b.box.x));
    assert.equal(bars.length,c.bars.length,'Wrong number of XY bars');
    for(const [i,g] of bars.entries()){
      const category=catTick(c.categories[i]),mid=center(g.box);
      assert.ok(Math.abs((horizontal?mid[1]-category.y:mid[0]-category.x))<1,'Bar attached to wrong category');
      const start=horizontal?g.box.x:g.box.y,end=horizontal?g.box.x+g.box.w:g.box.y+g.box.h;
      const zero=value(Math.min(c.range[1],Math.max(c.range[0],0))),expected=[zero,value(c.bars[i])].sort((a,b)=>a-b);
      assert.ok(Math.abs(start-expected[0])<1&&Math.abs(end-expected[1])<1,`Wrong XY bar value ${i}: endpoints ${start},${end}, expected ${expected}`);
      if(Math.abs(end-start)>1)marks.push({point:mid,kind:'XY bar',color:g.fill});
    }
    if(c.line){
      const line=shapes.find(g=>g.tag==='path'&&g.endpoints.length===c.line.length&&g.commands.every(p=>p.op==='M'||p.op==='L'));
      assert.ok(line,'Missing XY line');
      for(const [i,p] of line.endpoints.entries()){
        const t=catTick(c.categories[i]);
        assert.ok(Math.abs(p[horizontal?1:0]-(horizontal?t.y:t.x))<1&&Math.abs(p[horizontal?0:1]-value(c.line[i]))<1,'Wrong XY line value '+i);
        if(i){const prev=line.endpoints[i-1];marks.push({point:[(p[0]+prev[0])/2,(p[1]+prev[1])/2],kind:'XY line'});}
      }
    }
  }
  marks.push(...graphVerdict(c,data));
  marks.push(...chartLabelVerdict(c,data));
  return marks;
}
export function isColorBlend(pixel,foreground,background) {
  const delta=foreground.map((v,i)=>v-background[i]),length=delta.reduce((sum,v)=>sum+v*v,0);
  if(!length)return false;
  // Quantized pixels can be one channel step beyond opaque ink. Clamp the
  // projection, then keep the same per-channel residual and minimum coverage.
  const alpha=Math.min(1,delta.reduce((sum,v,i)=>sum+v*(pixel[i]-background[i]),0)/length);
  return alpha>=.25&&pixel.every((v,i)=>Math.abs(v-(background[i]+alpha*delta[i]))<=3);
}
export function isBorderBlend(pixel,foreground,inner,outer,opacity=1){
  if(!Number.isFinite(opacity)||opacity<=0||opacity>1)return false;
  if(opacity<1){
    // Fill/paper antialiasing alone must not impersonate a translucent outline.
    const delta=inner.map((v,i)=>v-outer[i]),length=delta.reduce((n,v)=>n+v*v,0);
    const t=length?Math.max(0,Math.min(1,delta.reduce((n,v,i)=>n+v*(pixel[i]-outer[i]),0)/length)):0;
    if(pixel.every((v,i)=>Math.abs(v-(outer[i]+t*delta[i]))<=3))return false;
  }
  const over=background=>foreground.map((v,i)=>background[i]+opacity*(v-background[i]));
  if(isColorBlend(pixel,over(inner),inner)||isColorBlend(pixel,over(outer),outer))return true;
  // A thin boundary covers the stroke, the shape fill and the outside paper in
  // one pixel. Solve their mixture, still requiring at least 25% authored ink.
  const a=foreground.map((v,i)=>v-outer[i]),b=inner.map((v,i)=>v-outer[i]),p=pixel.map((v,i)=>v-outer[i]);
  const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0),aa=dot(a,a),bb=dot(b,b),ab=dot(a,b),det=aa*bb-ab*ab;
  if(det<=0)return false;
  const alpha=Math.min(opacity,(dot(a,p)*bb-dot(b,p)*ab)/det),beta=Math.max(0,Math.min(1-alpha,(dot(b,p)*aa-dot(a,p)*ab)/det));
  return alpha>=.25*opacity&&pixel.every((v,i)=>Math.abs(v-(outer[i]+alpha*a[i]+beta*b[i]))<=3);
}
export function isReadableLabelInk(pixel,foreground,background){
  if(!isColorBlend(pixel,foreground,background))return false;
  const luminance=rgb=>rgb.reduce((sum,v,i)=>{
    const s=v/255;return sum+(s<=.04045?s/12.92:((s+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];
  },0);
  const a=luminance(pixel),b=luminance(background);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5;
}
export function iconPixelVerdict(expected,actual,width,height,textIcon=false){
  assert.equal(actual.length,width*height*3);assert.equal(expected.length,width*height*4);
  // Group icons are subpixel strokes: use white coverage over the fixed blue,
  // not a solid-white threshold that would turn real artwork into a blank mask.
  const white=(a,i,n)=>isColorBlend([a[i*n],a[i*n+1],a[i*n+2]],[255,255,255],[8,126,191]);
  const near=(a,x,y,n)=>[-1,0,1].some(dy=>[-1,0,1].some(dx=>white(a,(y+dy)*width+x+dx,n)));
  let wanted=0,found=0,drawn=0,matched=0,blue=0,blueMatch=0;
  for(let y=3;y<height-3;y++)for(let x=3;x<width-3;x++){
    const i=y*width+x;
    if(white(expected,i,4)){wanted++;if(near(actual,x,y,3))found++;}
    if(white(actual,i,3)){drawn++;if(near(expected,x,y,4))matched++;}
    // The artwork matcher admits one compositor pixel of edge displacement.
    // Test solid blue outside that same edge band, not antialiased white ink.
    if(expected[i*4]===8&&expected[i*4+1]===126&&expected[i*4+2]===191&&!near(expected,x,y,4)){blue++;if([8,126,191].every((v,j)=>Math.abs(actual[i*3+j]-v)<10))blueMatch++;}
  }
  assert.ok(blue>20&&blueMatch/blue>.85,'Icon background is not painted');
  if(!textIcon){
    if(!wanted)assert.equal(drawn,0,'Blank icon contains artwork');
    else assert.ok(wanted>2&&drawn>2&&found/wanted>.85&&matched/drawn>.85,'Pinned icon artwork is missing, shifted or substituted');
  }
  return {wanted,drawn,matched,blueMatch};
}
// Pixels must actually be painted at semantic marks and label interiors. The parsed SVG only locates them.
export function paintedVerdict(c,data,shot,box,viewport) {
  const [vx,vy,vw,vh]=data.viewBox,scale=Math.min(box.w/vw,box.h/vh);
  assert.ok(Math.abs(box.h/vh-box.w/vw)<.03,'Unexpected image scaling');
  const area=viewport??box,region={x:Math.floor(area.x),y:Math.floor(area.y),w:Math.ceil(area.x+area.w)-Math.floor(area.x),h:Math.ceil(area.y+area.h)-Math.floor(area.y)};
  const rgb=ink(shot,crop(region)),width=region.w,height=region.h,ox=box.x+(box.w-vw*scale)/2-region.x,oy=box.y+(box.h-vh*scale)/2-region.y;
  assert.equal(rgb.length,width*height*3,'Pixel crop must fit the capture; pass the visible viewport for scrolled images');
  const visible={x:area.x-region.x,y:area.y-region.y,w:area.w,h:area.h};
  const sample=(x,y)=>{const at=(Math.max(0,Math.min(height-1,Math.floor(y)))*width+Math.max(0,Math.min(width-1,Math.floor(x))))*3;return [...rgb.subarray(at,at+3)];};
  const span=(r)=>{const colors=[];for(let y=Math.max(0,Math.floor(r.y));y<Math.min(height,r.y+r.h);y++)for(let x=Math.max(0,Math.floor(r.x));x<Math.min(width,r.x+r.w);x++)colors.push(sample(x,y));return colors;};
  const varied=p=>p.length>0&&[0,1,2].some(j=>Math.max(...p.map(c=>c[j]))-Math.min(...p.map(c=>c[j]))>35);
  const labelIndexes=[],markIndexes=[];
  for(const [i,t] of data.texts.entries()){
    if(!labelsFor(c).some(w=>t.text.includes(w)||w.includes(t.text)))continue;
    assert.ok(t.glyphBox,'Missing measured glyph bounds: '+t.text);
    const glyph=t.glyphBox,r={x:(glyph.x-vx)*scale,y:(glyph.y-vy)*scale,w:glyph.w*scale,h:glyph.h*scale};
    assert.ok(r.x>=-1&&r.y>=0&&r.x+r.w<=box.w+1&&r.y+r.h<=box.h,'Clipped label '+t.text);
    r.x+=ox;r.y+=oy;
    if(viewport&&(r.x<visible.x||r.y<visible.y||r.x+r.w>visible.x+visible.w||r.y+r.h>visible.y+visible.h))continue;
    // Only the glyph box must fit. Sampling padding is clipped by span(), not hidden content.
    r.y-=1;r.h+=2;
    const backing=c.family==='sequence'?sequenceLabelBacking(data,t):undefined;
    if(backing){
      // Do not mistake an antialiased backing edge for text at fractional image positions.
      const b=backing.box,left=Math.max(r.x,Math.ceil((b.x-vx)*scale+ox+1)),top=Math.max(r.y,Math.ceil((b.y-vy)*scale+oy+1));
      const right=Math.min(r.x+r.w,Math.floor((b.x+b.w-vx)*scale+ox-1)),bottom=Math.min(r.y+r.h,Math.floor((b.y+b.h-vy)*scale+oy-1));
      const reference=data.labelBackgrounds?.find(p=>p.index===t.index&&p.bounds.x===glyph.x&&p.bounds.y===glyph.y&&Math.abs(p.fx-(box.x-Math.floor(box.x)))<.02&&Math.abs(p.fy-(box.y-Math.floor(box.y)))<.02),fg=backing.fill==='#000000'?[255,255,255]:[0,0,0];
      assert.ok(reference,'Missing Sequence local-background raster');
      let painted=false;
      for(let py=Math.ceil(top);py<bottom;py++)for(let px=Math.ceil(left);px<right;px++){
        const bx=px+region.x-Math.floor(box.x)-reference.x,by=py+region.y-Math.floor(box.y)-reference.y;
        if(bx<0||by<0||bx>=reference.w||by>=reference.h)continue;
        const at=(by*reference.w+bx)*4,bg=reference.rgba.slice(at,at+3);
        if(reference.rgba[at+3]===255&&isReadableLabelInk(sample(px,py),fg,bg))painted=true;
      }
      assert.ok(painted,'Unpainted label '+t.text);
    }else assert.ok(varied(span(r)),'Unpainted label '+t.text);
    labelIndexes.push(i);
  }
  const marks=semanticVerdict(c,data);
  for(const [i,m] of marks.entries()){const x=(m.point[0]-vx)*scale+ox,y=(m.point[1]-vy)*scale+oy;
    // Sampling padding can be clipped; the required geometry point itself must be visible.
    if(viewport&&(x<visible.x||y<visible.y||x>=visible.x+visible.w||y>=visible.y+visible.h))continue;
    if(viewport&&m.asset){
      const r=m.region,left=(r.x-vx)*scale+ox,top=(r.y-vy)*scale+oy;
      if(left<visible.x||top<visible.y||left+r.w*scale>visible.x+visible.w||top+r.h*scale>visible.y+visible.h)continue;
    }
    if(viewport&&m.segment){
      const top=(Math.min(...m.segment.map(p=>p[1]))-vy)*scale+oy,bottom=(Math.max(...m.segment.map(p=>p[1]))-vy)*scale+oy;
      const radius=Math.max(1,Math.ceil(m.strokeWidth*scale/2));
      // Keep the whole stroke required until native scrolling exposes it, not just its center.
      if(top<visible.y||bottom>visible.y+visible.h||x-radius<visible.x||x+radius>=visible.x+visible.w)continue;
    }
    markIndexes.push(i);
    if(m.asset){
      const reference=data.iconRasters?.find(r=>r.name===m.asset&&Math.abs(r.region.x-m.region.x)<.01&&Math.abs(r.region.y-m.region.y)<.01);
      assert.ok(reference,'Missing independent pinned icon raster');
      iconPixelVerdict(reference.rgba,ink(shot,crop(reference.crop)),reference.crop.w,reference.crop.h,m.textIcon);
    }else if(m.strokeLine||m.strokePoints){
      assert.match(m.color,/^#[0-9a-f]{6}$/i);
      const expected=[1,3,5].map(i=>parseInt(m.color.slice(i,i+2),16)),background=m.background?[1,3,5].map(i=>parseInt(m.background.slice(i,i+2),16)):sample(0,0);
      const outer=m.outerBackground?[1,3,5].map(i=>parseInt(m.outerBackground.slice(i,i+2),16)):undefined;
      const points=m.strokePoints??[.25,.5,.75].map(t=>m.strokeLine[0].map((v,i)=>v+(m.strokeLine[1][i]-v)*t));
      let hit=0;
      // Both chevron arms need ink along their own stroke, not a single pixel
      // that can fall outside an antialiased diagonal at fractional origins.
      for(const p of points){
        const px=(p[0]-vx)*scale+ox,py=(p[1]-vy)*scale+oy;
        if(span({x:px-1,y:py-1,w:3,h:3}).some(p=>outer?isBorderBlend(p,expected,background,outer,m.strokeOpacity):isColorBlend(p,expected,background)))hit++;
      }
      assert.ok(hit>=2,'Unpainted '+m.kind);
    }else if(m.exactColor){
      assert.match(m.exactColor,/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i);
      let expected=[1,3,5].map(i=>parseInt(m.exactColor.slice(i,i+2),16));
      const background=m.background?[1,3,5].map(i=>parseInt(m.background.slice(i,i+2),16)):null;
      if(m.exactColor.length===9){assert.ok(background,'Translucent ink needs its own backing');const alpha=parseInt(m.exactColor.slice(7),16)/255;expected=expected.map((v,i)=>v*alpha+background[i]*(1-alpha));}
      if(m.segment){
        const top=(Math.min(...m.segment.map(p=>p[1]))-vy)*scale+oy,bottom=(Math.max(...m.segment.map(p=>p[1]))-vy)*scale+oy;
        const radius=Math.max(1,Math.ceil(m.strokeWidth*scale/2));
        assert.ok(top>=0&&bottom<=height+1&&x-radius>=0&&x+radius<width,'Clipped '+m.kind);
        let hit=0,total=0;
        // A subpixel-aligned stroke may have no opaque pixel. Require its hue along the line,
        // blended with adjacent paper, rather than accepting arbitrary contrasting ink.
        for(let py=Math.ceil(top+2);py<Math.floor(bottom-2);py++){
          const backgrounds=background?[background]:[sample(x-radius-2,py),sample(x+radius+2,py)];let painted=false;
          for(let px=Math.floor(x-radius);px<=Math.ceil(x+radius);px++)if(backgrounds.some(bg=>isColorBlend(sample(px,py),expected,bg)))painted=true;
          total++;if(painted)hit++;
        }
        assert.ok(total>4&&hit/total>.6,'Authored line color is not painted: '+m.kind+' '+hit+'/'+total);
        continue;
      }
      const r=m.region;
      const pixels=span({x:(r.x-vx)*scale+ox-2,y:(r.y-vy)*scale+oy-2,w:r.w*scale+4,h:r.h*scale+4});
      assert.ok(pixels.filter(p=>p.every((v,i)=>Math.abs(v-expected[i])<12)).length>4,'Authored color is not painted: '+m.kind);
    } else if(m.bar){
      // Downscaling a two-unit outline below two display pixels blends its color.
      // Require the full expected bar edge, not one high-contrast sample or its fill.
      let hit=0,total=0;
      for(let px=(m.bar.x-vx+6)*scale+ox;px<(m.bar.x+m.bar.w-vx-6)*scale+ox;px+=3){
        const interior=sample(px,y+4);total++;
        if([-2,-1,0,1,2].some(d=>sample(px,y+d).some((v,j)=>Math.abs(v-interior[j])>10)))hit++;
      }
      assert.ok(hit/total>.8,'Unpainted bar edge '+hit+'/'+total);
    } else if(!m.color)assert.ok(varied(span({x:x-4,y:y-4,w:9,h:9})),'Unpainted '+m.kind);
    else {const p=sample(x,y);assert.ok(p.some((n,j)=>Math.abs(n-sample(0,0)[j])>8),'Blank '+m.kind);}
  }
  return {paintedLabels:labelIndexes.length,semanticMarks:markIndexes.length,labelIndexes,markIndexes,requiredLabels:data.texts.flatMap((t,i)=>labelsFor(c).some(w=>t.text.includes(w)||w.includes(t.text))?[i]:[]),requiredMarks:marks.map((m,i)=>i)};
}
