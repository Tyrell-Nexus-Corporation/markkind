// Bounded real-engine stress is separate from instrumented termination and hostile-reply probes.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { stressCases, representatives, syntax, fence } from './mermaid-qualification-cases.mjs';
import { crop, ink } from './r5a-display.mjs';
const wrap=body=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40">'+body+'</svg>';
const padded=n=>wrap('<text x="8" y="25">Bounded</text>').padEnd(n,' ');
const stops='<stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>';
const gradient=(id='safe',body=stops,attrs='')=>`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0" ${attrs}>${body}</linearGradient>`;
const paint='<path d="M5 20L95 20" stroke="url(#safe)" stroke-width="20"/>';

export async function mermaidStress(ctx) {
  const {page,frame,report,refresh,documentFor,locate,facts,press,f}=ctx;
  const {check,capture,text}=ctx.ui;
  const cases=[...stressCases(),...syntax.filter(c=>c.expected==='bounded')];
  report.qualification.stressBudget={seed:0x4d45524d,mutations:24,realEngineCases:cases.length,perDocumentDeadlineMs:3000,externalCaseLimitMs:10000};
  for(const c of cases){
    const start=Date.now();await refresh(documentFor([c]));
    const result=await frame.evaluate(()=>{const e=document.querySelector('figure');return {image:!!e?.querySelector('img'),source:e?.querySelector('code')?.textContent,caption:e?.querySelector('figcaption')?.textContent,tail:!!document.querySelector('#healthy-tail')};});
    check(c.id+' real engine settles with original source and healthy tail',result.tail&&result.source===c.source+'\n',result);
    check(c.id+' is a decoded image or visible diagnostic',result.image||/Source retained/.test(result.caption),result);
    if(result.image)await frame.waitForFunction(()=>document.querySelector('figure img').complete&&document.querySelector('figure img').naturalWidth>0);
    const controls=(await facts(page)).controls;await press(page,'#ping');check(c.id+' trusted Ping responds after actual input', (await facts(page)).controls===controls+1);
    const b=await locate(result.image?'figure figcaption':'figure','start'),shot=await capture('stress-'+c.id);
    text(shot,result.image?/Mermaid diagram/i:/Source.*retained/i,crop({...b,h:Math.min(b.h,160)}));
    report.qualification.stress.push({id:c.id,source:c.source,bound:c.bound,requested:c.requested,limit:c.limit,elapsedMs:Date.now()-start,outcome:result.image?'bounded-render':'verified-fallback',caption:result.caption,capture:shot.split('/').pop()});
  }
  // Count boundaries exercise mixed document content, not only isolated Mermaid calls.
  for(const count of [15,16,17]){
    const many=Array.from({length:count},(_,i)=>({id:'diagram-'+i,source:'flowchart LR\nA[First] --> B[Next]'}));
    await refresh(documentFor(many)+'\n$x^2$\n\n```js\nconst harbor = 3;\n```\n\nTerm\n: Definition\n');
    await frame.waitForFunction(n=>document.querySelectorAll('.mermaid-image').length===Math.min(n,16)&&[...document.querySelectorAll('.mermaid-image')].every(e=>e.complete),{},count);
    check('document count '+count+' retains every fence and other engines',await frame.evaluate(n=>document.querySelectorAll('code.language-mermaid').length===n&&!!document.querySelector('math')&&!!document.querySelector('.syntax-keyword')&&(n<=16||document.querySelector('.engine-unavailable').textContent.includes('limit exceeded')),count));
    const b=await locate(`figure:last-of-type`,'start');text(await capture('document-count-'+count),count>16?/limit exceeded.*Source retained/i:/Mermaid diagram/i,crop({...b,h:Math.min(b.h,200)}));
  }
  await refresh(documentFor([representatives[0]]));
  const substitute=async payload=>frame.evaluate(payload=>{const Native=Worker;window.Worker=class extends Native{constructor(...args){super(...args);window.Worker=Native;this.addEventListener('message',event=>{if(event.data.kind==='result')event.data.mermaid=payload;});}};},payload);
  const job=async(payload,label,expected)=>{
    await substitute(payload);const raw=documentFor(payload.map((_,i)=>({id:label+'-'+i,source:'flowchart LR\nA-->B'})));
    await writeFile(f.file,raw);await press(page,'#refresh');await page.waitForFunction(status=>document.querySelector('#status').textContent===status,{},expected);
    check(label+' raw source remains exact',await page.evaluate(()=>document.querySelector('#raw').textContent)===raw);
  };
  for(const n of [65535,65536,65537]){
    await job([{kind:'svg',light:padded(n),dark:padded(n)}],'svg-length-'+n,n<=65536?'Rendered':'Render deadline exceeded; worker terminated');
    check('SVG length '+n+' enforced at transport',await frame.evaluate(n=>document.querySelectorAll('.mermaid-image').length===(n<=65536?1:0),n));await capture('svg-length-'+n);await refresh(documentFor([representatives[0]]));
  }
  for(const n of [524287,524288,524289]){
    let remaining=n;const payload=[];
    // Five nonempty pairs, each string under its own limit, isolates the aggregate boundary.
    for(let i=0;i<5;i++){const part=i===4?remaining:100000;remaining-=part;const a=Math.floor(part/2),b=part-a;payload.push({kind:'svg',light:padded(a),dark:padded(b)});}
    await job(payload,'svg-aggregate-'+n,n<=524288?'Rendered':'Render deadline exceeded; worker terminated');
    check('SVG aggregate '+n+' enforced before retention',await frame.evaluate(n=>document.querySelectorAll('.mermaid-image').length===(n<=524288?5:0),n));await capture('svg-aggregate-'+n);await refresh(documentFor([representatives[0]]));
  }
  const notice='<img src="'+f.base+'/notice" onerror="document.body.dataset.leak=1">';
  await job([{kind:'svg',light:wrap('<rect x="2" y="2" width="20" height="20"/>'),dark:wrap('<rect x="2" y="2" width="20" height="20"/>'),notice}],'notice-is-text','Rendered');
  check('hostile Mermaid notice stays literal with no active markup',await frame.evaluate(notice=>document.querySelector('figure figcaption').textContent.endsWith(notice)&&!document.querySelector('figure figcaption img,figure figcaption [onerror]')&&!document.body.dataset.leak,notice));
  const noticeBox=await locate('figure figcaption');text(await capture('notice-is-text'),/img src/i,crop(noticeBox));
  await job([{kind:'svg',light:wrap(''),dark:wrap(''),notice:'x'.repeat(257)}],'notice-over-limit','Render deadline exceeded; worker terminated');
  check('oversized notice is rejected before retention',await frame.evaluate(()=>!document.querySelector('.mermaid-image')));
  await refresh(documentFor([representatives[0]]));
  const outputs=[
    ['numeric-nan',wrap('<rect width="NaN" height="1"/>'),false],
    ['numeric-infinity',wrap('<path d="M0 0L1e309 2"/>'),false],
    ['negative-radius',wrap('<circle r="-1"/>'),false],
    ...[16383,16384,16385].map(n=>['coordinate-'+n,wrap(`<path d="M0 0L${n} 2"/>`),n<=16384]),
    ...[2047,2048,2049].map(n=>['elements-'+n,wrap('<rect x="1" y="1" width="2" height="2"/>'.repeat(n-1)),n<=2048]),
    ...[31,32,33].map(n=>['nesting-'+n,wrap('<g>'.repeat(n-1)+'<rect x="1" y="1" width="2" height="2"/>'+'</g>'.repeat(n-1)),n<=32]),
    ...[['rounded-area-over',2047.5,2048.5,false],['rounded-area-at',2047.5,2047.5,true],['integer-area-below',2047,2049,true],['integer-area-at',2048,2048,true],['integer-area-over',2048,2049,false],['edge-at',4096,1000,true],['edge-over',4097,1000,false]].map(([id,w,h,ok])=>[id,wrap('<rect width="1" height="1"/>').replace('0 0 100 40',`0 0 ${w} ${h}`),ok]),
    ...['\u00a0','\u2028','\u2029'].map((space,i)=>['viewbox-unicode-'+i,wrap('<rect width="1" height="1"/>').replace('0 0 100 40','0 0 100'+space+'40'),false]),
    ['scalar-unicode',wrap('<rect width="1\u00a0" height="1"/>'),false],
    ['path-unicode',wrap('<path d="M0\u20280L1 1"/>'),false],
    ['points-unicode',wrap('<polyline points="0\u20290 1 1"/>'),false],
    ['transform-argument-unicode',wrap('<g transform="translate(1\u00a02)"><rect width="1" height="1"/></g>'),false],
    ['transform-list-unicode',wrap('<g transform="translate(1)\u00a0rotate(2)"><rect width="1" height="1"/></g>'),false],
    ['dash-unicode',wrap('<path d="M0 0L1 1" stroke-dasharray="1\u00a02"/>'),false],
    ['gradient-local',wrap('<defs>'+gradient()+'</defs>'+paint),true],
    ['gradient-external',wrap('<defs>'+gradient('safe',stops,`href="${f.base}/gradient"`)+'</defs>'+paint),false],
    ['gradient-inheritance',wrap('<defs>'+gradient('safe',stops,'href="#other"')+'</defs>'+paint),false],
    ['gradient-duplicate',wrap('<defs>'+gradient()+gradient()+'</defs>'+paint),false],
    ['gradient-unresolved',wrap(paint),false],
    ['gradient-placement',wrap(gradient()+paint),false],
    ['gradient-wrong-child',wrap('<defs>'+gradient('safe','<text>not a stop</text>'+stops)+'</defs>'+paint),false],
    ['gradient-offset-nan',wrap('<defs>'+gradient('safe',stops.replace('offset="0"','offset="NaN"'))+'</defs>'+paint),false],
    ['gradient-offset-over',wrap('<defs>'+gradient('safe',stops.replace('offset="1"','offset="1.01"'))+'</defs>'+paint),false],
    ['gradient-stop-resource',wrap('<defs>'+gradient('safe',stops.replace('#ff0000',`url(${f.base}/stop)`))+'</defs>'+paint),false],
    ['gradient-stop-child',wrap('<defs>'+gradient('safe',stops.replace('/>','><animate/></stop>'))+'</defs>'+paint),false],
    ...[1,2,8,9].map(n=>['gradient-stops-'+n,wrap('<defs>'+gradient('safe','<stop offset="0" stop-color="red"/>'.repeat(n))+'</defs>'+paint),n>=2&&n<=8]),
    ...[255,256,257].map(n=>['gradient-count-'+n,wrap('<defs>'+Array.from({length:n},(_,i)=>gradient('g'+i)).join('')+'</defs>'),n<=256]),
    ...[4095,4096,4097].map(n=>['gradient-stroke-'+n,wrap('<defs>'+gradient()+'</defs>'+paint.replace('stroke-width="20"',`stroke-width="${n}"`)),n<=4096]),
    ['gradient-css-injection',wrap('<defs>'+gradient()+'</defs>'+paint.replace('url(#safe)','url(#safe) url(https://example.test/leak)')),false],
    ['blend-fixed',wrap('<g style="mix-blend-mode:multiply"><rect width="20" height="20" fill="red"/></g>'),true],
    ['blend-other-css',wrap('<g style="mix-blend-mode:multiply;filter:blur(2px)"><rect width="20" height="20"/></g>'),false],
    ['filter-none',wrap('<rect width="20" height="20" filter="none"/>'),true],
    ['filter-effect',wrap('<rect width="20" height="20" filter="blur(2px)"/>'),false],
    ['rotate-local',wrap('<g transform="translate(50 20) rotate(30)"><path d="M-10 0L10 0" stroke="red"/></g>'),true],
    ['rotate-invalid-arity',wrap('<g transform="rotate(30 20)"><rect width="2" height="2"/></g>'),false],
    ['transform-count-over',wrap('<g transform="'+ 'rotate(1) '.repeat(5)+'"><rect width="2" height="2"/></g>'),false],
    ...[15,16,17].map(n=>['stroke-'+n,wrap(`<path d="M5 20L95 20" stroke="red" stroke-width="${n}"/>`),n<=16]),
    ...[15,16,17].map(n=>['stroke-px-'+n,wrap(`<path d="M5 20L95 20" stroke="red" stroke-width="${n}px"/>`),n<=16]),
    // The reviewed 128px cap includes the bundled 67.75px Architecture text icons.
    ...[['unitless',''],['px','px']].flatMap(([kind,unit])=>[0,.99,1,64,65,67.75,127,128,128.01,129].map(n=>['font-'+kind+'-'+n,wrap(`<text x="2" y="20" font-size="${n}${unit}">Text</text>`),n>=1&&n<=128])),
    ...['2em','2%','calc(2px)','2 px','2\u00a0px','2px 3px','NaNpx','1e999px'].flatMap((v,i)=>['font-size','stroke-width'].map(attribute=>['bad-presentation-length-'+attribute+'-'+i,wrap(`<text x="2" y="20" ${attribute}="${v}">Text</text>`),false])),
    ...[0,1,16,17].map(n=>['miter-'+n,wrap(`<path d="M5 20L95 20" stroke="red" stroke-miterlimit="${n}"/>`),n>=1&&n<=16])
  ];
  const failures=[];report.qualification.outputBoundaries=[];
  for(const [label,svg,accepted] of outputs){
    // Element boundary payloads exceed the independent byte bound if verbose; compact them.
    const compact=label.startsWith('elements-')?svg.replaceAll('<rect x="1" y="1" width="2" height="2"/>','<rect/>'):svg;
    await job([{kind:'svg',light:compact,dark:compact}],label,'Rendered');
    await frame.waitForFunction(()=>!document.querySelector('.mermaid-image')||document.querySelector('.mermaid-image').complete);
    const actual=await frame.evaluate(()=>{const img=document.querySelector('.mermaid-image');if(!img)return {image:false};const svg=new DOMParser().parseFromString(decodeURIComponent(img.src.split(',').slice(1).join(',')),'image/svg+xml').documentElement;return {image:true,width:+img.getAttribute('width'),height:+img.getAttribute('height'),naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,svgWidth:+svg.getAttribute('width'),svgHeight:+svg.getAttribute('height')};});
    report.qualification.outputBoundaries.push({label,expectedImage:accepted,...actual});
    try {
      check(label+' insertion boundary disposition',actual.image===accepted,actual);
      if(accepted)check(label+' uses the same checked integer dimensions throughout',Number.isInteger(actual.width)&&Number.isInteger(actual.height)&&actual.width===actual.svgWidth&&actual.height===actual.svgHeight&&actual.width*actual.height<=4194304,actual);
      if(label==='gradient-local'){
        const box=await locate('figure img'),shot=await capture(label),pixels=ink(shot,crop(box)),w=Math.round(box.w),at=(x,y)=>[...pixels.subarray((y*w+x)*3,(y*w+x)*3+3)];
        const left=at(20,20),right=at(80,20);check('local gradient paints different endpoint colors',left[0]>left[2]+80&&right[2]>right[0]+80,{left,right});
        check('gradient IDs and references are rewritten together',await frame.evaluate(()=>{const svg=decodeURIComponent(document.querySelector('.mermaid-image').src);return svg.includes('id="paint-0"')&&svg.includes('stroke="url(#paint-0)"')&&!svg.includes('id="safe"');}));
      }
      if(!accepted){const b=await locate('figure figcaption');text(await capture(label),/SVG safety checks.*Source retained/i,crop(b));}
    } catch(error){failures.push(label+': '+String(error));await capture(label+'-unexpected');}
  }
  await refresh(documentFor([representatives[0]]));check('fresh real diagram recovers after all stress/output boundaries',await frame.evaluate(()=>document.querySelector('.mermaid-image')?.complete));
  if(failures.length)throw Error(failures.join('\n'));
}
