# Security reporting

Do not post vulnerabilities, confidential Markdown, credentials, or exploit details in a public issue.

Use [GitHub's private vulnerability reporting form](https://github.com/Tyrell-Nexus-Corporation/markkind/security/advisories/new). Private vulnerability reporting is enabled for this repository. If you cannot use GitHub, contact [TNC](https://tyrellnexus.com/#contact) to arrange a private channel before sending sensitive details. No response-time guarantee is offered.

A useful initial report identifies the Markkind version, browser version, affected feature, and whether the issue can be demonstrated with a synthetic document. Keep sensitive details for the agreed private channel.

## Maintenance

The `v0.1.0-rc.1` developer preview is the current baseline. There is no stable or store release yet. Maintainers triage dependency advisories against the pinned lockfile and bundled entrypoints, reproduce relevant issues, and retain regression cases. Dependency upgrades and patch changes require new package identities and appropriate installed-browser checks. A version label alone is not evidence of safety.

Markdown, metadata, HTML, SVG, URLs, diagram source, and worker output are untrusted. Report any path that crosses the opaque renderer boundary, bypasses exact resource consent, leaks document data, leaves unbounded work, or materially misrenders supported syntax. The build includes no remote executable code.

See [release and recovery](docs/releases.md) for the maintenance procedure. Automated checks and AI reviews do not replace a security audit or required human review.
