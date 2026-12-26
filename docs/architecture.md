# Architecture and trust boundaries

Markkind builds two Manifest V3 packages from one TypeScript source tree and lockfile. Chrome uses a background service worker; Firefox uses a background script. The packaged content pipeline is shared.

```mermaid
flowchart LR
  User[User action and browser permissions] --> Controller[Trusted reader controller]
  Tab[Authorized raw source tab or selected file] --> Controller
  Controller --> Frame[Opaque renderer frame]
  Frame --> Worker[Terminable bundled document worker]
  Worker --> Engine[Nested D2 WebAssembly worker]
  Engine --> Worker
  Worker --> Boundary[Bounded result validation]
  Boundary --> Frame
  Controller --> Resource[Exact approved resource broker]
  Resource --> Frame
```

## Source authority

`src/reader.ts` owns acquired source identity and document grants. `src/background.ts` captures transient action identity, never ongoing document state. `src/local-reader.ts` transports already-approved bytes. Recognition never grants access. A file-picker snapshot is not a live URL handle.

`src/file-tab.ts` previews an already displayed snapshot without fetching resources. Web rules change the toolbar action, not the requirement for a new action on each document. Site/file access and exact image consent remain separate. `navigationURL` allows HTTP tabs and links. `resourceURL` restricts resolved image references to HTTPS or eligible local files before approval and again before use.

## Rendering

`src/renderer.ts` runs inside an opaque sandboxed frame. `src/worker.ts` performs bounded parsing and optional engine work in a terminable blob worker. Worker results carry job identity and are validated before presentation. Selection-held results do not replace the current document or outline until applied. Closing or replacing work disposes workers and URLs.

Markdown and engine output are untrusted. Sanitized HTML has no document privileges. Math uses a separate native MathML allowlist. Mermaid, D2, and geographic SVG become inert data-URL images after validation, never inline SVG. STL uses bounded software rasterization in disposable view workers. No document-selected code, package, font, remote plugin, shader, or loader enters these paths.

`src/d2.ts` runs the bundled D2 engine for Technical fences only. D2 starts its own WebAssembly worker inside the document worker, so the renderer's policy allows `'wasm-unsafe-eval'`. That keyword permits compiling WebAssembly. It does not permit JavaScript `eval`, and `connect-src 'none'` still applies to the nested worker. The engine receives one source string and has no file, import, or network access. `src/d2-svg.ts` drops D2's styles, fonts, and masks, turns arrow markers into plain polygons, and passes the result through the same `src/svg.ts` allowlist as other diagrams.

The reader and preview start a 2.6-second timer with each render job, before dispatch and any profile-change permission check. When it fires, they tell the document worker to finish with the diagrams it has. That leaves 400 ms for fallback before the three-second document deadline. The timer sends a message, not a clock reading, because a page and a new worker can disagree about the time after a computer sleeps. The worker requests the engine version to wait for startup before sending source. The batch then gets up to 1.5 seconds for compilation and both palettes. D2 disposal waits for startup, so fallback does not await disposal. The renderer terminates the document worker after presentation.

Chrome lets a busy nested worker run for about two seconds after it is told to stop. Firefox stops it at once. Cancelling a document during D2 layout can therefore leave one background thread busy for those two seconds in Chrome. Its result has no route back to the document.

`src/table-of-contents.ts` reads only already presented headings and their IDs. It owns no source grants or privileged navigation. Highlighting accepts only fixed span classes with exact original code text. Theme changes reuse existing results rather than starting engine jobs.

## Builds

`scripts/build.mjs` bundles the fixed worker graph, derives runtime notices from bundle inputs, and writes sorted archives with fixed timestamps. Each browser is built in a fresh temporary directory before its output directory is replaced. Release identity affects manifests, icons, notices, and the reader version badge, not runtime authority.

`src/worker.ts` loads ELK before installing the document message handler. `src/diagram-source.ts` adapts rendering inputs without changing the source disclosure. `src/xy-bars.ts` aligns one-sided bars with the nearest labelled tick before SVG validation. `src/d2-client.ts` sends the bundled Brotli-compressed WebAssembly to D2's published worker entry, bundled as a classic script for opaque frames. Neither worker loads vendor code from the network.

The full installed tests exercise actual Chrome and Firefox with disposable profiles. Full-display captures include browser chrome and native prompts. A successful unit test or webpage rendering is not proof of packaged behavior.
