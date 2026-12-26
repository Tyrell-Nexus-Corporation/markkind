# Build and test Markkind

## Build the candidate

The reference build uses Linux x86-64, Node **26.13.1**, npm **12.2.3**, and the exact `package-lock.json`. Install Node from [nodejs.org](https://nodejs.org/en/download). No browser, Python, native helper, account, secret, or image converter is needed to build the packages. Icon PNGs are source inputs.

Run from the source root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build:release
```

The output is `dist/chrome`, `dist/firefox`, `dist/markkind-chrome.zip`, and `dist/markkind-firefox.xpi`. The manifest is at each archive's root. The XPI is unsigned. `dist/chrome-identity.json` and `dist/firefox-identity.json` record the archive SHA-256 and every member's SHA-256. New builds replace only build output. Do not put hand-maintained files in `dist/`.

`npm run build` retains the separately labeled development identity. Release builds use the numeric version in `package.json`; the local candidate's Firefox identity is `markkind@tyrellnexus.com`. Chrome's unpacked ID depends on the installation path and is not a reserved store ID.

Dependencies are fetched through npm with locked integrity hashes. After priming npm's cache, `npm ci --ignore-scripts --offline --no-audit --no-fund` builds without network access. The patch loaders check complete upstream hashes and exact replacement counts, then apply the documented corrections in memory. They do not rewrite installed dependency files. A changed input fails the build rather than silently patching a different engine.

For a reproducibility check, copy only the source inputs into a second clean directory, install the same lockfile there, and run `npm run build:release`. Compare both archives and identity JSON files byte-for-byte. Fixed archive timestamps and sorted members are part of the build. Do not compare a development archive to a release archive.

Mozilla's default reviewer environment may differ. Supply this Node version, npm version, OS, source ZIP, lockfile, and these exact commands with any future source submission. Signing adds store-controlled bytes that are not present in the unsigned candidate.

## Test prerequisites

Unit and rendering checks use Google Chrome, ImageMagick, Tesseract with English data, and Python 3.10+. Installed tests use `/usr/bin/google-chrome-stable` and `/usr/bin/firefox`, plus Xvfb, xauth, xdotool, xdpyinfo, xprop, and `dbus-run-session`. Native corpus tests need `cmark` 0.31.2 and `cmark-gfm` 0.29.0.gfm.13. Selenium Manager supplies geckodriver if not cached. HTTPS image fixtures also require OpenSSL 3 and NSS `certutil`. The harness trusts a temporary loopback issuer only in disposable browser stores. It never uses a personal browser profile.

On Arch Linux, the display tools come from `xorg-server-xvfb`, `xorg-xauth`, `xdotool`, `xorg-xdpyinfo`, and `xorg-xprop`. Browser binaries and OCR tools must be installed separately. Run display suites **serially**, because independent Xvfb allocation can collide.

## Run checks

```sh
npm run typecheck
npm test
npm run test:markdown-spec
npm run build:release
npm run test:browsers
npm run test:browsers -- --engines
npm run test:browsers -- --preview
npm run test:browsers -- --web-preview
npm run test:browsers -- --update
npm run test:browsers -- --public
npm run test:browsers -- --visual
npm run test:browsers -- --visual r2
npm run test:browsers -- --visual r1
npm run test:browsers -- --visual reader
npm run test:browsers -- --visual public
npm run test:browsers -- --visual d2
npm run test:browsers -- --visual mermaid-qualification
```

The two public checks contact the public Marked README over HTTPS. Other installed checks use synthetic local fixtures and disposable profiles. `--update` verifies a synthetic `0.0.9` manifest upgraded to the exact `0.1.0` local candidate. It checks browser-local stored preferences, the absence of restored source/resource lists, exact loaded bytes, and fresh reading. Badge-region OCR from whole-display captures distinguishes the old and new versions. This is not an exhaustive forensic storage audit. It does not prove a signed store update or migration from a previously released product.

Run the feature regressions on those same packages:

```sh
for suite in r5d-geojson r5d-topojson r5e-ascii-stl r5c-syntax-highlighting r5c-table-of-contents r5b-heading-anchors r5c-front-matter; do
  npm run test:browsers -- --visual "$suite" || exit
 done
```

Reports and whole-display PNGs are retained in `test-results/`, including failed runs. Assertions decide visible behavior in code, alongside DOM, source, request-log, and mutation checks. Captures are not human review or accessibility certification.

`MERMAID_QUALIFICATION_SCOPE` and `MERMAID_QUALIFICATION_MATCH` select diagnostic subsets. Unset both for complete qualification. `test:marked-spec` and `test:dom-engine` preserve known-failing upstream/unused-engine diagnostics and are not release acceptance commands.

## CI status

GitHub Actions runs strict typechecks, release builds and dependency auditing, plus Opengrep. The workflows use read-only repository access and no publication credentials. See the [Actions page](https://github.com/Tyrell-Nexus-Corporation/markkind/actions) for results on a specific commit. These hosted checks do not replace the installed Chrome and Firefox release matrix; unit and display checks require the native prerequisites above.
