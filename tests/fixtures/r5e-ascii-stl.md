# Workshop mesh notebook

The wedge is four units wide, two deep and three tall. Its tall end is at negative X. The opposite end slopes to the floor. Units are not specified by STL.

```stl
solid Workshop wedge
facet normal 0 0 0
  outer loop
    vertex -2 -1 0
    vertex 2 1 0
    vertex 2 -1 0
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 0
    vertex -2 1 0
    vertex 2 1 0
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 0
    vertex -2 -1 3
    vertex -2 1 3
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 0
    vertex -2 1 3
    vertex -2 1 0
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 0
    vertex 2 -1 0
    vertex -2 -1 3
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 1 0
    vertex -2 1 3
    vertex 2 1 0
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 3
    vertex 2 -1 0
    vertex 2 1 0
  endloop
endfacet
facet normal 0 0 0
  outer loop
    vertex -2 -1 3
    vertex 2 1 0
    vertex -2 1 3
  endloop
endfacet
endsolid Workshop wedge
```

## Workshop notes

```js
const facets = 8;
```

:::note
The model is local and its source is available.
:::

Facet
: A triangle on the surface of the mesh.

![Unapproved texture](/never-texture.png)

## Reading berth

The workshop inspection stays at this reading position.
