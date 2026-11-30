// Original synthetic inputs. The label is the expected decision for a displayed response.
import { readFileSync } from 'node:fs';
const sample = name => readFileSync(new URL(`./recognition/${name}`, import.meta.url), 'utf8');
export const corpus = [
  { name: 'README', mime: 'text/plain', text: sample('README'), label: 'markdown' },
  { name: 'checklist.txt', mime: 'text/plain', text: '## Packing list\n\n- Notebook\n- Pencil\n', label: 'markdown' },
  { name: 'field.tripnote', mime: 'text/plain', text: '# Departure\n\nRead the [field guide](guide.txt) first.\n', label: 'markdown' },
  { name: 'declared', mime: 'text/markdown', text: 'Prose with no markup.', label: 'markdown' },
  { name: 'details.txt', mime: 'text/plain', text: '<details>\n<summary>Notes</summary>\n\n# Observations\n\n- One gull\n\n</details>\n\n```html\n<!doctype html>\n```\n', label: 'markdown' },
  { name: 'letter.txt', mime: 'text/plain', text: sample('letter.txt'), label: 'ambiguous' },
  { name: 'events.log', mime: 'text/plain', text: '09:01 INFO [worker] opened #4\n09:02 WARN [worker] retrying #4\n', label: 'ambiguous' },
  { name: 'backup.py', mime: 'text/plain', text: '# Back up notes\nfrom pathlib import Path\nprint(Path.cwd())\n', label: 'ambiguous' },
  { name: 'login.md', mime: 'text/html', text: '# Sign in\n\n- Username\n- Password', label: 'blocked' },
  { name: 'page.md', mime: 'text/plain', text: '<!doctype html><html><title>Sign in</title><form>Password</form></html>', label: 'blocked' },
  { name: 'pixels.md', mime: 'text/plain', text: '# Image\n\n- one\u0000\u0001', label: 'blocked' },
  { name: 'archive.md', mime: 'application/zip', text: 'PK\u0005\u0006' + '\u0000'.repeat(18), label: 'blocked' }, // Empty ZIP.
  { name: 'large.md', mime: 'text/markdown', text: '# Too long\n' + 'x'.repeat(1024 * 1024), label: 'blocked' },
];
