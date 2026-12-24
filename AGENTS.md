# Markkind

Read [README.md](README.md), [BUILDING.md](BUILDING.md), [docs/architecture.md](docs/architecture.md), and [CONTRIBUTING.md](CONTRIBUTING.md) before changes. Update [CHANGELOG.md](CHANGELOG.md) for user-visible and architectural changes.

## Commands

- `npm ci --ignore-scripts --no-audit --no-fund`
- `npm run typecheck`
- `npm test`
- `npm run build:release`
- `npm run test:browsers`
- `npm run test:browsers -- --visual mermaid-qualification`

BUILDING.md lists prerequisites and the complete installed release checks. Run independent display suites serially. Keep failed reports and whole-display captures. Tests must exercise exact package hashes with native keys/clicks and code-decided visible assertions, not ask a user to accept a build by hand.

## Invariants

Chrome and Firefox are equal targets. A webpage test does not prove an installed extension. Markdown, HTML, SVG, URLs, metadata, engine source, and engine output are untrusted. Do not weaken CSP, grant policy, cancellation, or bounds to make tests pass.

`src/reader.ts` owns source identity and document grants. `src/background.ts` owns only transient action launch identity. Recognition classifies but never grants access. `src/file-tab.ts` previews an acquired snapshot without a fetch or resource broker.

`src/renderer.ts` runs opaque, with terminable bundled workers. MathML has its own insertion allowlist. SVG is validated then displayed as an inert image, never inline markup. `src/d2.ts` runs D2's WebAssembly in a nested worker for Technical fences only; check changes with `npm run test:browsers -- --visual d2`. STL view workers are latest-only and disposable. Metadata and labels stay text. TOC and pending document changes share one atomic presentation.

Keep the exact pinned engine, registry, and hash-checked corrections unless a specific update is authorized and verified. Runtime notices derive from bundled inputs. Preserve third-party licenses and regression-fixture provenance. No remote executable code, telemetry, accounts, or paid feature gates.

Release preparation is local until publication is explicitly authorized. Do not imply signing, remote CI, repository protections, store review, human review, or legal attestations from local tests.
