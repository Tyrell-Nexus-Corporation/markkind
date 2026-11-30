# Release and recovery

GitHub developer previews and marketplace releases are separate channels. An unsigned GitHub preview does not imply Mozilla signing, marketplace approval, or automatic updates.

## Prepare a release

1. Freeze the source, lockfile, patch definitions, icons, and build tools. Keep the last known-good source and package identities.
2. Build both browser packages with `npm run build:release`. Inspect permissions, CSP, identities, archive members, and bundled notices.
3. Run the checks in [BUILDING.md](../BUILDING.md) on those exact archives. Include full Mermaid qualification, direct preview, resource prompts and revocation, offline math/maps/STL, and local version-update checks. Retain failed runs separately.
4. Rebuild from a clean source directory and locked dependency installation. Compare both archives and identities byte-for-byte.
5. Prepare matching source, licenses, patch availability, privacy disclosure, screenshots, accurate browser support, and release notes. Check current official store policies.
6. Obtain separate publication authorization. Establish and verify a private security-reporting route and the required TNC-controlled accounts. Human operators handle developer agreements, fees, and legal certifications.
7. After authorized submission, track Chrome and Firefox independently. Uploaded, reviewed, signed, published, and publicly installable are different states. Verify public installation and update behavior before calling the public release complete.

The first developer preview is tagged `v0.1.0-rc.1`; its browser manifests use the numeric version `0.1.0`. No stable `v0.1.0` release or store listing is implied. A prerelease tag does not change package bytes or create a signed Firefox installation.

## Dependency and security updates

Review advisories against the lockfile and the modules actually bundled. Keep dependency versions exact. Reproduce applicable findings with synthetic inputs; do not upgrade solely because a newer tag exists. Record which patches can be removed and prove the replacement behavior with the same controls. Keep security fixes narrow and require independent review for changed authority or isolation.

Run `npm audit --json`, strict typechecks, focused regressions, package tests, and clean rebuild checks. Changes to Mermaid, its patches, or shared presentation require the complete family/safe-syntax matrix and relevant lifecycle checks. A remote engine or weaker CSP is not an acceptable compatibility workaround.

## Recover from a bad release

For a local candidate, reinstall a retained known-good package in a disposable profile and recheck settings and source authority. Development and release identities are different; switching between them is not a migration test. Never silently clear a user's profile.

For a store release, do not assume a lower numeric version will update installed users. Build a recovery version higher than the highest published version, using the known-good source and a compatible settings schema. Test it locally before submission. Chrome's documented rollback republishes the previous version under a new, higher version number; repeated rollbacks can alternate the same two versions. Firefox recovery still requires Mozilla signing and the applicable review/update process.

If the first release fails, there is no previous public store version to roll back to. Use a higher-version corrected release or pause distribution. Preserve the failing artifacts and report the affected versions without leaking user documents.

Recheck the dashboard and public installed version after any future authorized recovery. Never promise immediate propagation to every browser.

References: [Chrome rollback](https://developer.chrome.com/docs/webstore/rollback), [Firefox signing and distribution](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
