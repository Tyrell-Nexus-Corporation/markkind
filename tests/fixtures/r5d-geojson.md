---
title: Harbor geometry notebook
---

# Harbor geometry notebook

A local coordinate overview. North is up and east is right.

```geojson
{"type":"FeatureCollection","features":[
  {"type":"Feature","properties":{"name":"North beacon"},"geometry":{"type":"Point","coordinates":[-8,8]}},
  {"type":"Feature","properties":{"name":"East buoy"},"geometry":{"type":"Point","coordinates":[8,2]}},
  {"type":"Feature","properties":{"name":"Southern route"},"geometry":{"type":"LineString","coordinates":[[-8,-6],[0,-8],[8,-6]]}},
  {"type":"Feature","properties":{"name":"Harbor reserve"},"geometry":{"type":"Polygon","coordinates":[[[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]],[[-2,-2],[-2,2],[2,2],[2,-2],[-2,-2]]]}}
]}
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
