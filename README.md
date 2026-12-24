![Markkind: Markdown, clearly. A Markdown file becomes a page with a typeset equation and a flowchart.](docs/assets/social-card.png)

# Markkind

Markkind is a free, open-source **Markdown reader for Chrome and Firefox**. Open a local file or a raw Markdown tab and read math and diagrams offline. It needs no account and no rendering service.

[![Developer preview v0.1.0-rc.1](https://img.shields.io/badge/preview-v0.1.0--rc.1-157568?style=for-the-badge)](https://github.com/Tyrell-Nexus-Corporation/markkind/releases/tag/v0.1.0-rc.1)
[![Apache 2.0 license](https://img.shields.io/badge/license-Apache%202.0-2563a7?style=for-the-badge)](LICENSE)
[![Chrome 158 or newer](https://img.shields.io/badge/Chrome-158%2B-2864ca?style=for-the-badge&logo=googlechrome&logoColor=white)](#install-the-preview)
[![Firefox 160 or newer](https://img.shields.io/badge/Firefox-160%2B-be4818?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](#install-the-preview)

[Install](#install-the-preview) · [Read a document](#read-your-first-document) · [Profiles](#markdown-profiles) · [Privacy](#images-links-and-privacy) · [Limits](#limits) · [Build](BUILDING.md) · [Contribute](#contributing-and-security)

> **Developer preview.** There is no Chrome Web Store or Firefox Add-ons release yet. The [`v0.1.0-rc.1` packages](https://github.com/Tyrell-Nexus-Corporation/markkind/releases/tag/v0.1.0-rc.1) were tested on Linux with Chrome 158 and Firefox 160. Other platforms, older browsers, and Firefox ESR are untested. This page describes that preview. The [changelog](CHANGELOG.md) lists newer work on `main`.

## One file, two reading views

Preview a README in its original tab, or keep the separate reader open beside your editor. When you save a local file, the separate reader updates while it is visible. If you have selected a passage, it waits until you choose **Update available. Show latest**.

| Task | In-tab preview | Separate reader |
| --- | --- | --- |
| Open a raw web document | **Alt+Shift+M** | **Alt+Shift+K** |
| See local edits | Reload the tab | Live reload from a local file URL |
| Return to the source | **Show raw file** | **Raw source** |
| Load a PNG | Images stay blocked | Approve an exact URL under **Resources** |

Both views have light and dark themes, custom colors, syntax highlighting, and a table of contents that works from the keyboard.

## Install the preview

Download the package for your browser from the [preview release](https://github.com/Tyrell-Nexus-Corporation/markkind/releases/tag/v0.1.0-rc.1). You do not need Node.js or any build tools. The release also has SHA-256 checksums and the matching source.

| Browser | Install the extension | Allow local files |
| --- | --- | --- |
| **Chrome** | Extract `markkind-chrome.zip` into a folder you will keep. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select that folder. | Open Markkind's **Details** and turn on **Allow access to file URLs**. |
| **Firefox** | Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `markkind-firefox.xpi`. | Open `about:addons`, select **Markkind**, then **Permissions and data** → **Access local files on your computer**. |

**In Firefox, the preview lasts only until you restart the browser.** A lasting installation needs Mozilla's signature, which is still pending. Do not turn off signature checks.

**In Chrome, updates are manual.** Replace the extracted files with a newer preview and reload the extension. A browser managed by your organization may block developer-mode extensions.

To build the packages yourself, see [BUILDING.md](BUILDING.md).

## Read your first document

**Open a local file.** With file access on, press **Ctrl+O** and pick a Markdown file. It previews at its own address, and the name does not have to end in `.md`. To try a sample, download [docs/reading-sample.md](docs/reading-sample.md) and look for the circle formula and the diagram that branches from **Markdown file**.

**Open a file on GitHub.** Choose **Raw** first, then press **Alt+Shift+M**. If the site blocks the preview, click Markkind's **!** toolbar icon and choose **Open this document in the separate reader**.

**Open a download.** If the browser saves the file instead of showing it, choose **Open file** in the separate reader. This reads one UTF-8 snapshot of up to 1 MiB. Select the file again to see later edits.

Ambiguous text stays in the browser's own view until you choose **View as Markdown**. HTML pages are not treated as Markdown. You can remap both shortcuts in the browser.

## Markdown profiles

Choose **Profile** in either view. Each new document starts in **GitHub-style**. All three profiles are partial, and [compatibility and limits](docs/compatibility.md) lists what each one supports.

| Profile | What you see |
| --- | --- |
| **GitHub-style** | Tables, task lists, strikethrough, autolinks, alerts, footnotes, TeX math, Mermaid diagrams, GeoJSON and TopoJSON maps, and ASCII STL meshes. |
| **CommonMark** | Basic Markdown with highlighted code. Math and diagrams stay as text or code. |
| **Technical** | GitHub-style features plus YAML front matter, definition lists, and colon admonitions. |

Mermaid support covers a tested set of syntax for all 32 first-party diagram families in the pinned `13.0.0-alpha.3` engine, with [documented corrections](docs/mermaid-xy-patch.md). That engine is a prerelease. When a diagram is unsupported or too large, Markkind shows its source and a short explanation.

## Images, links, and privacy

Markkind renders documents in your browser. It collects no telemetry and saves no reading history. [The privacy page](PRIVACY.md) has the details.

- **Images start blocked**, even from the same site. In the separate reader, open **Resources** and approve one exact PNG or choose **Keep blocked**. Markkind requests it without your cookies or a referrer, but the server still sees your network address and the URL.
- **Revoke all resources** removes loaded images and their approvals. **Close document** also drops access to the document.
- **External links** show their full destination before you open them in a new tab.
- **Every web preview needs your action.** **Web preview settings** can make the toolbar button preview in place for one site or for all sites. Both start off, and neither approves images. All-sites mode asks for broad access that includes sites where you are signed in.

## Limits

- Markkind does not print, export, or edit documents.
- Images are PNG only.
- Maps have no basemap, and STL meshes are a simple solid view, not CAD.
- Wide diagrams scroll sideways instead of shrinking their labels.

## Contributing and security

Read [Contributing](CONTRIBUTING.md) for licensing, AI disclosure, and conduct. To report a bug, [open an issue](https://github.com/Tyrell-Nexus-Corporation/markkind/issues/new/choose) with a small made-up document, not a private one. For a suspected vulnerability, follow [Security](SECURITY.md).

[Architecture](docs/architecture.md) · [Build and test](BUILDING.md) · [Release process](docs/releases.md) · [Changelog](CHANGELOG.md)

## License

[Apache-2.0](LICENSE). Markkind was founded by Tyrell Nexus Corporation. Contributors keep their copyrights, and dependencies keep their own licenses. Each package includes `LICENSE` and `THIRD-PARTY-NOTICES.txt`. AI tools helped build Markkind. They never see the documents you read.
