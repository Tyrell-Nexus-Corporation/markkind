# Architecture and trust boundaries

Markkind builds two Manifest V3 packages from one TypeScript source tree and lockfile. Chrome uses a background service worker; Firefox uses a background script. The packaged content pipeline is shared.

```mermaid
flowchart LR
  User[User action and browser permissions] --> Controller[Trusted reader controller]
  Tab[Authorized raw source tab or selected file] --> Controller
  Controller --> Frame[Opaque renderer frame]
  Frame --> Worker[Terminable bundled document worker]
  Worker --> Boundary[Bounded result validation]
  Boundary --> Frame
  Controller --> Resource[Exact approved resource broker]
  Resource --> Frame
```

## Source authority

`src/reader.ts` owns acquired source identity and document grants. `src/background.ts` captures transient action identity, never ongoing document state. `src/local-reader.ts` transports already-approved bytes. Recognition never grants access. A file-picker snapshot is not a live URL handle.

`src/file-tab.ts` previews an already displayed snapshot without fetching resources. Web rules change the toolbar action, not the requirement for a new action on each document. Site/file access and exact image consent remain separate.

## Rendering

`src/renderer.ts` runs inside an opaque sandboxed frame. `src/worker.ts` performs bounded parsing and optional engine work in a terminable blob worker. Worker results carry job identity and are validated before presentation. Selection-held results do not replace the current document or outline until applied. Closing or replacing work disposes workers and URLs.

Markdown and engine output are untrusted. Sanitized HTML has no document privileges. Math uses a separate native MathML allowlist. Mermaid and geographic SVG become inert data-URL images after validation, never inline SVG. STL uses bounded software rasterization in disposable view workers. No document-selected code, package, font, remote plugin, shader, or loader enters these paths.

`src/table-of-contents.ts` reads only already presented headings and their IDs. It owns no source grants or privileged navigation. Highlighting accepts only fixed span classes with exact original code text. Theme changes reuse existing results rather than starting engine jobs.

## Builds

`scripts/build.mjs` bundles the fixed worker graph, applies hash-pinned in-memory corrections, derives runtime notices from bundle inputs, and writes sorted archives with fixed timestamps. Each browser is built in a fresh temporary directory before its output directory is replaced. Release identity affects manifests, icons, notices, and the reader version badge, not runtime authority.

The full installed tests exercise actual Chrome and Firefox with disposable profiles. Full-display captures include browser chrome and native prompts. A successful unit test or webpage rendering is not proof of packaged behavior.
