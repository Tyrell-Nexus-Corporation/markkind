// Experimental v13 packages only. The reader's release dependencies and dist stay untouched.
// Probe SVG is never inserted; ordinary documents retain the current reader behavior.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import JSZip from 'jszip';
import { launch } from './launch.mjs';
import { fixtures } from './fixtures.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = '13.0.0-alpha.3';
const integrity = 'sha512-zpMUvLI1Dnydh35vIKjlaD6rYkxflUSTLNUQiEE3xZimqGz7ddF5OiYWTI0gyV1UM2vMcpTcJSmgdIB2hd1p3A==';
const prefix = '#!markkind-mermaid-worker-probe\n';
// First statement of mermaid/dist/api.js draw(). Unlike parameter names, esbuild preserves it.
const drawMarker = 'const queued = skipped.length;';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const save = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n');

// Normal documents still execute the unchanged application worker. Probe replies are data only.
// Reply shape: rendered SVG + dimensions/config, an engine error, or a CSP observation.
const workerEntry = `
import './src/worker.ts';
import { createMermaid } from 'mermaid';
import { isRecord, isStamp } from './src/policy.ts';
const ordinary = self.onmessage;
self.onmessage = async event => {
  const data = event.data;
  if (!isRecord(data) || !isStamp(data.stamp) || typeof data.text !== 'string' || !data.text.startsWith(${JSON.stringify(prefix)})) return ordinary.call(self, event);
  const { stamp } = data;
  const source = data.text.slice(${prefix.length});
  const capabilities = { document: typeof document, window: typeof window, extensionAPI: typeof chrome !== 'undefined' && !!chrome.runtime };
  self.postMessage({ kind: 'started', stamp, extensionAPI: capabilities.extensionAPI });
  let observation;
  try {
    if (source.startsWith('!probe-network ')) {
      const violations = [];
      self.addEventListener('securitypolicyviolation', event => violations.push({ directive: event.effectiveDirective, blockedURI: event.blockedURI }));
      let blocked = false;
      try { await fetch(source.slice('!probe-network '.length), { credentials: 'omit', referrerPolicy: 'no-referrer' }); }
      catch { blocked = true; }
      await new Promise(resolve => setTimeout(resolve, 100));
      observation = { outcome: 'network', blocked, violations };
    } else {
      const engine = createMermaid();
      engine.initialize({ startOnLoad: false, securityLevel: 'strict', discovery: false, deterministic: true, linkSchemes: [], maxTextSize: 8192, maxEdges: 256 });
      const prepared = await engine.prepare(source);
      const result = await engine.render('probe', source);
      observation = { outcome: 'rendered', svg: result.svg, width: result.width, height: result.height, diagramType: result.diagramType, warnings: result.warnings, securityLevel: prepared.config.securityLevel };
    }
  } catch (error) {
    observation = { outcome: 'error', code: String(error.code ?? ''), message: String(error.message ?? error).slice(0, 512) };
  }
  self.postMessage({ kind: 'mermaid-probe-result', stamp, capabilities, ...observation });
  self.postMessage({ kind: 'result', stamp, html: '<p>Experimental worker probe finished. SVG remains test data, not document markup.</p>', refs: [], math: [], mermaid: [] });
};
`;

if (process.argv[2] === '--child') {
  const [name, candidate, reportPath] = process.argv.slice(3);
  process.chdir(candidate);
  const fixture = await fixtures();
  const report = { browser: name, scope: 'test-only packaged worker, no SVG insertion or product Mermaid support', result: 'running', checks: [], requests: fixture.requests, artifact: await json(`dist/${name}-identity.json`) };
  let session;
  const check = async (label, fn) => {
    await save(reportPath, { ...report, running: label });
    const detail = await fn();
    report.checks.push({ label, result: 'pass', detail: detail ?? null });
    console.log(name, 'PASS', label);
  };
  try {
    session = await launch(name);
    const { page } = session;
    report.version = await session.browser.version();
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Sandbox ready');
    const frame = await page.renderer();
    const status = value => page.waitForFunction(value => document.querySelector('#status').textContent === value, {}, value);
    const facts = () => page.evaluate(() => JSON.parse(document.querySelector('#diagnostics').textContent));
    const observe = async (stall = false) => frame.evaluate((stall, marker) => {
      window.mermaidProbe = { ticks: 0, terminations: 0, reply: null };
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args); window.Worker = NativeWorker;
          this.addEventListener('message', event => {
            if (event.data.kind === 'mermaid-probe-heartbeat') window.mermaidProbe.ticks++;
            if (event.data.kind === 'mermaid-probe-result') window.mermaidProbe.reply = event.data;
          });
        }
        terminate() { window.mermaidProbe.terminations++; super.terminate(); }
      };
      if (stall) {
        const NativeBlob = Blob;
        window.Blob = class extends NativeBlob {
          constructor(parts, options) {
            if (options?.type === 'text/javascript' && typeof parts[0] === 'string') {
              // Instrument the engine's actual synchronous draw entry, not a stand-in worker.
              if (parts[0].split(marker).length !== 2) throw new Error('Unique Mermaid draw entry missing');
              const spin = 'let beat = performance.now(); while (true) { if (performance.now() - beat > 50) { self.postMessage({kind:"mermaid-probe-heartbeat"}); beat = performance.now(); } }';
              parts = [parts[0].replace(marker, marker + spin)];
              window.Blob = NativeBlob;
            }
            super(parts, options);
          }
        };
      }
    }, stall, drawMarker);
    const open = async text => {
      await writeFile(fixture.file, text);
      await page.evaluate(() => { document.querySelector('#file').value = ''; });
      await page.selectFile('#file', fixture.file);
    };
    const run = async source => {
      await observe(); await open(prefix + source);
      await frame.waitForFunction(() => window.mermaidProbe.reply !== null);
      await status('Rendered');
      const reply = await frame.evaluate(() => window.mermaidProbe.reply);
      assert.deepEqual(reply.capabilities, { document: 'undefined', window: 'undefined', extensionAPI: false });
      assert.equal(await frame.evaluate(() => document.querySelectorAll('#document svg').length), 0);
      return reply;
    };
    const rendered = async (source, expectedLabel) => {
      const reply = await run(source);
      assert.equal(reply.outcome, 'rendered', JSON.stringify(reply));
      assert.match(reply.svg, /^<svg\b/);
      assert.ok(reply.svg.length < 524288);
      assert.ok(Number.isFinite(reply.width) && reply.width > 0);
      assert.ok(Number.isFinite(reply.height) && reply.height > 0);
      assert.ok(reply.svg.includes(expectedLabel), `SVG lacks ${expectedLabel}`);
      return { diagramType: reply.diagramType, svgSHA256: sha256(reply.svg), svgCharacters: reply.svg.length, width: reply.width, height: reply.height, capabilities: reply.capabilities };
    };
    await check('installed opaque renderer has no parent DOM or extension API', async () => {
      const isolation = (await facts()).isolation;
      assert.equal(isolation.parentDOM, false); assert.equal(isolation.extensionAPI, false);
      return isolation;
    });
    const examples = [
      ['flowchart', 'flowchart LR\nA[Start 日本語] --> B[Finish]', 'Start 日本語'],
      ['sequence', 'sequenceDiagram\nAlice->>Bob: Hello', 'Hello'],
      ['class', 'classDiagram\nAnimal <|-- Duck', 'Animal'],
      ['state', 'stateDiagram-v2\n[*] --> Ready\nReady --> [*]', 'Ready'],
      ['ER', 'erDiagram\nCUSTOMER ||--o{ ORDER : places', 'CUSTOMER'],
      ['pie', 'pie title Fruit\n"Apple" : 3\n"Pear" : 2', 'Apple'],
      ['Gantt', 'gantt\ntitle Work\ndateFormat YYYY-MM-DD\nsection Plan\nTask :2026-01-01, 1d', 'Task']
    ];
    for (const [name, source, label] of examples) await check(`${name} renders to SVG text without a DOM`, () => rendered(source, label));
    await check('blob-worker network is denied by the unchanged packaged CSP', async () => {
      // Positive reachability control, outside the browser worker being tested.
      await fetch(`${fixture.base}/reachable`);
      const reply = await run(`!probe-network ${fixture.base}/worker-denied`);
      assert.equal(reply.outcome, 'network'); assert.equal(reply.blocked, true);
      assert.ok(reply.violations.some(v => v.directive === 'connect-src'));
      assert.equal(fixture.requests.filter(r => r.path === '/reachable').length, 1);
      assert.equal(fixture.requests.filter(r => r.path === '/worker-denied').length, 0);
      return { blocked: reply.blocked, violations: reply.violations };
    });
    await check('malformed source and unsupported includes fail, retain source, and recover', async () => {
      const errors = [];
      for (const source of ['flowchart LR\nA[unterminated', `!include ${fixture.base}/include.mmd`]) {
        const reply = await run(source);
        assert.equal(reply.outcome, 'error'); assert.ok(reply.code);
        assert.equal(await page.evaluate(() => document.querySelector('#raw').textContent), prefix + source);
        errors.push({ source, code: reply.code });
      }
      const recovery = await rendered('flowchart LR\nA[Recovered] --> B', 'Recovered');
      assert.equal(fixture.requests.filter(r => r.path === '/include.mmd').length, 0);
      return { errors, recovery };
    });
    await check('document security/CDN overrides stay ineffective during SVG generation', async () => {
      const reply = await run(`%%{init: {"securityLevel":"loose","cdnBase":"${fixture.base}/engine/","discovery":true}}%%\nflowchart LR\nA["<img src='${fixture.base}/label-image'>"] --> B\nclick B "${fixture.base}/link"`);
      assert.equal(reply.outcome, 'rendered', JSON.stringify(reply));
      assert.equal(reply.securityLevel, 'strict');
      assert.doesNotMatch(reply.svg, /<(?:script|foreignObject|image|iframe)\b|\shref=/i);
      assert.ok(reply.warnings.some(w => /SECURE/i.test(w.code)));
      await delay(150);
      assert.deepEqual(fixture.requests.map(r => r.path), ['/reachable']);
      return { securityLevel: reply.securityLevel, warningCodes: reply.warnings.map(w => w.code), svgSHA256: sha256(reply.svg), scope: 'generation only; no insertion sanitizer is implemented' };
    });
    for (const mode of ['cancel', 'deadline']) await check(`synchronous Mermaid draw stops by ${mode}, then a fresh Mermaid job succeeds`, async () => {
      await observe(true);
      const started = performance.now();
      await open(prefix + 'flowchart LR\nA --> B');
      await frame.waitForFunction(() => window.mermaidProbe.ticks >= 3);
      const before = await frame.evaluate(() => window.mermaidProbe.ticks);
      await delay(150);
      assert.ok(await frame.evaluate(() => window.mermaidProbe.ticks) > before, 'The job was not demonstrably running');
      const controls = (await facts()).controls;
      await page.click('#ping'); assert.equal((await facts()).controls, controls + 1);
      const requested = performance.now();
      if (mode === 'cancel') await page.click('#cancel');
      await status(mode === 'cancel' ? 'Rendering cancelled' : 'Render deadline exceeded; worker terminated');
      const stoppedAt = performance.now();
      assert.ok(stoppedAt - started < 6000, 'Controller cancellation/deadline was blocked');
      if (mode === 'cancel') assert.ok(stoppedAt - requested < 1500, 'Cancel was blocked');
      await delay(100); // Drain messages that were already queued when termination was requested.
      const stopped = await frame.evaluate(() => ({ ...window.mermaidProbe }));
      assert.ok(stopped.ticks >= 3); assert.equal(stopped.terminations, 1); assert.equal(stopped.reply, null);
      await delay(350);
      assert.equal(await frame.evaluate(() => window.mermaidProbe.ticks), stopped.ticks, 'Liveness continued after termination');
      const recovery = await rendered('flowchart LR\nA[Recovery] --> B', 'Recovery');
      return { observedTicks: stopped.ticks, ticksAfterQuietInterval: 0, quietIntervalMs: 350, controllerPing: true, workerTerminateCalls: stopped.terminations, elapsedFromOpenMs: stoppedAt - started, cancelActionMs: mode === 'cancel' ? stoppedAt - requested : null, recovery, instrumentation: 'infinite synchronous loop injected at the real v13 draw entry; not a naturally hanging diagram' };
    });
    await check('ordinary partial profiles and bundled math recover in the candidate', async () => {
      await open('# Existing reader\n\n$\\frac{1}{2}$\n\n```mermaid\nflowchart LR\nA-->B\n```');
      await frame.waitForFunction(() => document.querySelectorAll('math').length === 1);
      await frame.waitForFunction(() => document.querySelector('.mermaid-image')?.naturalWidth > 0);
      await page.evaluate(() => { const profile = document.querySelector('#profile'); profile.value = 'commonmark'; profile.dispatchEvent(new Event('change')); });
      await status('Rendered');
      assert.equal(await frame.evaluate(() => document.querySelectorAll('math,svg,.mermaid-image').length), 0);
    });
    report.result = 'pass';
  } catch (error) { report.result = 'fail'; report.error = String(error.stack ?? error); process.exitCode = 1; }
  finally {
    await save(reportPath, report);
    try { if (session) await session.browser.close(); } finally { await fixture.close(); }
  }
} else {
  const engineRoot = resolve(process.argv[2] ?? '');
  assert.ok(process.argv[2], 'Pass an isolated npm prefix containing mermaid@13.0.0-alpha.3');
  const requested = process.argv.slice(3);
  const names = requested.length ? requested : ['chrome', 'firefox'];
  assert.ok(names.length > 0 && names.every(name => ['chrome', 'firefox'].includes(name)));
  const enginePackage = await json(join(engineRoot, 'node_modules/mermaid/package.json'));
  const lock = await json(join(engineRoot, 'package-lock.json'));
  assert.equal(enginePackage.version, version);
  assert.equal(lock.packages['node_modules/mermaid'].integrity, integrity);
  const candidate = await mkdtemp(join(tmpdir(), 'markkind-mermaid-candidate-'));
  await mkdir(join(root, 'test-results'), { recursive: true });
  const results = await mkdtemp(join(root, 'test-results/mermaid-worker-'));
  const engineRequire = createRequire(join(engineRoot, 'package.json'));
  const worker = await build({ stdin: { contents: workerEntry, sourcefile: 'mermaid-probe-worker.js', resolveDir: root }, plugins: [{ name: 'isolated-mermaid', setup(plugin) {
    // require.resolve selects Mermaid's Node discovery adapter; the browser export is explicit.
    plugin.onResolve({ filter: /^(?:mermaid(?:\/|$)|@mermaid-js\/)/ }, args => ({ path: args.path === 'mermaid' ? join(engineRoot, 'node_modules/mermaid/dist/index.js') : engineRequire.resolve(args.path) }));
  } }], bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', metafile: true });
  const workerText = worker.outputFiles[0].text;
  assert.equal(workerText.split(drawMarker).length, 2, 'Unique Mermaid draw entry missing');
  assert.ok(Object.values(worker.metafile.outputs).every(out => out.imports.length === 0), 'Engine must be fully bundled');
  const sourceHashes = {};
  for (const input of Object.keys(worker.metafile.inputs)) {
    if (input === 'mermaid-probe-worker.js') continue;
    const path = resolve(input);
    assert.ok(!/\/mermaid\/dist\/(?:node|node-scan|cli)\.js$/.test(path), 'Node loader must not be bundled');
    const label = path.startsWith(engineRoot + '/') ? relative(engineRoot, path) : relative(root, path);
    sourceHashes[label] = sha256(await readFile(path));
  }
  let notices = '';
  for (const path of Object.keys(lock.packages).filter(path => path.startsWith('node_modules/')).sort()) {
    for (const file of (await readdir(join(engineRoot, path))).filter(file => /^(LICENSE|THIRD_PARTY_NOTICES)/i.test(file))) {
      notices += `\n=== ${path}/${file} ===\n` + await readFile(join(engineRoot, path, file), 'utf8');
    }
  }
  const renderer = await build({ absWorkingDir: root, entryPoints: ['src/renderer.ts'], bundle: true, write: false, format: 'iife', target: 'es2022', plugins: [{ name: 'experimental-worker', setup(plugin) {
    plugin.onResolve({ filter: /\?worker$/ }, args => ({ path: args.path, namespace: 'worker-text' }));
    plugin.onLoad({ filter: /.*/, namespace: 'worker-text' }, () => ({ contents: `export default ${JSON.stringify(workerText)}`, loader: 'js' }));
  } }] });
  const artifacts = [];
  for (const browser of ['chrome', 'firefox']) {
    const baseline = await json(join(root, `dist/${browser}-identity.json`));
    assert.equal(sha256(await readFile(join(root, baseline.archive))), baseline.sha256);
    const out = join(candidate, 'dist', browser);
    await mkdir(out, { recursive: true });
    for (const [file, hash] of Object.entries(baseline.files)) {
      const bytes = await readFile(join(root, 'dist', browser, file));
      assert.equal(sha256(bytes), hash);
      await copyFile(join(root, 'dist', browser, file), join(out, file));
    }
    await writeFile(join(out, 'renderer.js'), renderer.outputFiles[0].contents);
    await writeFile(join(out, 'THIRD-PARTY-NOTICES.txt'), await readFile(join(out, 'THIRD-PARTY-NOTICES.txt'), 'utf8') + notices);
    const zip = new JSZip();
    const files = {};
    for (const file of (await readdir(out)).sort()) {
      const bytes = await readFile(join(out, file)); files[file] = sha256(bytes);
      zip.file(file, bytes, { date: new Date('2026-01-01T00:00:00Z') });
    }
    const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const archive = `dist/markkind-${browser}.${browser === 'firefox' ? 'xpi' : 'zip'}`;
    await writeFile(join(candidate, archive), bytes);
    const identity = { archive, sha256: sha256(bytes), files };
    await save(join(candidate, `dist/${browser}-identity.json`), identity);
    artifacts.push({ browser, baselineSHA256: baseline.sha256, candidate: identity });
  }
  await copyFile(join(engineRoot, 'package-lock.json'), join(results, 'engine-package-lock.json'));
  const report = { recordedAt: new Date().toISOString(), scope: 'isolated prerelease feasibility, not product integration', engine: { version, integrity, lockSHA256: sha256(await readFile(join(engineRoot, 'package-lock.json'))) }, candidateRoot: candidate, workerSHA256: sha256(workerText), workerEntrySHA256: sha256(workerEntry), probeSHA256: sha256(await readFile(fileURLToPath(import.meta.url))), bundledSourceSHA256: sourceHashes, artifacts, browsers: [] };
  await save(join(results, 'report.json'), report);
  console.log('Candidate:', candidate, '\nResults:', results);
  for (const name of names) {
    const reportPath = join(results, `${name}.json`);
    await save(reportPath, { browser: name, result: 'not started' });
    const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1400x1200x24', process.execPath, fileURLToPath(import.meta.url), '--child', name, candidate, reportPath], { detached: true, stdio: 'inherit', env: { ...process.env, HEADED: '1', MARKKIND_VIRTUAL_DISPLAY: '1', MOZ_ENABLE_WAYLAND: '0', WAYLAND_DISPLAY: '' } });
    let timedOut = false;
    const watchdog = setTimeout(() => { timedOut = true; process.kill(-child.pid, 'SIGKILL'); }, 90000);
    let code;
    try { code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); }); }
    finally { clearTimeout(watchdog); }
    const browserReport = await json(reportPath);
    if (timedOut) { browserReport.result = 'fail'; browserReport.error = 'External 90-second watchdog killed the test-owned process group. This is not successful interruption.'; }
    if (code !== 0 || browserReport.result !== 'pass') process.exitCode = 1;
    report.browsers.push(browserReport);
    await save(join(results, 'report.json'), report);
    console.log(JSON.stringify({ browser: name, result: browserReport.result, checks: browserReport.checks?.length, error: browserReport.error }));
  }
}
