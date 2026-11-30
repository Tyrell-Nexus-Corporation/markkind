// Original fixtures. Expected coordinates are literal, not computed by the converter under test.
export const topology = (object, arcs = [], extra = {}) => ({type:'Topology',objects:{sample:object},arcs,...extra});
export const point = topology({type:'Point',coordinates:[12,34]});
export const block = value => '```topojson\n'+(typeof value==='string'?value:JSON.stringify(value))+'\n```\n';
export const shared = {
  type:'Topology', transform:{scale:[0.5,0.5],translate:[-4,-4]},
  objects:{districts:{type:'GeometryCollection',geometries:[
    {type:'Polygon',properties:{name:'West district'},arcs:[[0,1]]},
    {type:'Polygon',properties:{name:'East district'},arcs:[[-1,2]]}
  ]}},
  arcs:[[[8,0],[0,16]],[[8,16],[-8,0],[0,-16],[8,0]],[[8,0],[8,0],[0,16],[-8,0]]]
};
export const sharedCoordinates = [
  [[0,-4],[0,4],[-4,4],[-4,-4],[0,-4]],
  [[0,4],[0,-4],[4,-4],[4,4],[0,4]]
];
export const invalid = [
  ['invalid-json','{broken','Invalid JSON'],
  ['remote','"https://example.invalid/topology.json"','Expected a Topology'],
  ['wrong-root',{type:'FeatureCollection'},'Expected a Topology'],
  ['missing-arc',topology({type:'LineString',arcs:[0]}),'arc reference'],
  ['negative-reference',topology({type:'LineString',arcs:[-2]},[[[0,0],[1,1]]]),'arc reference'],
  ['wrapped-reference',topology({type:'LineString',arcs:[-4294967297]},[[[0,0],[1,1]]]),'arc reference'],
  ['fractional-reference',topology({type:'LineString',arcs:[0.1]},[[[0,0],[1,1]]]),'integer'],
  ['string-reference',topology({type:'LineString',arcs:['0']},[[[0,0],[1,1]]]),'integer'],
  ['disconnected',topology({type:'LineString',arcs:[0,1]},[[[0,0],[1,1]],[[2,2],[3,3]]]),'Disconnected'],
  ['unclosed',topology({type:'Polygon',arcs:[[0]]},[[[0,0],[1,0],[1,1],[0,1]]]),'closed'],
  ['padded-ring',topology({type:'Polygon',arcs:[[0]]},[[[0,0],[1,1],[0,0]]]),'four positions'],
  ['coordinates',topology({type:'Point',coordinates:[200,1]}),'Longitude'],
  ['short-arc',topology({type:'LineString',arcs:[0]},[[[0,0]]]),'Empty or missing'],
  ['null-arc',topology({type:'LineString',arcs:[0]},[null]),'Empty or missing'],
  ['empty',topology({type:'GeometryCollection',geometries:[]}),'Empty or missing'],
  ['unsupported',topology({type:'Feature',geometry:{type:'Point',coordinates:[0,0]}}),'Unsupported'],
  ['crs',{...point,crs:{href:'https://example.invalid/crs'}},'coordinate reference'],
  ['transform-null',{...point,transform:null},'Invalid transform'],
  ['transform-shape',{...point,transform:{scale:[1],translate:[0,0]}},'two finite numbers'],
  ['transform-zero',{...point,transform:{scale:[0,1],translate:[0,0]}},'positive'],
  ['transform-overflow',topology({type:'LineString',arcs:[0]},[[[2,0],[1,0]]],{transform:{scale:[1e308,1],translate:[0,0]}}),'Longitude'],
  ['quantized-fraction',topology({type:'Point',coordinates:[0.1,2]},[],{transform:{scale:[1,1],translate:[0,0]}}),'32-bit integers'],
  ['quantized-range',topology({type:'Point',coordinates:[2147483648,0]},[],{transform:{scale:[1e-10,1],translate:[0,0]}}),'32-bit integers'],
  ['antimeridian',topology({type:'LineString',arcs:[0]},[[[179,0],[-179,1]]]),'antimeridian'],
  ['outside-hole',topology({type:'Polygon',arcs:[[0],[1]]},[[[0,0],[4,0],[4,4],[0,4],[0,0]],[[8,8],[10,8],[10,10],[8,10],[8,8]]]),'inside the shell'],
  ['oversize',' '.repeat(32769),'input limit'],
  ['arc-limit',topology({type:'Point',coordinates:[0,0]},Array(257).fill([[0,0],[1,1]])),'limit'],
  ['path-limit',topology({type:'LineString',arcs:[0]},[Array.from({length:513},(_,i)=>[i/100,0])]),'limit'],
  ['expansion-limit',topology({type:'MultiLineString',arcs:Array(5).fill([0])},[Array.from({length:500},(_,i)=>[i/100,0])]),'Expanded position'],
  ['object-limit',{type:'Topology',objects:Object.fromEntries(Array.from({length:65},(_,i)=>['n'+i,{type:'Point',coordinates:[0,0]}])),arcs:[]},'count'],
  ['feature-limit',topology({type:'GeometryCollection',geometries:Array(65).fill({type:'Point',coordinates:[0,0]})}),'feature limit']
];
