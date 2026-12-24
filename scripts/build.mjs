// Build both browser packages from one lockfile in fresh, build-owned directories.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, mkdtemp, readdir, copyFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { mermaidPatches, compatibilityFixes } from './mermaid-compat-patch.mjs';
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--release')) throw new Error('Usage: node scripts/build.mjs [--release]');
const release = args[0] === '--release';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Use a three-part numeric package version');
await mkdir('dist', { recursive: true });
// Chrome rejects module blob workers from opaque origins. The embedded worker
// has no imports and only exports its already-installed message handler.
const d2Classic = {
  sha256: '5dff9284cf00c03eae9d86853e7c7ac454dc31b380bcadcf09221877437c1cba',
  replacements: [['new Worker(w,{type:"module"})', 'new Worker(w)'], ['export{bw as setupMessageHandler};', '']]
};
const d2Plugin = { name: 'd2-classic-worker', setup(plugin) {
  plugin.onLoad({filter: /@d2lang\/d2\/dist\/browser\/index\.js$/}, async ({path}) => {
    let contents = await readFile(path, 'utf8');
    if (createHash('sha256').update(contents).digest('hex') !== d2Classic.sha256) throw new Error('Unexpected D2 browser bundle');
    for (const [before, after] of d2Classic.replacements) {
      if (contents.split(before).length !== 2) throw new Error('Unexpected D2 worker entry');
      contents = contents.replace(before, after);
    }
    return { contents, loader: 'js' };
  });
} };
const worker = await build({ entryPoints: ['src/worker.ts'], bundle: true, write: false, format: 'iife', target: 'es2022', metafile: true, plugins: [...mermaidPatches, d2Plugin] });
const stlWorker = await build({ entryPoints: ['src/stl-worker.ts'], bundle: true, write: false, format: 'iife', target: 'es2022' });
// Only the directly linked TeX conversion modules belong in the worker, never loaders or browser UI.
if (Object.keys(worker.metafile.inputs).some(path => /node_modules\/(?:speech-rule-engine|mj-context-menu|mhchemparser|@mathjax\/mathjax-newcm-font)\//.test(path) || /@mathjax\/src\/mjs\/(?:components\/(?!version\.js$)|output\/|a11y\/|ui\/)/.test(path))) throw new Error('Unexpected math runtime bundled');
const runtimePackages = new Set(['dompurify']);
if (!worker.metafile.inputs['node_modules/@d2lang/d2/dist/browser/index.js']) throw new Error('Expected the self-contained D2 browser build');
const direct = pkg.dependencies;
for (const input of Object.keys(worker.metafile.inputs)) {
  const name = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  if (name) runtimePackages.add(name);
  if (name?.startsWith('@mermaid-js/diagram-') && !Object.hasOwn(direct, name)) throw new Error('Unapproved Mermaid plugin bundled');
  if (/node_modules\/mermaid\/dist\/(?:index|generated\/registry\.gen)\.js$/.test(input)) throw new Error('Use the fixed Mermaid slim registry');
  if (/node_modules\/highlight\.js\/(?:es|lib)\/(?:index|common)\.js$/.test(input)) throw new Error('Use only explicitly bundled highlight grammars');
}
for (const browser of ['chrome', 'firefox']) {
  const out = await mkdtemp(`dist/.${browser}-build-`);
  try {
  const pages = await build({ entryPoints: ['src/reader.ts', 'src/renderer.ts', 'src/background.ts', 'src/file-tab.ts', 'src/fallback.ts'], bundle: true, outdir: out, format: 'iife', target: 'es2022', metafile: true, loader: { '.css': 'text', '.html':'text' }, plugins: [{ name: 'packaged-worker', setup(plugin) {
    plugin.onResolve({ filter: /\?worker$/ }, args => ({ path: args.path, namespace: 'worker-text' }));
    plugin.onLoad({ filter: /.*/, namespace: 'worker-text' }, args => {
      const bundle = args.path === './worker.ts?worker' ? worker : args.path === './stl-worker.ts?worker' ? stlWorker : undefined;
      if (!bundle) throw new Error('Unknown bundled worker');
      return { contents: `export default ${JSON.stringify(bundle.outputFiles[0].text)}`, loader: 'js' };
    });
  } }] });
  for (const name of ['reader.html', 'reader.css', 'renderer.html', 'theme-controls.css', 'fallback.html', 'fallback.css']) await copyFile(`src/${name}`, `${out}/${name}`);
  for (const input of Object.keys(pages.metafile.inputs)) {
    const name = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (name) runtimePackages.add(name);
  }
  const manifest = {
    manifest_version: 3, name: 'Markkind (local development)', version: '0.0.1',
    description: 'Local Markdown reader alpha. Partial syntax support, no remote rendering.',
    permissions: ['scripting', 'activeTab', 'storage'],
    host_permissions: ['file:///*'],
    content_scripts: [{ matches: ['file:///*'], js: ['file-tab.js'], run_at: 'document_end' }],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'View as Markdown' },
    commands: {
      'preview-once': { suggested_key: { default: 'Alt+Shift+M' }, description: 'Preview this tab once' },
      'open-reader': { suggested_key: { default: 'Alt+Shift+K' }, description: 'Open in separate Markkind reader' }
    },
    background: browser === 'chrome' ? { service_worker: 'background.js' } : { scripts: ['background.js'] },
    content_security_policy: { extension_pages: "default-src 'self'; script-src 'self'; object-src 'none'; connect-src 'self' file: https: http:; frame-src 'self'; img-src 'none'; style-src 'self'; base-uri 'none'" },
    web_accessible_resources: [{ resources: ['renderer.html', 'renderer.js'], matches: ['<all_urls>'] }]
  };
  if (release) {
    Object.assign(manifest, { name: 'Markkind', version: pkg.version,
      description: 'Read Markdown, math and diagrams locally. No account, telemetry or remote rendering.' });
    manifest.icons = Object.fromEntries([16, 32, 48, 96, 128].map(size => [size, `icon-${size}.png`]));
    manifest.action.default_icon = { 16: 'icon-16.png', 32: 'icon-32.png' };
    for (const icon of Object.values(manifest.icons)) await copyFile(`assets/${icon}`, `${out}/${icon}`);
    const reader = await readFile(`${out}/reader.html`, 'utf8');
    if (reader.split('>Local alpha</span>').length !== 2) throw new Error('Missing unique development label');
    await writeFile(`${out}/reader.html`, reader.replace('>Local alpha</span>', `>${pkg.version}</span>`));
  }
  if (browser === 'chrome') {
    if (release) manifest.minimum_chrome_version = '158';
    manifest.sandbox = { pages: ['renderer.html'] };
    manifest.content_security_policy.sandbox = "sandbox allow-scripts; default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; img-src data:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'";
  } else {
    manifest.browser_specific_settings = { gecko: { id: release ? 'markkind@tyrellnexus.com' : 'feasibility@markkind.local', strict_min_version: release ? '160.0' : '153.0', data_collection_permissions: { required: ['none'] } } };
  }
  await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  let notices = 'Markkind local reader alpha. Apache-2.0.\nBundled third-party notices follow.\nLocal modifications: XY bar zero baselines and zero-inclusive automatic bar ranges; flowchart adjacent edge IDs and independent link markers; Gantt weekday includes; elkjs CommonJS export selection in bundled workers; Kanban closing delimiters; block spans beside edges; bounded Venn and Wardley label separation; Agentflow heading clearance and title gutters; Event Modeling relations painted below existing frames; bounded Sequence label backings and two-tone foregrounds over authored backgrounds. Exact versions, input hashes and changes: scripts/mermaid-xy-patch.mjs and scripts/mermaid-compat-patch.mjs.\n';
  const elkFix = compatibilityFixes.find(fix => fix.path === 'elkjs/lib/elk-worker.min.js');
  if (release) notices = notices.replace('Markkind local reader alpha.', `Markkind ${pkg.version}.`);
  if (!elkFix) throw new Error('Missing ELK source modification notice');
  notices += '\n=== elkjs source and local modification (EPL-2.0) ===\nThe elkjs source, including this local modification, is made available under EPL-2.0.\nUpstream source: https://github.com/kieler/elkjs/tree/0.12.0\nThe complete local source modification follows. After checking the original file SHA-256, replace before with after exactly once.\n' + JSON.stringify(elkFix, null, 2) + '\n';
  notices += '\n=== @d2lang/d2 0.5.0 (MPL-2.0) ===\nSource and build instructions: https://github.com/d2lang/d2/tree/1e591cbba86e251ab8d4c9f40f316955e31ae2b8/d2js/js\n';
  notices += 'Local modification under MPL-2.0: use a classic embedded worker. In @d2lang/d2@0.5.0 dist/browser/index.js replace each pair once, first string with second.\n' + JSON.stringify(d2Classic, null, 2) + '\n';
  for (const dep of [...runtimePackages].sort()) {
    const names = await readdir(`node_modules/${dep}`);
    const licenses = names.filter(n => /^(license|notice|third[-_ ]party)/i.test(n));
    if (!licenses.length) throw new Error(`Missing dependency notice for ${dep}`);
    for (const name of licenses.sort()) notices += `\n=== ${dep}/${name} ===\n` + await readFile(`node_modules/${dep}/${name}`, 'utf8');
  }
  await writeFile(`${out}/THIRD-PARTY-NOTICES.txt`, notices);
  await copyFile('LICENSE', `${out}/LICENSE`);
  const zip = new JSZip();
  const hashes = {};
  for (const name of (await readdir(out)).sort()) {
    const bytes = await readFile(`${out}/${name}`);
    hashes[name] = createHash('sha256').update(bytes).digest('hex');
    zip.file(name, bytes, { date: new Date('2026-01-01T00:00:00Z') });
  }
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const archive = `dist/markkind-${browser}.${browser === 'firefox' ? 'xpi' : 'zip'}`;
  await rm(`dist/${browser}`, { recursive: true, force: true });
  await rename(out, `dist/${browser}`);
  await writeFile(archive, bytes);
  await writeFile(`dist/${browser}-identity.json`, JSON.stringify({ archive, sha256: createHash('sha256').update(bytes).digest('hex'), files: hashes }, null, 2) + '\n');
  console.log(archive, bytes.length, 'bytes');
  } finally { await rm(out, { recursive: true, force: true }); }
}
