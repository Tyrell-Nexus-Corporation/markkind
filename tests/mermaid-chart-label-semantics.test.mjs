// Fresh worker output, native paint and controls with unchanged legacy numerical verdicts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chartLabelVerdict } from './mermaid-chart-label-semantics.mjs';
import { withChartRender } from './chart-render-harness.mjs';
import { contrast } from '../src/theme.ts';

const { inventory, syntax, pinned }=await import(pathToFileURL(resolve('tests/mermaid-qualification-cases.mjs')).href);
const { semanticVerdict }=await import(pathToFileURL(resolve('tests/mermaid-semantics.mjs')).href);
const families=new Set(['pie','xychart','quadrantChart','journey']);
const original=[...inventory.map(c=>({...c,id:'inventory-'+c.id})),...syntax]
  .filter(c=>families.has(c.family)&&c.expected==='rendered');
const controls=[{
  id:'chart-control-pie-legend-only-slice',family:'pie',
  source:'pie showData\ntitle Fraction example\n"Grapes": 100\n"Figs": 0.5\n"Peaches": 50',
  title:'Fraction example',showData:true,slices:[['Grapes',100],['Figs',.5],['Peaches',50]],
  labels:['Fraction example','Grapes','Figs','Peaches'],
}, {
  id:'chart-control-xy-series-ownership',family:'xychart',horizontal:true,title:'Two traces',xTitle:'Sample',yTitle:'Value',
  source:'xychart horizontal\ntitle "Two traces"\nx-axis "Sample" [A, B, C]\ny-axis "Value" 0 --> 80\nbar "Bins" [20 "Hidden annotation", 30, 25]\nline "Target" [35, 45 "First trace", 70]\nline "Trend" [40 "Second trace", 35, 25]',
  categories:['A','B','C'],range:[0,80],series:[{kind:'bar',name:'Bins'},{kind:'line',name:'Target'},{kind:'line',name:'Trend'}],
  pointLabels:[{series:'Bins',index:0,text:'Hidden annotation'},{series:'Target',index:1,text:'First trace'},{series:'Trend',index:0,text:'Second trace'}],
  labels:['Two traces','Sample','Value','Bins','Target','Trend','First trace','Second trace'],
}, {
  id:'chart-control-quadrant-without-points',family:'quadrantChart',
  source:'quadrantChart\nx-axis Downside --> Upside\ny-axis Down --> Up\nquadrant-1 Advance\nquadrant-2 Watch\nquadrant-3 Drop\nquadrant-4 Review',
  axes:{x:['Downside','Upside'],y:['Down','Up']},quadrants:{1:'Advance',2:'Watch',3:'Drop',4:'Review'},
  labels:['Downside','Upside','Down','Up','Advance','Watch','Drop','Review'],
}, {
  id:'chart-control-journey-empty-section',family:'journey',
  source:'journey\nsection Empty\nsection Active\nGo: 5\nsection Future',
  tasks:[{name:'Go',section:'Active',score:5,actors:[]}],scores:[['Go',5]],labels:['Active','Go'],
}];
const captures=new Set(['pie-showdata-quotes-decimals','xy-categories-point-labels','quadrant-full-fixed-styles','journey-sections-scores-actors']);
const witnesses={
  'pie-showdata-quotes-decimals':['Pie legend label: Pears [25.5]','Pie legend swatch: Pears','Pie named slice: Pears','Pie percentage label: 36%','Pie title label: Orchard totals'],
  'xy-categories-point-labels':['XY point label: Peak','XY bottom axis title label: Month','XY left axis title label: Crates','XY chart title label: Inventory','XY line legend stroke: Trend'],
  'quadrant-full-fixed-styles':['Quadrant region label: Do first','Quadrant region fill: Do first','Quadrant x axis start label: Low','Quadrant y axis end label: Top'],
  'quadrant-axis-open-ends-text-forms':['Quadrant y axis start label: Other start ⟶'],
  'journey-sections-scores-actors':['Journey section band: Return','Journey section label: Sail','Journey task label: Rest','Journey task tile: Rest','Journey actor legend dot: Alice','Journey actor dot: Navigate / Alice','Journey actor dot: Navigate / Bob'],
  'chart-control-pie-legend-only-slice':['Pie legend label: Figs [0.5]'],
  'chart-control-xy-series-ownership':['XY point label: First trace','XY point label: Second trace'],
  'chart-control-quadrant-without-points':['Quadrant x axis start label: Downside','Quadrant region label: Advance'],
};
const legacyFixture=c=>{
  const f={...c};
  // Disable only the supplemental entry guards. The same controls still exercise old numeric/point checks after integration.
  for(const key of ['slices','title','axes','tasks','absent'])delete f[key];
  return f;
};

// Load the sanitized SVG as an inert image. A second native raster with just one text
// owner removed proves that nearby geometry does not impersonate its colored glyphs.
async function nativePaint({svg,paper,viewBox,marks,capture}){
  const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
  const [vx,vy,vw,vh]=viewBox,w=Number(root.getAttribute('width')),h=Number(root.getAttribute('height'));
  const scale=Math.min(w/vw,h/vh),ox=(w-vw*scale)/2,oy=(h-vh*scale)/2;
  const position=([x,y])=>[ox+(x-vx)*scale,oy+(y-vy)*scale];
  const canvas=document.createElement('canvas'); canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const draw=async node=>{
    const img=new Image(); img.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(node)); await img.decode();
    ctx.fillStyle=paper; ctx.fillRect(0,0,w,h); ctx.drawImage(img,0,0,w,h);
  };
  await draw(root);
  const png=capture?canvas.toDataURL():undefined,actual=ctx.getImageData(0,0,w,h).data;
  const pixels=(source,x,y)=>[0,1,2].map(i=>source[(y*w+x)*4+i]);
  const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  const near=(a,b,limit)=>a.every((v,i)=>Math.abs(v-b[i])<=limit);
  const rect=(x,y,width,height)=>{
    const out=[];
    for(let iy=Math.max(0,Math.floor(y));iy<Math.min(h,Math.ceil(y+height));iy++){
      for(let ix=Math.max(0,Math.floor(x));ix<Math.min(w,Math.ceil(x+width));ix++)out.push([ix,iy]);
    }
    return out;
  };
  const blend=(pixel,ink,bg)=>{
    const d=ink.map((v,i)=>v-bg[i]),len=d.reduce((sum,v)=>sum+v*v,0);
    const coverage=Math.min(1,d.reduce((sum,v,i)=>sum+v*(pixel[i]-bg[i]),0)/len);
    return coverage>=.25&&near(pixel,d.map((v,i)=>bg[i]+coverage*v),3);
  };
  const errs=[];
  for(const m of marks){
    let ok=false;
    if(m.exactColor){
      const {x,y,w:rw,h:rh}=m.region,[px,py]=position([x,y]),ink=rgb(m.exactColor);
      let without;
      if(m.textIndex!==undefined){
        const copy=root.cloneNode(true),target=copy.querySelectorAll('*')[m.textIndex];
        if(target?.localName!=='text')throw Error('Missing text owner for raster control');
        target.remove(); await draw(copy); without=ctx.getImageData(0,0,w,h).data;
      }
      const count=rect(px-2,py-2,rw*scale+4,rh*scale+4).filter(([x,y])=>{
        const seen=pixels(actual,x,y);
        // Opaque fills can be close to the page paper in Dark. Match the actual RGB,
        // not a slack region whose blank paper could produce the same decision.
        return near(seen,ink,without?11:1)&&(!without||!near(seen,pixels(without,x,y),11));
      }).length;
      ok=count>4;
    }else if(m.strokePoints){
      const ink=rgb(m.color),bg=rgb(m.background);
      ok=m.strokePoints.filter(p=>{
        const [x,y]=position(p);
        return rect(x-1,y-1,3,3).some(([x,y])=>blend(pixels(actual,x,y),ink,bg));
      }).length>=2;
    }else{
      const [x,y]=position(m.point),bg=rgb(paper),fg=rgb(m.color);
      ok=m.alpha>0&&near(pixels(actual,Math.floor(x),Math.floor(y)),fg.map((v,i)=>v*m.alpha+bg[i]*(1-m.alpha)),2);
    }
    if(!ok)errs.push(m.kind);
  }
  return {errs,png};
}
const wedgeColor=c=>c.toLowerCase().replace(/^#([\da-f])([\da-f])([\da-f])$/,'#$1$1$2$2$3$3');
function rasterChecks(geometry,marks){
  return marks.map(m=>{
    assert.ok(m.point.length===2&&m.point.every(Number.isFinite)&&m.kind);
    if(m.kind.includes(' label: ')){
      const lines=geometry.texts.filter(t=>Object.keys(t.box).every(k=>t.box[k]===m.region[k]));
      assert.equal(lines.length,1,'Raster target is ambiguous '+m.kind);
      return {...m,textIndex:lines[0].index};
    }
    if(m.kind.startsWith('Pie named slice: ')){
      const candidates=geometry.shapes.filter(s=>s.tag==='path'&&s.commands.some(k=>k.op==='A')&&wedgeColor(s.fill)===m.color);
      assert.equal(candidates.length,1,'Missing palette opacity witness '+m.kind);
      return {...m,alpha:candidates[0].opacity*candidates[0].fillOpacity};
    }
    return m;
  });
}

// Mutate SVG, not diagnostic coordinates. All edits retain original text/geometry except the intended failure.
function edit({svg,operation,args}){
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=doc.documentElement;
  const one=(values,what)=>{if(values.length!==1)throw Error('Ambiguous mutation target '+what+' ('+values.length+')');return values[0];};
  const text=value=>one([...root.querySelectorAll('text')].filter(e=>e.textContent.replaceAll('\u00a0',' ').trim()===value),value);
  const piece=value=>{const t=text(value);return t.firstElementChild??t;};
  const shapes=(value,tag)=>[...text(value).parentElement.children].filter(s=>s.localName===tag);
  const swatch=value=>one(shapes(value,'rect'),value);
  const dots=value=>shapes(value,'circle').filter(s=>s.getAttribute('r')==='7');
  const move=(e,[dx,dy])=>e.setAttribute('transform',`translate(${dx} ${dy}) ${e.getAttribute('transform')??''}`.trim());
  const swapAttr=(a,b,key)=>{const av=a.getAttribute(key);a.setAttribute(key,b.getAttribute(key));b.setAttribute(key,av);};
  const overlay=([x,y,w,h],fill)=>{
    const p=doc.createElementNS('http://www.w3.org/2000/svg','polygon');
    p.setAttribute('points',`${x},${y} ${x+w},${y} ${x+w},${y+h} ${x},${y+h}`); p.setAttribute('fill',fill); root.append(p);
  };
  const [a,b,c]=args;
  switch(operation){
    case 'swapText': { const x=piece(a),y=piece(b),temp=x.textContent;x.textContent=y.textContent;y.textContent=temp;break; }
    case 'showDataSwap': piece(a).textContent='Apples [25.5]';piece(b).textContent='Pears [40]';break;
    case 'replaceText': piece(a).textContent=b;break;
    case 'moveText': move(text(a),[b,c]);break;
    case 'reverseTextRotation': {
      const e=text(a),transform=e.getAttribute('transform'),up=/rotate\(\s*(?:270|-90)(?=[ ,)])/;
      if(!up.test(transform))throw Error('Expected a rotated label');
      e.setAttribute('transform',transform.replace(up,'rotate(90'));break;
    }
    case 'reparentText': text(b).parentElement.append(text(a));break;
    case 'addText': { const n=text(a).cloneNode(true);(n.firstElementChild??n).textContent=b;move(n,c);text(a).parentElement.append(n);break; }
    case 'addBarAnnotation': {
      const bar=root.querySelectorAll('*')[c];
      if(bar?.localName!=='rect'||bar.getAttribute('stroke-width')!=='0')throw Error('Expected actual plot bar');
      const n=text(a).cloneNode(true);(n.firstElementChild??n).textContent=b;bar.parentElement.append(n);break;
    }
    case 'swapPieSwatches': for(const attr of ['fill','stroke'])swapAttr(swatch(a),swatch(b),attr);break;
    case 'dropBox': swatch(a).remove();break;
    case 'hideBox': swatch(a).setAttribute('opacity','0');break;
    case 'dropActor': one(dots(a),a).remove();break;
    case 'hideActor': one(dots(a),a).setAttribute('opacity','0');break;
    case 'removeActorPaint': one(dots(a),a).setAttribute('fill','none');break;
    case 'cloneActor': {const dot=one(dots(a),a).cloneNode(true),newBox=swatch(b),oldBox=swatch(a);move(dot,[+newBox.getAttribute('x')-+oldBox.getAttribute('x'),0]);newBox.parentElement.append(dot);break;}
    case 'swapActors': {const [x,y]=dots(a);if(!y)throw Error('Expected two actors');swapAttr(x,y,'fill');break;}
    case 'cover': overlay(a,b);break;
    default: throw Error('Unknown mutation '+operation);
  }
  return new XMLSerializer().serializeToString(root);
}
const mutants=[
  ['Pie legend names swap owners','pie','swapText',['Apples [60]','Pears [30]'],/Wrong Pie legend row/],
  ['Pie colors swap without changing angles','pie','swapPieSwatches',['Apples [60]','Pears [30]'],/Wrong Pie slice\/legend color/],
  ['Pie raw values move to the wrong rows','pie-showdata-quotes-decimals','showDataSwap',['Apples [40]','Pears [25.5]'],/Wrong Pie legend row/],
  ['Pie prints a value without showData','pie-without-showdata','replaceText',['One','One [1]'],/Wrong Pie legend row/],
  ['Pie percentages swap wedges','pie','swapText',['60%','30%'],/Wrong or detached Pie percentage/],
  ['Pie title shifts away from the pie','pie','moveText',['Orchard',120,0],/Misplaced Pie title/],
  ['XY point moves to another vertex','xy-categories-point-labels','moveText',g=>{
    const line=g.shapes.find(s=>s.endpoints.length===3),[a,b]=line.endpoints;
    return ['Peak',b[0]-a[0],b[1]-a[1]];
  },/Detached XY point label/],
  ['XY point has another named series owner','chart-control-xy-series-ownership','reparentText',['First trace','Second trace'],/Wrong XY point label count/],
  ['XY bar prints an intentionally hidden annotation','chart-control-xy-series-ownership','addBarAnnotation',g=>[
    'First trace','Hidden annotation',g.shapes.find(s=>s.tag==='rect'&&s.strokeWidth===0&&s.box.w>15&&s.box.h>15).index,
  ],/Wrong XY point label count for Bins/],
  ['XY legend names swap bar and line','xy-orchard','swapText',['Picked','Target'],/Wrong XY legend owner/],
  ['XY title shifts away from its axis','xy-categories-point-labels','moveText',['Month',35,0],/Misplaced XY bottom title/],
  ['XY left axis title reads in the wrong direction','xy-categories-point-labels','reverseTextRotation',['Crates'],/Misplaced XY left title/],
  ['XY horizontal x/y titles swap','xy-horizontal-numeric-band-decimals','swapText',['Sequence','Signed'],/Wrong XY axis title/],
  ['XY chart title shifts off its plot center','xy-orchard','moveText',['Orchard harvest',110,0],/Misplaced XY chart title/],
  ['Quadrant names swap regions','quadrant-full-fixed-styles','swapText',['Do first','Plan'],/Wrong label in Quadrant/],
  ['Quadrant name stays in its group but crosses the center divider','quadrant-full-fixed-styles','moveText',['Do first',-145,0],/Detached Quadrant region label/],
  ['Quadrant y-axis ends reverse','quadrant-full-fixed-styles','swapText',['Bottom','Top'],/Misplaced Quadrant y axis/],
  ['Quadrant y-axis end detaches across the axis','quadrant-full-fixed-styles','moveText',['Top',7,0],/Misplaced Quadrant y axis end/],
  ['Quadrant open x axis gains an end label','quadrant-axis-open-ends-text-forms','addText',['Only start','Extra end',[300,0]],/Unexpected Quadrant/],
  ['Journey sections swap bands','journey-sections-scores-actors','swapText',['Sail','Return'],/Misowned Journey section/],
  ['Journey section band disappears but its text survives','journey-sections-scores-actors','dropBox',['Sail'],/Wrong Journey painted section count/],
  ['Journey task label leaves its own tile','journey-sections-scores-actors','moveText',['Navigate',115,0],/Detached|detached Journey task box/],
  ['Journey task tile disappears but its text survives','journey-sections-scores-actors','hideBox',['Rest'],/Missing opaque fill for Journey task tile/],
  ['Journey actor circle disappears','journey-sections-scores-actors','dropActor',['Cast off'],/Wrong Journey actor circle count/],
  ['Journey actor-less task gains an actor','journey-sections-scores-actors','cloneActor',['Cast off','Rest'],/Wrong Journey actor circle count/],
  ['Journey actor colors swap their positions','journey-sections-scores-actors','swapActors',['Navigate'],/Misowned or detached Journey actor/],
  ['Journey actor survives in SVG but is not painted','journey-sections-scores-actors','hideActor',['Dock'],/Missing opaque fill for Journey actor/],
];

test('chart labels and owners in fresh sanitized Light and Dark output', {timeout:180000}, async t=>{
  const ids=new Set(original.map(c=>c.id));
  assert.equal(ids.size,original.length);
  const evidence=process.env.CHART_EVIDENCE_DIR;
  if(evidence)await mkdir(evidence,{recursive:true});
  await withChartRender(async ({renderMermaid,defaults,page,sanitize,inspect,browserVersion})=>{
    const installed=await Promise.all(['mermaid','@mermaid-js/diagram-pie','@mermaid-js/diagram-xychart','@mermaid-js/diagram-quadrant','@mermaid-js/diagram-journey'].map(async name=>{
      const {version}=JSON.parse(await readFile(join('node_modules',name,'package.json'),'utf8'));
      return `${name}@${version}`;
    }));
    assert.equal(installed[0],`mermaid@${pinned.version}`);
    t.diagnostic(`${browserVersion}; Node ${process.version}; tagged commit ${pinned.commit}; ${installed.join(', ')}`);
    const originals=new Map(),palettes=['light','dark'];
    let markCount=0;
    for(const c of [...original,...controls])await t.test('fresh '+c.id,async()=>{
      const [r]=await renderMermaid([c.source]);assert.equal(r.kind,'svg',r.message);
      for(const palette of palettes){
        const svg=await sanitize(r[palette]),geometry=await inspect(svg),paper=defaults[palette].paper;
        const old=semanticVerdict(legacyFixture(c),geometry),marks=chartLabelVerdict(c,geometry);
        assert.ok(marks.length,'No supplemental marks for '+c.id);
        for(const kind of witnesses[c.id]??[])assert.ok(marks.some(m=>m.kind===kind),'Missing display witness '+kind);
        assert.ok([...old,...marks].every(m=>m.point?.length===2&&m.point.every(Number.isFinite)));
        const queries=rasterChecks(geometry,marks),capture=!!evidence&&captures.has(c.id);
        const {errs,png}=await page.evaluate(nativePaint,{svg,paper,viewBox:geometry.viewBox,marks:queries,capture});
        assert.deepEqual(errs,[],`${c.id} ${palette} unpainted`);
        if(png)await writeFile(join(evidence,`${c.id}-${palette}.png`),Buffer.from(png.split(',')[1],'base64'));
        originals.set(`${c.id}/${palette}`,{c,svg,geometry,paper,queries}); markCount+=marks.length;
      }
    });
    for(const [name,id,operation,args,error] of mutants)await t.test('rejects '+name,async()=>{
      for(const palette of palettes){
        const o=originals.get(`${id}/${palette}`); assert.ok(o,'Missing fresh original');
        const modified=await page.evaluate(edit,{svg:o.svg,operation,args:typeof args==='function'?args(o.geometry):args});
        assert.notEqual(modified,o.svg,'Mutation did not change the image');
        const geometry=await inspect(await sanitize(modified));
        assert.doesNotThrow(()=>semanticVerdict(legacyFixture(o.c),geometry),'Mutation must exercise the added contract, not an existing gate');
        assert.throws(()=>chartLabelVerdict(o.c,geometry),error,`${name} ${palette}`);
      }
    });
    await t.test('stale marks reject hidden label ink and a missing actor fill',async()=>{
      for(const palette of palettes){
        const o=originals.get(`journey-sections-scores-actors/${palette}`);
        const title=o.queries.find(m=>m.kind==='Journey section label: Sail'),dot=o.queries.find(m=>m.kind==='Journey actor dot: Cast off / Alice');
        const {x,y,w,h}=title.region;
        // Paint a same-color block over the label; color matching alone would pass it.
        for(const [mark,operation,args] of [[title,'cover',[[x-3,y-3,w+6,h+6],title.exactColor]],[dot,'removeActorPaint',['Cast off']]]){
          const svg=await sanitize(await page.evaluate(edit,{svg:o.svg,operation,args}));
          const {errs}=await page.evaluate(nativePaint,{svg,paper:o.paper,viewBox:o.geometry.viewBox,marks:[mark]});
          assert.deepEqual(errs,[mark.kind]);
        }
      }
    });
    await t.test('every fixed XY palette slot paints a readable point label',async()=>{
      const seen=new Map(palettes.map(p=>[p,new Set()])),ratios=[];
      for(let slot=0;slot<10;slot++){
        const source='xychart\nx-axis [First, Last]\ny-axis 0 --> 10\n'+'line [1, 1]\n'.repeat(slot)+'line "Trace" [3 "Point", 7]';
        const [r]=await renderMermaid([source]);assert.equal(r.kind,'svg',r.message);
        for(const palette of palettes){
          const svg=await sanitize(r[palette]),g=await inspect(svg),labels=g.texts.filter(t=>t.text==='Point'),backings=g.shapes.filter(s=>s.tag==='rect');
          assert.equal(labels.length,1);assert.equal(backings.length,1);const label=labels[0];
          const ratio=contrast(label.color,backings[0].fill);assert.ok(ratio>=4.5,`${palette} XY slot ${slot} contrast ${ratio}`);
          seen.get(palette).add(label.color);ratios.push(ratio);
          const b=label.box,mark={point:[b.x+b.w/2,b.y+b.h/2],kind:'XY palette point label',region:b,exactColor:label.color,textIndex:label.index};
          const {errs}=await page.evaluate(nativePaint,{svg,paper:defaults[palette].paper,viewBox:g.viewBox,marks:[mark]});assert.deepEqual(errs,[]);
        }
      }
      for(const colors of seen.values())assert.equal(colors.size,10,'XY slots remain distinct');
      t.diagnostic('Minimum computed XY point-label contrast across both palettes: '+Math.min(...ratios));
    });
    assert.equal(await page.evaluate(()=>document.querySelectorAll('svg').length),0,'Probe left SVG in the page');
    t.diagnostic(`${original.length} existing cases, ${controls.length} synthetic controls, ${palettes.length} palettes; ${markCount} native supplemental marks; ${mutants.length*palettes.length} semantic and 4 pixel mutations`);
  });
});
