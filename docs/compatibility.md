# Compatibility and limits

The candidate targets desktop Chrome 158 and Firefox 160 on Linux. Minimum-version manifest fields prevent installation on older major versions; they do not prove every later version works. Firefox ESR, Android, macOS, Windows, enterprise policy, real authenticated services, and screen-reader certification are not covered by the local evidence.

## Markdown profiles

All profiles are partial. GitHub-style is the default, including direct preview. CommonMark leaves extensions as ordinary Markdown or fenced code. Technical adds bounded YAML metadata, colon admonitions, definition lists, and static D2 diagrams. CommonMark and GitHub-style have separate heading-ID conventions. GitHub-style includes single-line footnotes with return links and five top-level alerts. HTML is sanitized, not executed; this is not full GitHub website parity.

Input is bounded to 1 MiB. Raw source preserves the acquired decoded text, BOM, and line endings. Rendering can normalize Markdown whitespace. Selected files are UTF-8 snapshots. Displayed web text follows the browser's decoding.

Technical front matter accepts bounded YAML 1.2 core mappings. Limits are 16 KiB, depth 12, 256 entries overall, 128 per collection, 4,096 characters per scalar, and 2,048 syntax tokens. Anchors, aliases, tags, directives, duplicate core-equivalent keys, and collection keys are unsupported. Metadata is inert text, never authority over profiles, colors, or resources.

## Code and math

Highlight.js 11.12.0 uses only bundled grammars. Explicit labels support JavaScript, TypeScript, JSON, Python, Bash, CSS, XML/HTML, YAML, SQL, Rust, Go, Java, C, C++, and Diff, with their fixed aliases. Unknown labels remain plain code. There is no auto-detection or grammar download.

Highlighting handles at most 32 eligible blocks, 8,192 UTF-16 code units per block including its rendered newline, and 65,536 total. The optional highlighting job has at most 500 ms within the document deadline. Text and plain fallback remain available.

MathJax 4.1.3 converts the bundled TeX subset into native MathML in the worker. Documents cannot choose packages, fonts, URLs, a DOM engine, or arbitrary macros outside the bounded configuration. Browser MathML presentation can differ.

## Mermaid

The local candidate uses `mermaid@13.0.0` with individually pinned plugins and ELK. The [preview corrections](mermaid-xy-patch.md) and archived syntax fixtures refer to `13.0.0-alpha.3`, commit `beaa8010fc218d7db123ec4084ca987964acf9c2`. The candidate does not apply those vendor patches.

The compatibility target remains the original 32 families and 37 detection entries. Stable Mermaid adds `c4beta`, `json`, `yaml`, and `zenuml` to its registry. Those additions are outside this target. `tests/mermaid-qualification-cases.mjs`, `tests/fixtures/mermaid-safe-syntax.json`, and the attributed upstream cases define the contract. Qualification is incomplete. Mixed flowchart markers, sequence contrast on authored backgrounds, and overlapping Venn and Wardley labels remain open.

Configuration directives, Mermaid front matter, executable content, external resources, and unsafe output retain source with a diagnostic. SVG is checked and displayed as an inert image, never injected inline. Both palettes are generated atomically. Wide diagrams retain readable natural size and scroll horizontally. Treemap values and exact ABNF repetition counts have bounded text keys where needed.

Worker cancellation and deadlines do not interrupt browser-native SVG decoding/layout. Output limits and inert insertion still apply. Unsupported or excessive inputs must retain source and permit recovery.

## D2

The Technical profile renders `d2` fences with the bundled `@d2lang/d2@0.5.0` engine and its Dagre layout. D2 support was added after `v0.1.0-rc.1`, so that preview shows the source instead.

Basic shapes, containers, grids, SQL tables, classes, sequence diagrams, plain labels, connections, and polygon arrowheads are supported. Imports, icons, links, tooltips, animation, code and Markdown blocks, legends, layers, scenarios, steps, and `d2-config` settings keep the source with a diagnostic. So do circle arrowheads, shadows, 3D shapes, and fill patterns, because their SVG is outside the shared allowlist. Standalone `.d2` files are not recognized as documents.

Each document renders at most four D2 fences. Each fence is limited to 4,096 UTF-16 code units, 128 shapes, and 256 connections. After startup, all fences share up to 1.5 seconds. At 2.6 seconds from the start of rendering, Markkind stops waiting for D2 and shows the source for unfinished diagrams. Both palettes are generated together. Wide diagrams keep their natural size and scroll horizontally.

## Maps

GeoJSON and TopoJSON display a fitted equirectangular WGS84 longitude/latitude overview. They support bounded point, line, polygon, Multi, and collection geometries. There are no basemaps, tiles, dataset downloads, alternate coordinate systems, pan/zoom controls, or distance/area guarantees. Elevation is ignored. Antimeridian crossings must be split first. Invalid topology is not repaired.

Both formats share eight maps per document, 32,768 UTF-16 code units per fence, 131,072 total source units, 64 features per map, 128 geometry objects, four collection levels, 256 primitive parts, 2,048 positions, 512 positions per line/polygon, and 16 rings per polygon. Labels are bounded text; original data remains available.

TopoJSON uses `topojson-client@3.1.0` only after validation. Every repeated arc consumes expanded-work budget. Negative references, transforms, joins, and expanded data are range-checked. Stored arcs are limited to 256, references to 2,048, and conversion output to 262,144 characters. Null geometry and disconnected or unclosed joins retain source.

## ASCII STL

The local solid overview accepts one printable-ASCII `solid` block. Binary STL, multiple solids, Unicode names, textures, includes, shaders, and downloaded models are unsupported. It is not CAD, a manifold validator, or a printing/export feature. STL supplies no units.

Native controls rotate, change elevation, zoom from 50% to 200%, and reset. The software rasterizer requires no WebGL. Limits include four meshes, 512 facets per mesh, 1,024 facets per document, and finite coordinates within ±1,000,000. Degenerate or collapsed triangles retain source. An edge-on planar mesh can disappear until rotated.

Each view worker has a fixed 640×400 depth buffer, an 8,000,000 candidate-pixel budget, and a one-second deadline. Latest-only workers are terminated on replacement or close. Palette changes recolor the existing raster. Worker cancellation does not interrupt native canvas compositing.

## Network and output

Only exact approved PNG resources can be fetched. Redirects and credentialed asset retrieval are unsupported. Direct preview does not own a resource broker. Browser site/file permissions are not document-image approvals.

Printing, exports, editing, full Markdown-profile conformance, diagram engines other than Mermaid and D2, and custom diagram fit/zoom settings are not implemented.
