# Contributing to Markkind

Coordinate substantial changes before implementation. Keep fixes focused and include a minimal reproduction or explanation of the user benefit.

## Licensing and provenance

Submit original contributions under Apache-2.0. Contributors retain their copyrights. No DCO sign-off, copyright assignment, or separate contributor agreement is required. Contribute only material you have the right to submit. Preserve dependency licenses and attribution for copied or adapted code and fixtures.

## AI-assisted contributions

AI-assisted code, tests, documentation, issues, and reviews are welcome. Disclose material AI assistance, actual checks performed, and known limitations. Do not claim human review that did not occur or upload confidential information without authorization. The submitter remains accountable for correctness and provenance. AI output is not test evidence. Do not use AI detectors or presumed writing style to judge contributions.

Markkind was developed and verified with AI assistance. Its test evidence does not claim unaided human authorship or human approval.

## Conduct and security

Treat people respectfully. Critique the work rather than the person. Harassment, discrimination, and disclosure of private information are not acceptable. Maintainers may remove abusive content or restrict participation. For private conduct concerns, request a private channel through [TNC contact](https://tyrellnexus.com/#contact) before sending sensitive information.

Follow [SECURITY.md](SECURITY.md) for vulnerabilities. Never post confidential documents in public issues.

## Changes and review

Follow [BUILDING.md](BUILDING.md) and [AGENTS.md](AGENTS.md). Add focused regression tests and update [CHANGELOG.md](CHANGELOG.md) for user-visible or architectural changes. Describe what changed, why it helps, and how it was checked. Use synthetic fixtures.

Permissions, document isolation, network access, privileged messaging, and destructive behavior require focused independent review. Chrome and Firefox are equal release targets. A webpage test or a successful build does not establish installed-extension behavior.

Pull requests run the checks described in [BUILDING.md](BUILDING.md). Hosted CI does not imply store approval or installed-browser qualification. Build both packages from the same source and lockfile, publish matching source and notices, and never call missing compatibility checks complete. Store submission and signing use TNC-controlled publisher accounts.
