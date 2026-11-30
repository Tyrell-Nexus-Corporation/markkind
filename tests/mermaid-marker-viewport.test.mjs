// A scroll viewport can clip a live-clock marker; it must remain required until fully reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paintedVerdict } from './mermaid-semantics.mjs';

test('today-marker pixel coverage defers partial strokes, then rejects missing or wrong ink',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'markkind-marker-viewport-'));
  const c={family:'gantt',labels:[],markerStyle:{stroke:'#2155aa',strokeWidth:3}};
  const data={viewBox:[0,0,120,100],texts:[{text:'Task',x:55,y:55,group:1}],shapes:[
    {tag:'rect',group:1,box:{x:10,y:40,w:100,h:20}},
    {tag:'line',points:[[99,25],[99,85]],stroke:'#2155aa',strokeWidth:3},
  ]};
  const box={x:0,y:0,w:120,h:100};
  try{
    const shots={};
    for(const [label,color] of [['correct','#2155aa'],['wrong','#aa5521'],['missing','none']]){
      const file=join(dir,label+'.png');
      execFileSync('magick',['-size','120x100','xc:white','-stroke',color,'-strokewidth','3','-draw','line 99,25 99,85','png:'+file]);shots[label]=file;
    }
    for(const viewport of [{x:0,y:0,w:100,h:100},{x:98,y:0,w:22,h:100},{x:0,y:0,w:120,h:84},{x:.25,y:.25,w:99.5,h:99.5}]){
      const part=paintedVerdict(c,data,shots.correct,box,viewport);
      assert.deepEqual(part.markIndexes,[],'A center point alone cannot credit a clipped stroke');
      assert.deepEqual(part.requiredMarks,[0],'Deferred geometry must remain required for later scrolling');
    }
    assert.deepEqual(paintedVerdict(c,data,shots.correct,box,box).markIndexes,[0]);
    for(const file of [shots.wrong,shots.missing])assert.throws(()=>paintedVerdict(c,data,file,box,box),/Authored line color is not painted/);
    assert.deepEqual(paintedVerdict(c,data,shots.correct,box).markIndexes,[0]);
    const clipped=structuredClone(data);clipped.shapes[1].points=[[10,25],[10,110]];
    assert.throws(()=>paintedVerdict(c,clipped,shots.correct,box),/Clipped today marker/,'Image clipping is still a defect when no scroll viewport is supplied');
  }finally{await rm(dir,{recursive:true,force:true});}
});
