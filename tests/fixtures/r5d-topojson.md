---
title: Harbor topology notebook
---

# Harbor topology notebook

A local coordinate overview. North is up and east is right.

```topojson
{"type":"Topology","transform":{"scale":[0.5,0.5],"translate":[-8,-8]},
 "objects":{"harbor":{"type":"GeometryCollection","geometries":[
  {"type":"Point","properties":{"name":"North beacon"},"coordinates":[0,32]},
  {"type":"Point","properties":{"name":"East buoy"},"coordinates":[32,20]},
  {"type":"LineString","properties":{"name":"Southern route"},"arcs":[-1,-2]},
  {"type":"Polygon","properties":{"name":"Harbor reserve"},"arcs":[[2],[3]]}
 ]}},
 "arcs":[[[16,0],[-16,4]],[[32,4],[-16,-4]],
 [[8,8],[16,0],[0,16],[-16,0],[0,-16]],
 [[12,12],[0,8],[8,0],[0,-8],[-8,0]]]}
```

## Local notes

```js
const harbor = "Coordinates stay local";
```

:::note
Only Technical interprets this notice.
:::

Harbor
: A sheltered place for the boats.

![Unapproved chart](/never-chart.png)

## Reading berth

Keep this harbor in view.
