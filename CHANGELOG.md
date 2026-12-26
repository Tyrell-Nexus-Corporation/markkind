# Changelog

## Unreleased

### Added

- The **Technical** profile renders static `d2` code fences in both reading views. The bundled D2 0.5.0 engine runs offline, produces a light and a dark image, and keeps the source in a disclosure. Imports, icons, links, animation, multiple boards, authored configuration, and anything over the limits keep the source visible. GitHub-style and CommonMark still show the code. D2 is not in the `v0.1.0-rc.1` packages.
- A `CITATION.cff` for the developer preview. It records Will Bohn as author and Tyrell Nexus Corporation as publisher. GitHub's "Cite this repository" box shows the author only, because it does not print a publisher for software.

### Changed

- The local rendering candidate bundles released Mermaid 13.0.0, ELK, and D2 inputs without vendor patches. Markkind adapts Gantt weekday includes, Kanban labels, block spans, and XY bar ranges while retaining the original source. Rendering parity with the preview is not yet verified.
- Remote PNGs require HTTPS. Before approval, the reader shows the exact URL and explains that the server sees the query and your network address, but receives no cookies or referrer.
- D2 runs as WebAssembly, so the isolated renderer's content security policy now includes `'wasm-unsafe-eval'`. JavaScript `eval`, network access, and extension APIs stay blocked in the renderer and its workers.
- Each browser package grows from about 2.1 MB to 7.0 MB, because the D2 engine ships inside it.
- GitHub Actions now runs the unit and rendering tests on every pull request.

### Fixed

- Slow D2 startup no longer consumes the diagram work limit. If startup or layout stalls, unfinished diagrams show their source so the rest of the document can render. They say that D2 did not finish, not that the diagram is invalid.
- Update the test-only `parse5` dependency to 8.1.1 (GHSA-wp8c-jm64-5g84, denial of service). It is not part of the browser packages.

## 0.1.0-rc.1 — developer preview

### Added

- Local files and raw web documents in direct preview or a separate reader, with explicit source and resource access.
- Light and Dark palettes, custom colors, raw source, heading destinations, keyboard table of contents, and selection-aware local reload.
- Three partial Markdown profiles, bundled syntax highlighting, TeX-to-MathML, bounded first-party Mermaid family support, GeoJSON, TopoJSON, and ASCII STL.
- Release-labeled browser packages, manifest icons, exact archive identities, reproducible build instructions, and local install/update verification.

### Changed

- Replace the Semgrep CI scan with Opengrep 2.1.0, pinned by release and checksum. Rules, pull-request baseline and failure behaviour are unchanged.
- Release packaging uses fresh output directories, so stale development files cannot enter an archive.
- Release manifests target Chrome 158 and Firefox 160 or newer. Compatibility evidence remains limited to the tested desktop versions and platform.

### Fixed

- Update DOMPurify to 3.5.1 (GHSA-hrxw-jjj6-2g2j, a `SAFE_FOR_TEMPLATES` bypass) and minimatch to 11.0.12 (GHSA-3924-r96c-gp9w). `npm audit` reports no known vulnerabilities.
- Reader diagnostics now describe the implemented diagram families and highlighting rather than the earlier alpha subset.
- Two OCR regression fixtures resolve correctly from source directories containing spaces.

This preview provides manual Chrome installation and temporary Firefox testing. Marketplace listings and Mozilla signing remain pending. The browser manifests use numeric version `0.1.0`.
