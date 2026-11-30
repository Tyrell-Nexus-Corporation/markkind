// Parser bounds and real raster geometry. Literal points and z-buffer controls are independent of production projection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { wedge, wedgeFaces, triangle, offsetTriangle, block, solid, invalid } from './stl-cases.mjs';
const bundle=await build({stdin:{contents:"export {parseDocument} from './src/markdown'; export * from './src/stl'; export * from './src/stl-policy'; export {rasterSTL} from './src/stl-raster';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser'});
const {parseDocument,parseSTL,parseSTLs,isSTLResults,isSTLMesh,isSTLView,rasterSTL,initialSTLView}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('ASCII wedge is normalized, bounded and described from actual vertices',()=>{
  const m=parseSTL(wedge);assert.equal(m.positions.length,8*9);assert.ok(m.positions.every(n=>Number.isFinite(n)&&Math.abs(n)<=1));
  assert.match(m.description,/Workshop wedge.*8 facets.*X -2 to 2, Y -1 to 1, Z 0 to 3/);assert.equal(isSTLResults([m]),true);
  assert.deepEqual(parseSTL(wedge.replaceAll('\n','\r\n')),m);
  assert.deepEqual(parseSTL(wedge.replaceAll('normal 0 0 0','normal 999 -2 17')),m);
});
test('STL shares the document pipeline and stays code in CommonMark',()=>{
  for(const profile of ['github','technical']) {
    const r=parseDocument(block(wedge),profile);assert.deepEqual(r.stl,[wedge]);assert.match(r.html,/data-stl="0"/);assert.deepEqual(r.refs,[]);
    assert.equal(parseDocument(block(wedge).split('\n').map(l=>'> '+l).join('\n'),profile).stl.length,1);
    assert.equal(parseDocument(block(wedge).split('\n').map(l=>'    '+l).join('\n'),profile).stl.length,0);
  }
  assert.deepEqual(parseDocument(block(wedge),'commonmark').stl,[]);
  assert.match(parseDocument(block(wedge),'commonmark').html,/language-stl/);
});
test('small offset meshes satisfy the receiving guard without losing valid geometry',()=>{
  const mesh=parseSTL(offsetTriangle);
  assert.equal(isSTLResults([mesh]),true);assert.ok(mesh.positions.every(n=>Math.abs(n)<=1));
  assert.equal(parseSTLs([offsetTriangle])[0].kind,'mesh');
  for(const offset of [100000,-100000,999999,-999999]){
    const source=solid([[[offset,0,0],[offset+.000001,0,0],[offset,1e-9,0]]]);
    assert.equal(isSTLResults(parseSTLs([source])),true);
  }
});
test('ASCII whitespace separates body keywords without requiring record line breaks',()=>{
  const oneLine=triangle.split('\n');
  const source=oneLine[0]+'\n'+oneLine.slice(1,-1).join(' ')+'\n'+oneLine.at(-1);
  assert.deepEqual(parseSTL(source),parseSTL(triangle));
});
for(const [label,source,message] of invalid)test('STL rejects '+label+' with source diagnostic',()=>{
  const r=parseSTLs([source])[0];assert.equal(r.kind,'error');assert.ok(r.message.includes(message),r.message);assert.match(r.message,/Source retained/);
});
test('STL accepts signed decimal/scientific tokens without partial parses',()=>{
  assert.equal(parseSTL(triangle.replace('vertex 2','vertex +2.0e0')).positions.length,9);
  for(const token of ['0x2','2junk','Infinity','1_000','.','1e','--2','2,0']) assert.equal(parseSTLs([triangle.replace('vertex 2','vertex '+token)])[0].kind,'error');
});
test('input count, per-fence and total input and facet budgets retain excess source',()=>{
  assert.equal(parseDocument(block(triangle).repeat(5),'github').stl.length,4);
  assert.match(parseDocument(block(' '.repeat(131073)),'github').html,/input limit/);
  assert.match(parseDocument(block(wedge+' '.repeat(120000)).repeat(3),'github').html,/input limit/);
  assert.equal(parseSTLs([wedge+' '.repeat(131072)])[0].kind,'error');
  assert.equal(parseSTLs(Array(3).fill(wedge+' '.repeat(100000))).at(-1).kind,'error');
  const many=solid(Array(400).fill(wedgeFaces[0]));assert.equal(parseSTLs(Array(3).fill(many)).at(-1).kind,'error');
});
test('hostile solid names are text and cannot supply geometry, scripts or resource refs',()=>{
  const name='<img src="https://example.invalid/model" onerror="alert(1)">';
  const raw=solid(wedgeFaces,name),m=parseSTL(raw);assert.ok(m.description.includes(name));assert.deepEqual(m.positions,parseSTL(wedge).positions);
  const parsed=parseDocument(block(raw),'github');assert.deepEqual(parsed.refs,[]);assert.doesNotMatch(parsed.html,/<img\b/);assert.match(parsed.html,/&lt;img/);
});
test('mesh reply guards reject sparse arrays, invalid counts and hostile numerics',()=>{
  const good=parseSTL(wedge);assert.ok(isSTLMesh(good));
  for(const value of [null,{},[{}],Array(5).fill(good),[{...good,description:1}],[{...good,description:'x'.repeat(513)}],
    [{...good,positions:[]}],[{...good,positions:Array(9)}],[{...good,positions:[0,0,0]}],
    ...[NaN,Infinity,1.01,'0'].map(n=>[{...good,positions:[n,...Array(8).fill(0)]}]),[{...good,positions:Array(513*9).fill(0)}],Array(3).fill({...good,positions:Array(400*9).fill(0)})])assert.equal(isSTLResults(value),false);
  const poisoned=Array(9);poisoned.every=7;assert.equal(isSTLResults(structuredClone([{...good,positions:poisoned}])),false);
  for(const result of [{...good,padding:'x'.repeat(1000000)},{kind:'error',message:'test',padding:'x'.repeat(1000000)},
    {...good,positions:Object.assign([...good.positions],{padding:'x'.repeat(1000000)})}])assert.equal(isSTLResults(structuredClone([result])),false);
  assert.equal(isSTLResults(Object.assign([good],{padding:'x'.repeat(1000000)})),false);
});
test('view guard bounds every independently supplied control',()=>{
  assert.equal(isSTLView(initialSTLView()),true);
  for(const v of [{yaw:360},{yaw:-1},{yaw:NaN},{pitch:91},{pitch:Infinity},{zoom:0},{zoom:2.1},{zoom:'1'}])assert.equal(isSTLView({...initialSTLView(),...v}),false);
});
test('orthographic triangle has literal silhouette, exact raster dimensions and two-sided shading',()=>{
  const m={kind:'mesh',description:'test',positions:[-0.5,0,-0.5, 0.5,0,-0.5, 0,0,0.5]};
  const view={yaw:0,pitch:0,zoom:1},pixels=rasterSTL(m,view);
  assert.equal(pixels.length,640*400);assert.ok(pixels[200*640+320]>0);assert.equal(pixels[200*640+220],0);
  assert.equal(pixels[115*640+320],0);assert.ok(pixels[130*640+320]>0);assert.equal(pixels[285*640+320],0);
  assert.deepEqual(rasterSTL({...m,positions:[0,0,0.5,0.5,0,-0.5,-0.5,0,-0.5]},view),pixels);
});
test('z-buffer keeps nearest intersecting surfaces regardless of facet order',()=>{
  const far=[-.5,-.5,-.5,.5,-.5,-.5,0,-.5,.5],near=[-.5,.5,-.5,.5,.5,-.5,0,0,.5];
  const m=p=>({kind:'mesh',description:'test',positions:p}),view={yaw:0,pitch:0,zoom:1};
  const expected=rasterSTL(m(near),view);
  assert.equal(rasterSTL(m([...near,...far]),view)[200*640+320],expected[200*640+320]);
  assert.deepEqual(rasterSTL(m([...near,...far]),view),rasterSTL(m([...far,...near]),view));
});
test('rotation changes the asymmetric silhouette and zoom scales its area',()=>{
  const m=parseSTL(wedge),view=initialSTLView(),a=rasterSTL(m,view),b=rasterSTL(m,{...view,yaw:120}),z=rasterSTL(m,{...view,zoom:1.5});
  assert.notDeepEqual(a,b);const count=p=>p.reduce((n,v)=>n+Number(v>0),0);
  assert.ok(count(z)>count(a)*2);assert.ok(new Set(a).size>=3);
});
test('raster scan budget refuses excessive overlap and later jobs recover',()=>{
  const m=parseSTL(wedge),dense={...m,positions:Array(512).fill(m.positions.slice(0,9)).flat()};
  assert.throws(()=>rasterSTL(dense,{yaw:30,pitch:60,zoom:2}),/Rendering work limit/);
  assert.equal(rasterSTL(m,initialSTLView()).length,256000);
});
