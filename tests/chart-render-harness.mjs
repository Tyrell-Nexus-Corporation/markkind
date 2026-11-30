// Render the repository's worker and sanitizer without writing bundles to disk.
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';

const { mermaidPatches }=await import(pathToFileURL(resolve('scripts/mermaid-compat-patch.mjs')).href);
const { inspectDiagramSVG }=await import(pathToFileURL(resolve('tests/mermaid-semantics.mjs')).href);

export async function withChartRender(run) {
  const buildOne = (contents, options) => build({
    stdin: { contents, resolveDir: process.cwd() }, write: false, bundle: true, platform: 'browser', ...options,
  });
  const [worker, sanitizer] = await Promise.all([
    buildOne("import {renderMermaid} from './src/mermaid';self.onmessage=async({data})=>self.postMessage(await renderMermaid(data));", { format: 'iife', plugins: mermaidPatches }),
    buildOne("export {sanitizeDiagram} from './src/svg';export {defaults} from './src/theme';", { format: 'iife', globalName: 'MarkkindSVG' }),
  ]);
  const temp = await mkdtemp(join(tmpdir(), 'chart-'));
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome-stable', headless: true, pipe: true,
      dumpio: process.env.CHART_CHROME_DEBUG === '1',
      userDataDir: join(temp,'profile'), env: {
        ...process.env, TMPDIR: temp, XDG_CONFIG_HOME: resolve(temp,'config'),
        XDG_CACHE_HOME: resolve(temp,'cache'),XDG_DATA_HOME: resolve(temp,'data'),
      },
    });
    const page = await browser.newPage();await page.setOfflineMode(true);
    await page.addScriptTag({ content: sanitizer.outputFiles[0].text });
    const defaults=await page.evaluate(()=>MarkkindSVG.defaults);
    const renderMermaid=sources=>page.evaluate((code,sources)=>new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=new Worker(url);
      const dispose=()=>{clearTimeout(timer);w.terminate();URL.revokeObjectURL(url);};
      const timer=setTimeout(()=>{dispose();reject(Error('Native chart worker deadline'));},10000);
      w.onmessage=e=>{dispose();resolve(e.data);};w.onerror=e=>{dispose();reject(Error(e.message));};w.postMessage(sources);
    }),worker.outputFiles[0].text,sources);
    const sanitize = raw => page.evaluate(raw => {
      const { src } = MarkkindSVG.sanitizeDiagram(raw);
      return decodeURIComponent(src.slice(src.indexOf(',') + 1));
    }, raw);
    const inspect = svg => page.evaluate(inspectDiagramSVG, svg);
    return await run({ renderMermaid, defaults, page, sanitize, inspect, browserVersion: await browser.version() });
  } finally {
    try { await browser?.close(); } finally { await rm(temp, { recursive: true, force: true }); }
  }
}
