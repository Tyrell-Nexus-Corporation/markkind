// Compare the other raw-parser mismatches on the installed reading surface. The
// reference consists only of text nodes and a small set of inert presentation tags.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { cm, gfm, sha } from './fixtures/spec-examples.mjs';
import { preparePermission } from './native-permissions.mjs';
import { chooseProfile, crop, ink, maxChannelDelta, screenBox } from './r5a-display.mjs';

// A deliberately small reader for the expected HTML of *these* pinned examples.
// No HTML from either corpus is mounted in a browser or passed to innerHTML.
function oracle(html) {
  const root=[], stack=[root];
  const decode=s=>s.replace(/&(amp|lt|gt|quot);/g,(_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"'})[k]);
  for(const s of html.match(/<[^>]+>|[^<]+/g)) {
    const parent=stack.at(-1);
    if(s.startsWith('</')) { assert.equal(parent[0],s.slice(2,-1)); stack.pop(); }
    else if(s.startsWith('<')) {
      const [,tag,href]=s.match(/^<(p|strong|em|a)(?: href="([^"]+)")?>$/);
      const node=tag==='a'?[tag,decode(href)]:[tag]; parent.push(node); stack.push(node);
    } else if(parent!==root || s.trim()) parent.push(decode(s));
  }
  assert.equal(stack.length,1); return root;
}
const githubLinks={
  610:[['p','<',['a','http://foo.bar/baz','http://foo.bar/baz'],' bim>']],
  616:[['p','< ',['a','http://foo.bar','http://foo.bar'],' >']],
  619:[['p',['a','http://example.com','http://example.com']]],
  620:[['p',['a',null,'foo@bar.example.com']]], // mailto stays non-actionable.
};
export async function differenceVisual({name,s,f,report},ui) {
  const {capture,check,text}=ui, page=s.page, frame=await page.renderer();
  if(name==='chrome') await page.bringToFront(); else await page.focus();
  await preparePermission(s,name);
  report.readingCases=[];
  const open=async(markdown,profile)=>{
    const previous=await page.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent).stamp.session);
    await writeFile(f.file,markdown); await page.selectFile('#file',f.file);
    await page.waitForFunction((src,session)=>document.querySelector('#raw').textContent===src && document.querySelector('#status').textContent==='Rendered' && JSON.parse(document.querySelector('#diagnostics').textContent).stamp.session!==session,{},markdown,previous);
    await chooseProfile(page,profile,ui);
  };
  async function group(profile,rows,category,expectedFor=r=>oracle(r.html)) {
    const source=rows.map(r=>r.markdown).join('\n'), expected=rows.flatMap(expectedFor);
    await open(source,profile);
    const label=profile+'-'+category, actual=await capture(label);
    const result=await frame.evaluate(expected=>{
      const surface=document.querySelector('#document');
      const tree=n=>{
        if(n.nodeType===Node.TEXT_NODE) return n.data;
        const children=[...n.childNodes].map(tree);
        if (n.localName==='a') {
          const ref=n.getAttribute('data-link');
          if(n.getAttribute('href')!==(ref===null?null:'#')) throw Error('Unexpected actionable destination inside document');
          return ['a',ref,...children];
        }
        return [n.localName,...children];
      };
      const observed=[...surface.children].map(tree);
      const root=document.createElement('main'); root.id='r5a-reference';
      const draw=node=>{
        if(typeof node==='string') return document.createTextNode(node);
        const [tag,...children]=node;
        if(!['p','em','strong','a'].includes(tag)) throw Error('Unexpected reference tag');
        const el=document.createElement(tag);
        if(tag==='a' && children.shift()!==null) el.setAttribute('href','#');
        el.append(...children.map(draw)); return el;
      };
      const size=n=>{const {x,y,width:w,height:h}=n.getBoundingClientRect();return {x,y,w,h};};
      const before=size(surface);
      root.append(...expected.map(draw)); surface.after(root); surface.hidden=true;
      return {observed,before,reference:size(root)};
    },expected);
    let reference;
    try { reference=await capture(label+'-reference'); }
    finally { await frame.evaluate(()=>{document.querySelector('#r5a-reference').remove(); document.querySelector('#document').hidden=false;}); }
    const area=await screenBox(page,'#renderer'), b=result.before, r=result.reference;
    const bottom=await page.evaluate(()=>(window.mozInnerScreenY??screenY+outerHeight-innerHeight)+innerHeight);
    const bounds={x:area.x+Math.min(b.x,r.x),y:area.y+Math.min(b.y,r.y),w:Math.max(b.w,r.w),h:Math.ceil(Math.max(b.y+b.h,r.y+r.h)-Math.min(b.y,r.y))};
    assert.ok(bounds.y>=area.y && bounds.y+bounds.h<=bottom && bounds.h>15,`${label} content clipped: ${JSON.stringify({bounds,bottom})}`);
    const region=crop(bounds), actualBytes=ink(actual,region), expectedBytes=ink(reference,region);
    assert.ok(new Set(expectedBytes).size>12,'blank reference');
    const delta=maxChannelDelta(actualBytes,expectedBytes);
    report.readingCases.push({profile,examples:rows.map(r=>r.example),category,sourceSHA256:sha(source),expected,observed:result.observed,
      capture:actual,reference,region,maxChannelDelta:delta,paintedSame:delta<=1,semanticMatch:JSON.stringify(result.observed)===JSON.stringify(expected)});
  }
  await group('commonmark',[25,28,30].map(i=>cm[i-1]),'character-text');
  await group('github',[321,324,326].map(i=>gfm[i-1]),'character-text');
  for (const ids of [[398,426,434],[435,436,473],[474,475,477]])
    await group('github',ids.map(i=>gfm[i-1]),'strong-'+ids[0]);
  await group('commonmark',[464,465,466,468].map(i=>cm[i-1]),'strong-nesting-control');
  const untagged=[610,616,619,620].map(i=>gfm[i-1]);
  assert.ok(untagged.every(r=>!r.extensions.length));
  await group('github',untagged,'autolink-profile',r=>githubLinks[r.example]);
  await group('commonmark',untagged,'autolink-off',r=>oracle(r.html));
  await group('github',[gfm[626-1]],'autolink-query');

  const reading='# Field guide\n\n3. Follow the trail\n\nRead <b>north</b> today.\n\n'+cm[573-1].markdown+'\n'+cm[574-1].markdown;
  report.readerOutput=[];
  for (const profile of ['commonmark','github']) {
    await open(reading,profile);
    const shot=await capture(profile+'-reader-output'), area=await screenBox(page,'#renderer');
    const seen=await frame.evaluate(()=>{
      const doc=document.querySelector('#document');
      const bounds=el=>{const {x,y,width:w,height:h}=el.getBoundingClientRect(); return {x,y,w,h};};
      return {inline:[...doc.querySelectorAll('p')].some(p=>p.textContent==='Read <b>north</b> today.' && p.children.length===0),
        start:doc.querySelector('ol')?.start,alt:[...doc.querySelectorAll('img')].map(i=>i.alt),
        lines:['ol','ol + p','.resource-note'].map(sel=>bounds(doc.querySelector(sel))),
        active:doc.querySelectorAll('b,img[src],a[data-link]').length};
    });
    report.readerOutput.push({profile,shot,seen});
    // A single-line crop includes the list marker, which sits outside the li box.
    if(seen.inline && seen.start===3 && seen.alt.every(t=>t==='foo bar')) {
      const [list,sentence,note]=seen.lines.map(r=>crop({...r,x:r.x+area.x,y:r.y+area.y}));
      text(shot,/3\.\s*Follow the trail/i,list,7);
      text(shot,/Read <b>north<\/b> today\./i,sentence,7);
      text(shot,/Image blocked:\s*foo bar\b/i,note,7);
    }
  }

  const raw=gfm[652-1]; assert.deepEqual(raw.extensions,['tagfilter']);
  await open('# Raw tags\n\n'+raw.markdown,'github');
  const block=await frame.evaluate(()=>{
    const root=document.querySelector('#document');
    const active=root.querySelector('strong,title,style,em,blockquote,xmp');
    const parts=[...root.children].filter(n=>n.localName!=='h1').map(n=>n.textContent);
    const last=[...root.querySelectorAll('pre')].at(-1); last.scrollIntoView({block:'center'});
    const {x,y,width:w,height:h}=last.getBoundingClientRect();
    return {active:!!active,parts,box:{x,y,w,h}};
  });
  const rawShot=await capture('github-652-literal-html');
  const area=await screenBox(page,'#renderer'), box=block.box;
  text(rawShot,/is disallowed\.\s*<XMP> is also disallowed/i,crop({...box,x:area.x+box.x,y:area.y+box.y}),6);
  const literal=block.parts.join(' ').replace(/\s+/g,' ').trim();
  check('GFM 652 keeps all authored tags as text, including the normally allowed ones',!block.active && literal===raw.markdown.replace(/\s+/g,' ').trim(),block);
  check('both profiles keep literal inline tags in the sentence, the ordered start and plain blocked image descriptions',report.readerOutput.every(({seen})=>seen.inline && seen.start===3 && seen.active===0 && JSON.stringify(seen.alt)==='["foo bar","foo bar"]'),report.readerOutput);
  check('all remaining examples match their reading and consent contracts',report.readingCases.every(row=>row.semanticMatch && row.paintedSame),report.readingCases.filter(row=>!row.semanticMatch || !row.paintedSame).map(row=>[row.profile,row.category,row.semanticMatch,row.paintedSame]));
}
