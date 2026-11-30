# Markkind

Markdown, clearly.

Markkind reads local Markdown files and raw web documents in Chrome and Firefox. Math, diagrams, code colors, maps, and ASCII STL render in your browser, without an account or rendering service. The complete reader is free and open source under Apache-2.0, founded by Tyrell Nexus Corporation.

**Developer preview: [v0.1.0-rc.1](https://github.com/Tyrell-Nexus-Corporation/markkind/releases/tag/v0.1.0-rc.1).** This is not a Chrome Web Store or Firefox AMO release. The packages were verified on Linux with Chrome 158 and Firefox 160. Other platforms, older browsers, Firefox ESR, and signed store installation are not qualified. See [compatibility](docs/compatibility.md), [privacy](PRIVACY.md), and [build instructions](BUILDING.md).

## Install the Chrome preview

1. Download **`markkind-chrome.zip`** from the [preview release](https://github.com/Tyrell-Nexus-Corporation/markkind/releases/tag/v0.1.0-rc.1) and extract it into a folder you will keep.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json`.

No Node.js or build tools are needed for the downloaded package. This is a manual developer-mode installation, not a signed store installation. Updates are manual: replace the extracted files with a newer preview and reload the extension. Organization-managed browsers may prohibit developer-mode extensions.

## Test in Firefox temporarily

Download **`markkind-firefox.xpi`** from the same release. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the XPI.

**This is for development/testing only and lasts until Firefox restarts.** Normal persistent installation requires Mozilla signing, even for a GitHub-hosted download. Do not disable signature checks. Signing and marketplace publication remain pending, including resolution of Mozilla's policy on prerelease and modified third-party libraries.

To build either package yourself, see [BUILDING.md](BUILDING.md). Release assets include SHA-256 checksums and the corresponding source.

## Enable local-file access

For local URLs, enable the browser's separate file-access switch. In Chrome, open the extension's details and turn on **Allow access to file URLs**. In Firefox, open `about:addons`, select Markkind, then **Permissions and data** → **Access local files on your computer**.

## Read your first document

1. Open a local text file in a browser tab. Recognized Markdown previews at its original URL. **Show raw file** restores the text. The filename need not end in `.md`.
2. For a raw web document, press **Alt+Shift+M** to preview the current tab once. On GitHub, open **Raw** first, not the repository page.
3. If a site's security policy prevents direct preview, click Markkind's **!** toolbar icon and choose **Open this document in the separate reader**. **Alt+Shift+K** also opens that reader. Pin the toolbar icon for easier access.
4. If the browser downloads the document, use **Open file** in the reader and select the downloaded file. This reads one UTF-8 snapshot, not a folder or live file handle.

Ambiguous text stays in the native browser view until you use **View as Markdown**. HTML pages are not treated as raw Markdown. Browser shortcuts can be remapped if another application uses them.

## Reading controls

Choose **Light** or **Dark**. **Colors** changes background, text, and links for the current palette. **Reset to defaults** resets that palette. Settings stay in this browser profile and do not sync.

**Table of contents** follows the presented headings. Tab and Enter navigate it, Escape closes it, and the selected heading receives focus. **Raw source** retains the acquired text, including its BOM and line endings.

The default **GitHub-style (partial)** profile adds tables, task lists, autolinks, strikethrough, footnotes, alerts, math, Mermaid, maps, and meshes. **CommonMark (partial)** leaves those extensions as ordinary Markdown or code. **Technical (partial)** adds bounded YAML front matter, colon admonitions, and definition lists. Code highlighting works in every profile.

Local URL reads check for changes while visible. **Pause live reload** stops checks. A selected passage holds a new presentation until **Update available. Show latest**. Render failures pause automatic retries; **Refresh** can recover. Web refresh recaptures the bound source tab. After navigating or reloading that tab, use Markkind's action again. Snapshot files require reselection.

## Images and links require a choice

Every document image starts blocked, including sibling and same-origin images. In **Resources**, approve one exact PNG or choose **Keep blocked**. Browser host permission and the document's image approval are separate. Network image reads omit credentials and referrers and reject redirects. The chosen server still sees the requested URL and network connection. **Revoke all resources** removes image bytes and approvals for the document. **Close document** clears document authority.

External document links show their resolved destination before **Open link in a new tab**. Heading links stay inside the document.

**Web preview settings** can change the toolbar action for an exact origin or all HTTP(S) sites. Both start off. All-sites mode requests broad access, including signed-in sites, but still waits for your action on every web document. These settings do not approve images. Turning all-sites mode off removes its broad grant. Removing one site rule does not remove browser access shared with image resources. You can also revoke access in the browser's extension settings.

## Limits

Profiles are intentionally partial, not full CommonMark or GitHub parity. Mermaid uses a pinned prerelease with documented local corrections and a bounded syntax contract, not arbitrary Mermaid configurations or plugins. Unsupported or excessive input stays visible as source with a diagnostic. Wide diagrams scroll instead of shrinking their labels.

No printing, export, editing, remote rendering, accounts, telemetry, ads, or paid features are included. External images are PNG-only. GeoJSON and TopoJSON are coordinate overviews without basemaps. ASCII STL is a small software-rendered solid overview, not CAD. Read [format limits](docs/compatibility.md) before depending on a particular syntax.

## Source and maintenance

- [Build and test](BUILDING.md)
- [Architecture and trust boundaries](docs/architecture.md)
- [Mermaid corrections and source availability](docs/mermaid-xy-patch.md)
- [Security reporting](SECURITY.md)
- [Contributing and AI disclosure](CONTRIBUTING.md)
- [Report a bug](https://github.com/Tyrell-Nexus-Corporation/markkind/issues/new/choose) using a small synthetic document, not private source files
- [Changelog](CHANGELOG.md)
- [Release and recovery procedure](docs/releases.md)

Dependencies retain their own licenses. Each package includes `LICENSE` and `THIRD-PARTY-NOTICES.txt`. AI-assisted development does not send reader documents to an AI service.
