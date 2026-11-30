// Converter preflight, known geometry, shared rendering and adversarial boundaries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { topology, point, block, shared, sharedCoordinates, invalid } from './topojson-cases.mjs';
const bundle=await build({stdin:{contents:"export * from './src/topojson'; export {parseDocument} from './src/markdown'; export {renderGeoJSONs} from './src/geojson'; export * from './src/geojson-policy';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser'});
const {convertTopoJSON,renderTopoJSONs,parseDocument,renderGeoJSONs,isGeoJSONResults}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const fixture=await readFile(new URL('./fixtures/r5d-topojson.md',import.meta.url),'utf8');
const source=parseDocument(fixture,'github').topojson[0];
const render=value=>renderTopoJSONs([typeof value==='string'?value:JSON.stringify(value)])[0];
const convert=value=>JSON.parse(convertTopoJSON(typeof value==='string'?value:JSON.stringify(value)));

test('transforms reset per arc and point; reversed multi-arc joins match literal known geometry',()=>{
  const r=convert(source);
  assert.deepEqual(r.features.map(f=>f.geometry),[
    {type:'Point',coordinates:[-8,8]}, {type:'Point',coordinates:[8,2]},
    {type:'LineString',coordinates:[[-8,-6],[0,-8],[8,-6]]},
    {type:'Polygon',coordinates:[[[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]],[[-2,-2],[-2,2],[2,2],[2,-2],[-2,-2]]]}
  ]);
  const geo=renderGeoJSONs([JSON.stringify(r)])[0],topo=render(source);
  assert.equal(topo.kind,'svg');assert.equal(isGeoJSONResults([topo]),true);
  assert.equal(topo.light,geo.light);assert.equal(topo.dark,geo.dark);assert.deepEqual(topo.features,geo.features);
  assert.match(topo.description,/^TopoJSON overview.*longitude -8 to 8, latitude -8 to 8/);
});
test('shared arc, reversed arc zero and negative transform offsets produce adjacent districts',()=>{
  const before=JSON.stringify(shared),r=convert(shared);
  assert.deepEqual(r.features.map(f=>f.geometry.coordinates[0]),sharedCoordinates);
  assert.equal(JSON.stringify(shared),before);assert.equal(render(shared).kind,'svg');
});
test('unquantized coordinates are absolute, not delta encoded; altitude is not transformed',()=>{
  assert.deepEqual(convert(topology({type:'LineString',arcs:[-1]},[[[12,34,9],[13,35,10]]])).features[0].geometry.coordinates,[[13,35,10],[12,34,9]]);
  assert.deepEqual(convert(topology({type:'MultiPoint',coordinates:[[2,4,9],[4,6,10]]},[],{transform:{scale:[0.5,0.5],translate:[-1,-2]}})).features[0].geometry.coordinates,[[0,0,9],[1,1,10]]);
});
test('all supported geometry variants and nested collections reach the same GeoJSON renderer',()=>{
  const arcs=[[[0,0],[1,0],[1,1],[0,1],[0,0]]];
  for(const geometry of [
    {type:'Point',coordinates:[0,0]}, {type:'MultiPoint',coordinates:[[0,0],[1,1]]},
    {type:'LineString',arcs:[0]}, {type:'MultiLineString',arcs:[[0],[-1]]},
    {type:'Polygon',arcs:[[0]]}, {type:'MultiPolygon',arcs:[[[0]],[[-1]]]},
    {type:'GeometryCollection',geometries:[{type:'GeometryCollection',geometries:[{type:'Point',coordinates:[0,0]}]}]}
  ])assert.equal(render(topology(geometry,arcs)).kind,'svg',geometry.type);
});
for(const [name,value,message] of invalid)test('TopoJSON useful fallback: '+name,()=>{
  const result=render(value);assert.equal(result.kind,'error');assert.match(result.message,new RegExp(message,'i'));assert.match(result.message,/Source retained/);assert.ok(isGeoJSONResults([result]));
});
test('malformed numeric, properties, geometry, nesting and foreign data cannot bypass validation',()=>{
  const bad=[
    topology({type:'Point',coordinates:[null,0]}),topology({type:'Point',coordinates:[0,0,{}]}),
    topology({type:'Point',coordinates:[0,0,1,2]}),topology({type:'Point',coordinates:[0,0],properties:[]}),
    topology({type:'Point',coordinates:[0,0],id:{}}),topology({type:null}),topology(null),
    topology({type:'Polygon',arcs:[[0]]},[[[0,0],[1,1],[0,0]]]),
    '{"type":"Topology","objects":{"x":{"type":"Point","coordinates":[1e999,0]}},"arcs":[]}'
  ];
  let deep={type:'Point',coordinates:[0,0]};for(let i=0;i<6;i++)deep={type:'GeometryCollection',geometries:[deep]};bad.push(topology(deep));
  for(const value of bad)assert.equal(render(value).kind,'error',JSON.stringify(value));
});
test('preflight charges reused arcs before converter expansion, including unreferenced storage',()=>{
  const arc=Array.from({length:500},(_,i)=>[i/100,0]);
  assert.match(render(topology({type:'MultiLineString',arcs:Array(5).fill([0])},[arc])).message,/Expanded position/);
  assert.match(render(topology({type:'Point',coordinates:[0,0]},Array(5).fill(arc))).message,/Stored position/);
  const repeated=topology({type:'LineString',arcs:Array.from({length:1025},(_,i)=>i%2?-1:0)},[[[0,0],[1,0]]]);
  assert.equal(render(repeated).kind,'error');
  assert.equal(render(point).kind,'svg');
});
test('source and SVG budgets cannot be doubled by mixing GeoJSON and TopoJSON',()=>{
  const one=block(point),geo='```geojson\n{"type":"Point","coordinates":[0,0]}\n```\n';
  const parsed=parseDocument(geo.repeat(4)+one.repeat(5),'github');
  assert.equal(parsed.geojson.length,4);assert.equal(parsed.topojson.length,4);assert.match(parsed.html,/TopoJSON input limit/);
  const padded={...point,unused:'x'.repeat(30000)};
  assert.equal(parseDocument(block(padded).repeat(5),'github').topojson.length,4);
  assert.equal(renderTopoJSONs(Array(5).fill(JSON.stringify(padded))).at(-1).kind,'error');
  assert.match(renderTopoJSONs([JSON.stringify(point)],0)[0].message,/SVG output limit/);
  assert.equal(renderTopoJSONs(Array(9).fill(JSON.stringify(point))).length,8);
});
test('profile gating and original source remain independent of conversion',()=>{
  for(const profile of ['github','technical']) {
    const parsed=parseDocument(fixture,profile);assert.equal(parsed.topojson.length,1);assert.deepEqual(parsed.geojson,[]);
    assert.match(parsed.html,/data-topojson="0"/);assert.match(parsed.html,/TopoJSON source/);
  }
  const common=parseDocument(fixture,'commonmark');assert.deepEqual(common.topojson,[]);assert.match(common.html,/language-topojson/);assert.doesNotMatch(common.html,/data-topojson/);
  assert.equal(parseDocument(block(point).split('\n').map(l=>'> '+l).join('\n'),'github').topojson.length,1);
  assert.equal(parseDocument(block(point).split('\n').map(l=>'    '+l).join('\n'),'github').topojson.length,0);
  assert.equal(parseDocument(block(point).replace('topojson','stl'),'github').topojson.length,0);
});
test('labels, IDs, prototype keys, bbox, deeply nested properties and URLs remain inert',()=>{
  const label='<img src="https://example.invalid/leak" onerror="alert(1)"> שלום';
  const input=JSON.parse('{"type":"Topology","objects":{"__proto__":{"type":"Point","coordinates":[12,34]}},"arcs":[]}');
  input.objects.__proto__.properties={name:label,style:'url(https://example.invalid/css)',tiles:['https://example.invalid/tile']};
  input.bbox=[-180,-90,180,90];
  let requests=0;const old=globalThis.fetch;globalThis.fetch=()=>{requests++;throw Error('unexpected network');};
  try {const r=render(input);assert.equal(r.kind,'svg');assert.ok(r.features[0].startsWith(label));assert.doesNotMatch(r.light,/example.invalid|<img/);assert.match(r.description,/longitude 12 to 12, latitude 34 to 34/);assert.equal(requests,0);}finally{globalThis.fetch=old;}
  const nested='{"type":"Topology","arcs":[],"objects":{"x":{"type":"Point","coordinates":[0,0],"properties":{"unused":'+'['.repeat(1000)+'0'+']'.repeat(1000)+'}}}}';
  assert.equal(render(nested).kind,'svg');
  assert.match(render(topology({type:'Point',coordinates:[0,0],id:7})).features[0],/^7/);
  assert.match(render(point).features[0],/^sample/);
  assert.match(render(topology({type:'Point',coordinates:[0,0],properties:{name:'x'.repeat(500)}})).features[0],new RegExp('^'+'x'.repeat(120)+'…'));
});
