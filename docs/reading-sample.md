# One file, two reading views

Open this page as a local file. Change **Theme** and watch the link to [reading tips](#reading-tips), the code block and the diagram below. The words stay put; only the colors change.

| When you want to… | Use this view |
| --- | --- |
| Read a saved draft | Open the `.md` file directly |
| Watch edits or allow a picture | Click the Markkind toolbar icon |

A Markdown fence preserves spacing. For example, this small function computes the area of a circle, $A = \pi r^2$:

```js
const area = radius => Math.PI * radius ** 2;
```

```mermaid
flowchart LR
  File[Markdown file] --> Preview[Same-tab preview]
  File --> Reader[Toolbar reader]
```

## Reading tips

Open **Colors** to change the background, text or links for just the current mode. Follow the contrast readout as you adjust a swatch. **Reset to defaults** restores that mode without touching the other one.

In the toolbar reader, you can keep a passage selected while a file changes. Markkind holds the update until you're ready to read the new version. In the direct preview, reload the tab after saving the file.
