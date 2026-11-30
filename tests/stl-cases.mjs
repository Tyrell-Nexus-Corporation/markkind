// Original asymmetric closed wedge and malformed ASCII cases, not third-party model data.
export const facet = (a,b,c,normal=[0,0,0]) => `facet normal ${normal.join(' ')}\n  outer loop\n    vertex ${a.join(' ')}\n    vertex ${b.join(' ')}\n    vertex ${c.join(' ')}\n  endloop\nendfacet`;
export const solid = (faces,name='Workshop wedge') => `solid ${name}\n${faces.map(f=>facet(...f)).join('\n')}\nendsolid ${name}`;
const a=[-2,-1,0],b=[2,-1,0],c=[2,1,0],d=[-2,1,0],e=[-2,-1,3],f=[-2,1,3];
export const wedgeFaces = [[a,c,b],[a,d,c],[a,e,f],[a,f,d],[a,b,e],[d,f,c],[e,b,c],[e,c,f]];
export const wedge = solid(wedgeFaces);
export const block = value => '```stl\n'+value+'\n```\n\n';
export const triangle = solid([[[0,0,0],[2,0,0],[0,0,1]]],'Triangle');
export const offsetTriangle = solid([[[100000,0,0],[100000.000001,0,0],[100000,1e-9,0]]],'Offset triangle');
export const invalid = [
  ['empty', 'solid Empty\nendsolid Empty', 'Empty mesh'],
  ['binary','solid Binary\n\u0000\u0001\nendsolid Binary','Unsupported ASCII characters'],
  ['unicode-name',triangle.replaceAll('Triangle','café'),'Unsupported ASCII characters'],
  ['bidi-name',triangle.replaceAll('Triangle','Model\u202Eevil'),'Unsupported ASCII characters'],
  ['unicode-whitespace',triangle.replace('facet normal','facet\u00a0normal'),'Unsupported ASCII characters'],
  ['missing-end',wedge.replace('endsolid','end'), 'one ASCII solid'],
  ['mismatched-name',wedge.replace('endsolid Workshop wedge','endsolid Other'), 'names do not match'],
  ['missing-vertex',triangle.replace('vertex 0 0 1',''), 'Expected vertex'],
  ['four-vertices',triangle.replace('endloop','vertex 1 1 1\nendloop'), 'Expected endloop'],
  ['nonfinite',triangle.replace('vertex 2','vertex NaN'), 'finite decimal'],
  ['overflow',triangle.replace('vertex 2','vertex 1e999'), 'finite 1000000'],
  ['coordinate-limit',triangle.replace('vertex 2','vertex 1000001'), 'finite 1000000'],
  ['underflow',triangle.replace('vertex 2','vertex 1e-999'), 'underflows'],
  ['degenerate',solid([[[0,0,0],[1,0,0],[2,0,0]]]), 'Degenerate facet'],
  ['collapsed',solid([[[0,0,0],[0,0,0],[0,0,0]]]), 'Collapsed mesh'],
  ['facet-limit',solid(Array(513).fill([[0,0,0],[2,0,0],[0,0,1]])), 'Facet limit'],
  ['script-directive',triangle.replace('outer loop','include https://example.invalid/model\nouter loop'), 'Expected outer'],
  ['two-solids',triangle+'\n'+triangle,'Expected facet']
];
