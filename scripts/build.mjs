// Build both browser packages from one lockfile in fresh, build-owned directories.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, mkdtemp, readdir, copyFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants } from 'node:zlib';
import JSZip from 'jszip';
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--release')) throw new Error('Usage: node scripts/build.mjs [--release]');
const release = args[0] === '--release';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Use a three-part numeric package version');
await mkdir('dist', { recursive: true });
// Opaque origins cannot reliably start a module worker. Bundle the package's
// exported worker entry as a classic script, without rewriting library code.
const d2Worker = await build({ entryPoints: ['@d2lang/d2/worker'], bundle: true, write: false, format: 'iife', target: 'es2022', metafile: true });
const wasm = await readFile('node_modules/@d2lang/d2/dist/wasm/d2.wasm');
const define = {
  D2_WORKER_SOURCE: JSON.stringify(d2Worker.outputFiles[0].text),
  D2_WASM_BROTLI: JSON.stringify(brotliCompressSync(wasm, {params:{[constants.BROTLI_PARAM_QUALITY]:4}}).toString('base64'))
};
const stlWorker = await build({ entryPoints: ['src/stl-worker.ts'], bundle: true, write: false, format: 'iife', target: 'es2022' });
const worker = await build({ entryPoints: ['src/worker.ts'], bundle: true, write: false, format: 'iife', target: 'es2022', metafile: true, define });
// Only the directly linked TeX conversion modules belong in the worker, never loaders or browser UI.
if (Object.keys(worker.metafile.inputs).some(path => /node_modules\/(?:speech-rule-engine|mj-context-menu|mhchemparser|@mathjax\/mathjax-newcm-font)\//.test(path) || /@mathjax\/src\/mjs\/(?:components\/(?!version\.js$)|output\/|a11y\/|ui\/)/.test(path))) throw new Error('Unexpected math runtime bundled');
const runtimePackages = new Set(['dompurify']);
if (!d2Worker.metafile.inputs['node_modules/@d2lang/d2/dist/browser/worker.js']) throw new Error('Missing packaged D2 worker');
const direct = pkg.dependencies;
for (const input of Object.keys({...worker.metafile.inputs, ...d2Worker.metafile.inputs})) {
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
  let notices = `Markkind ${release ? pkg.version : 'local reader alpha'}. Apache-2.0.\nBundled third-party notices follow.\n`;
  notices += 'Mermaid 13.0.0: https://github.com/mermaid-js/mermaid/tree/4a8460282dc6802e8c818d04d4be116b79d7d48a\n';
  notices += 'elkjs 0.12.2 (EPL-2.0): https://github.com/kieler/elkjs/tree/0.12.2\n';
  notices += '\n=== @d2lang/d2 0.5.0 (MPL-2.0) ===\nSource and build instructions: https://github.com/d2lang/d2/tree/1e591cbba86e251ab8d4c9f40f316955e31ae2b8/d2js/js\n';
  for (const dep of [...runtimePackages].sort()) {
    const {version} = JSON.parse(await readFile(`node_modules/${dep}/package.json`, 'utf8'));
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Non-release runtime dependency: ${dep}@${version}`);
    notices += `\n${dep}@${version}\n`;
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
