// Original coordinate fixtures, with literal projected expectations independent of the implementation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
const bundle=await build({stdin:{contents:"export {parseDocument} from './src/markdown'; export {renderGeoJSONs} from './src/geojson'; export * from './src/geojson-policy';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser'});
const {parseDocument,renderGeoJSONs,isGeoJSONResults}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const fixture=await readFile(new URL('./fixtures/r5d-geojson.md',import.meta.url),'utf8');
const source=parseDocument(fixture,'github').geojson[0];
const point={type:'Point',coordinates:[12,34]};
const render=value=>renderGeoJSONs([typeof value==='string'?value:JSON.stringify(value)])[0];
const feature=(geometry,properties={})=>({type:'Feature',properties,geometry});
const square=[[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]];

test('GeoJSON known geometry, bounds, orientation, holes and descriptions in both palettes',()=>{
  const r=render(source);assert.equal(r.kind,'svg');assert.equal(isGeoJSONResults([r]),true);
  assert.match(r.description,/longitude -8 to 8, latitude -8 to 8/);
  for(const svg of [r.light,r.dark]) {
    assert.match(svg,/<circle cx="152" cy="32"/);assert.match(svg,/<circle cx="488" cy="158"/);
    assert.match(svg,/d="M152 326L320 368L488 326"/);
    assert.match(svg,/d="M236 284L404 284L404 116L236 116L236 284ZM278 242L278 158L362 158L362 242L278 242Z"/);
    assert.match(svg,/fill-rule="evenodd"/);assert.doesNotMatch(svg,/<(?:image|script|style|a)\b|href=|url\(/);
  }
  assert.notEqual(r.light,r.dark);assert.match(r.features[3],/Harbor reserve.*1 hole/);
});
test('GeoJSON is profile-gated and shares nested Markdown collection',()=>{
  for(const profile of ['github','technical']) assert.equal(parseDocument(fixture,profile).geojson.length,1);
  const common=parseDocument(fixture,'commonmark');assert.deepEqual(common.geojson,[]);assert.match(common.html,/language-geojson/);
  const block='```geojson\n'+JSON.stringify(point)+'\n```\n';
  assert.equal(parseDocument(block.split('\n').map(l=>'> '+l).join('\n'),'github').geojson.length,1);
  assert.equal(parseDocument(block.split('\n').map(l=>'    '+l).join('\n'),'github').geojson.length,0);
  assert.equal(parseDocument(block.replace('geojson','topojson'),'github').geojson.length,0);
  assert.equal(parseDocument(block.replace('geojson','stl'),'technical').geojson.length,0);
});
test('GeoJSON single points, axes, altitude and multipart geometries remain finite',()=>{
  const r=render(point);assert.equal(r.kind,'svg');assert.match(r.light,/cx="320" cy="200"/);
  for(const value of [
    {type:'Point',coordinates:[180,90,100]},
    {type:'LineString',coordinates:[[0,-1],[0,1]]},
    {type:'LineString',coordinates:[[-1,0],[1,0]]},
    {type:'MultiPoint',coordinates:[[0,0],[1,1]]},
    {type:'MultiLineString',coordinates:[[[-180,0],[-170,1]],[[170,0],[180,1]]]},
    {type:'MultiPolygon',coordinates:[[square],[square.map(([x,y])=>[x+20,y])]]},
    {type:'GeometryCollection',geometries:[point,{type:'Polygon',coordinates:[square]}]},
    {type:'Polygon',coordinates:[square.toReversed()]},
    {type:'Polygon',coordinates:[square.map(([x,y])=>[150+x*1e-8,40+y*1e-8])]},
    {type:'FeatureCollection',features:[feature(null),feature(point)]}
  ]) {const result=render(value);assert.equal(result.kind,'svg',JSON.stringify(value));assert.equal(isGeoJSONResults([result]),true);assert.doesNotMatch(result.light,/NaN|Infinity/);}
});
const invalid=[
  ['not JSON','Invalid JSON'],['"https://example.invalid/data.json"','object'],[{},'Expected a GeoJSON geometry'],
  [{type:'Point',coordinates:[181,0]},'Longitude'],[{type:'Point',coordinates:[0,-91]},'latitude'],
  [{type:'Point',coordinates:['1',2]},'finite'],[{type:'Point',coordinates:[1,null]},'finite'],
  ['{"type":"Point","coordinates":[1e999,0]}','finite'],[{type:'Point',coordinates:[1,2,3,4]},'two or three'],
  [{type:'Point',coordinates:[]},'two or three'],[{type:'Point',coordinates:[1]},'two or three'],
  [{type:'LineString',coordinates:[[0,0]]},'two positions'],[{type:'LineString',coordinates:[[0,0],[0,0]]},'Collapsed'],
  [{type:'LineString',coordinates:[[179,0],[-179,1]]},'antimeridian'],
  [{type:'Polygon',coordinates:[square.slice(0,-1)]},'closed'],
  [{type:'Polygon',coordinates:[[[0,0],[1,0],[2,0],[0,0]]]},'zero area'],
  [{type:'Polygon',coordinates:[square.map((p,i)=>[...p,i])]},'identical'],
  [{type:'Polygon',coordinates:[]},'Empty'],[{type:'Topology'},'Unsupported'],
  [{type:'Feature',geometry:point},'properties'],[feature(point,[]),'properties'],[feature(null),'No positions'],
  [{type:'FeatureCollection',features:[]},'Empty'],[{type:'FeatureCollection',features:[point]},'Feature'],
  [{...point,crs:{type:'link',href:'https://example.invalid/crs'}},'coordinate reference'],
  [{type:'GeometryCollection',geometries:[]},'Empty'],
  [{type:'GeometryCollection',geometries:[feature(point)]},'Unsupported']
];
for(const [value,message] of invalid) test('GeoJSON fallback: '+JSON.stringify(value).slice(0,90),()=>{
  const result=render(value);assert.equal(result.kind,'error');assert.match(result.message,new RegExp(message));assert.match(result.message,/Source retained/);assert.equal(isGeoJSONResults([result]),true);
});
test('GeoJSON source, count, aggregate, positions, parts, paths and depth are bounded',()=>{
  const block='```geojson\n'+JSON.stringify(point)+'\n```\n\n';
  const many=parseDocument(block.repeat(9),'github');assert.equal(many.geojson.length,8);assert.match(many.html,/input limit/);
  assert.match(parseDocument('```geojson\n'+' '.repeat(32769)+'\n```','github').html,/input limit/);
  const padded=JSON.stringify({...point,unused:'x'.repeat(30000)});
  const total=parseDocument(('```geojson\n'+padded+'\n```\n\n').repeat(5),'github');assert.equal(total.geojson.length,4);assert.match(total.html,/input limit/);
  assert.equal(render(' '.repeat(32769)).kind,'error');
  assert.equal(renderGeoJSONs(Array(5).fill(padded)).at(-1).kind,'error');
  for(const value of [
    {type:'FeatureCollection',features:Array(65).fill(feature(point))},
    {type:'LineString',coordinates:Array.from({length:513},(_,i)=>[i/100,0])},
    {type:'MultiPoint',coordinates:Array(257).fill([0,0])},
    {type:'Polygon',coordinates:Array(17).fill(square)},
    {type:'MultiLineString',coordinates:Array.from({length:5},()=>Array.from({length:500},(_,i)=>[i/100,0]))},
    {type:'MultiLineString',coordinates:Array(129).fill([[0,0],[1,1]])},
    {type:'FeatureCollection',features:Array(2).fill(feature({type:'MultiPoint',coordinates:Array(200).fill([0,0])}))}
  ]) {assert.equal(render(value).kind,'error');assert.match(render(value).message,/limit/);}
  let nested=point;for(let i=0;i<6;i++)nested={type:'GeometryCollection',geometries:[nested]};assert.match(render(nested).message,/nesting limit/);
  assert.equal(render(source).kind,'svg');
});
test('GeoJSON foreign properties, bbox, labels and URLs cannot become markup or authority',()=>{
  const label='<img src="https://example.invalid/leak" onerror="alert(1)"> שלום';
  const value=feature(point,{name:label,style:'url(https://example.invalid/style)',url:'https://example.invalid/data',tiles:['https://example.invalid/tile']});
  value.bbox=[-180,-90,180,90];value.__proto__={type:'bad'};
  let requests=0;const old=globalThis.fetch;globalThis.fetch=async()=>{requests++;throw Error('network denied');};
  try {const r=render(value);assert.equal(r.kind,'svg');assert.ok(r.features[0].startsWith(label));assert.doesNotMatch(r.light,/example.invalid|<img/);assert.match(r.description,/longitude 12 to 12, latitude 34 to 34/);assert.equal(requests,0);}finally{globalThis.fetch=old;}
  assert.ok(render(feature(point,{name:'x'.repeat(200)})).features[0].startsWith('x'.repeat(120)+'…'));
});
test('GeoJSON rejects invalid holes and crossing rings without drawing islands',()=>{
  const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
  for(const rings of [
    [rect(0,0,4,4),rect(8,8,2,2)],
    [rect(0,0,4,4),rect(3,1,2,2)],
    [rect(0,0,4,4),rect(0,1,1,1)],
    [rect(0,0,8,8),rect(1,1,5,5),rect(2,2,1,1)],
    [rect(0,0,8,8),rect(1,1,3,3),rect(3,3,3,3)],
    [[[0,0],[4,4],[0,4],[4,0],[0,-2],[0,0]]],
    [rect(0,0,8,8),[[1,1],[1,1],[2,1],[2,2],[1,1]]]
  ]) {const r=render({type:'Polygon',coordinates:rings});assert.equal(r.kind,'error');assert.match(r.message,/polygon|Polygon/);}
  const valid=render({type:'Polygon',coordinates:[rect(0,0,8,8),rect(1,1,2,2),rect(5,5,2,2).toReversed()]});
  assert.equal(valid.kind,'svg');assert.match(valid.features[0],/2 holes/);
});
test('coincident feature badges remain separate, bounded and identical across palettes',()=>{
  for(const count of [2,64]) {
    const r=render({type:'FeatureCollection',features:Array.from({length:count},(_,i)=>feature(i%2?{type:'LineString',coordinates:[[0,0],[0,1]]}:{type:'Point',coordinates:[0,0]}, {name:'Shared '+i}))});
    assert.equal(r.kind,'svg');
    const boxes=svg=>[...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="25" height="20"/g)].map(m=>[Number(m[1]),Number(m[2])]);
    const a=boxes(r.light);assert.equal(a.length,count);assert.deepEqual(a,boxes(r.dark));
    for(const [i,[x,y]] of a.entries()) {assert.ok(x>=0&&x+25<=640&&y>=32&&y+20<=400);for(const [j,[u,v]] of a.entries())if(j>i)assert.ok(Math.abs(x-u)>=29||Math.abs(y-v)>=24);}
  }
});
test('GeoJSON result validator rejects malformed and aggregate excessive replies',()=>{
  const valid=render(source);assert.equal(isGeoJSONResults([]),true);
  for(const value of [null,{},[{}],[{kind:'error',message:'x'.repeat(257)}],Array(9).fill(valid),
    [{...valid,description:5}],[{...valid,features:['x'.repeat(513)]}],[{...valid,features:Array(65).fill('x')}],
    [{...valid,features:Array(1)}],[{...valid,light:'x'.repeat(65537)}],Array(5).fill({...valid,light:'x'.repeat(65536),dark:'x'.repeat(65536)})])assert.equal(isGeoJSONResults(value),false);
  const malformed=Array(1);malformed.every=7;
  assert.equal(isGeoJSONResults(structuredClone([{...valid,features:malformed}])),false);
  const inert=['Valid label'];inert.every=7;
  assert.equal(isGeoJSONResults(structuredClone([{...valid,features:inert}])),true);
});
