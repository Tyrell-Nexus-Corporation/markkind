// Local test packages only. Replace the worker adapter, not the controller, renderer policy or CSP.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import JSZip from 'jszip';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const integrity = 'sha512-4113TdXeLAsMruJ79OpFL5O8+LTFXhQqZ260rF3tgUmiNAtRm4Uume04I+65PRN6yZ69J4f8rVYWW8zRk65UYw==';
const json = path => readFile(path,'utf8').then(JSON.parse);
const save = (path, object) => writeFile(path,JSON.stringify(object,null,2)+'\n');

export async function buildStableXYCandidate(tgz) {
  assert.ok(tgz,'Pass the official mermaid-12.3.0.tgz from npm pack');
  const tarball = await readFile(tgz);
  assert.equal('sha512-'+createHash('sha512').update(tarball).digest('base64'),integrity,'Unexpected npm tarball');
  // Read only the named members of the verified tarball. No npm scripts or dependency resolution.
  const member = name => execFileSync('tar',['-xzOf','-',`package/${name}`],{input:tarball,maxBuffer:16*1024*1024});
  const {name,version} = JSON.parse(member('package.json'));
  assert.equal(name,'mermaid'); assert.equal(version,'12.3.0');
  const engine = member('dist/mermaid.min.js'), license = member('LICENSE');
  const worker = await build({entryPoints:['src/worker.ts'], bundle:true, write:false, format:'iife', target:'es2022',
    metafile:true, loader:{'.mmd':'text'}, banner:{js:engine.toString('utf8')}, plugins:[{name:'stable-xy-only',setup(p) {
      p.onResolve({filter:/^\.\/mermaid$/}, args => {
        assert.equal(args.importer,resolve('src/worker.ts')); return {path:resolve('tests/r4-xy-worker.mjs')};
      });
    }}]});
  const inputs = Object.keys(worker.metafile.inputs);
  assert.ok(inputs.includes('tests/r4-xy-worker.mjs') && !inputs.some(p => /(?:^|\/)node_modules\/(?:mermaid\/|@mermaid-js\/)/.test(p)),'Unexpected second Mermaid engine');
  assert.ok(Object.values(worker.metafile.outputs).every(o=>o.imports.length===0));
  const payload = worker.outputFiles[0].text;
  const renderer = await build({entryPoints:['src/renderer.ts'],bundle:true,write:false,format:'iife',target:'es2022',plugins:[{name:'packaged-stable-worker',setup(p) {
    p.onResolve({filter:/\?worker$/},a=>({path:a.path,namespace:'worker-text'}));
    p.onLoad({filter:/.*/,namespace:'worker-text'},()=>({contents:`export default ${JSON.stringify(payload)}`}));
  }}]});
  await mkdir('test-results/visual',{recursive:true});
  const dir = await mkdtemp(resolve('test-results/visual/r4-xy-'));
  const record = {scope:'Test candidates, not product builds',engine:{name,version,integrity,artifact:'dist/mermaid.min.js',sha256:sha(engine)},
    workerSHA256:sha(payload),fixtureSHA256:sha(await readFile('tests/fixtures/mermaid-r4-xy.mmd')),appLockSHA256:sha(await readFile('package-lock.json')),sourceSHA256:{},packages:{}};
  for (const file of [...inputs.filter(p=>p.startsWith('src/') || p.startsWith('tests/')), 'src/renderer.ts','src/svg.ts','tests/r4-xy-candidate.mjs','tests/visual-r4-xy.mjs']) record.sourceSHA256[file] = sha(await readFile(file));
  for (const browser of ['chrome','firefox']) {
    const base = await json(`dist/${browser}-identity.json`), original = await readFile(base.archive);
    assert.equal(sha(original),base.sha256);
    const zip = await JSZip.loadAsync(original), files = {};
    const names = Object.keys(base.files).sort();
    assert.deepEqual(Object.keys(zip.files).sort(),names);
    assert.deepEqual((await readdir(`dist/${browser}`)).sort(),names);
    const out = join(dir,'dist',browser); await mkdir(out,{recursive:true});
    for (const file of names) {
      let bytes = await zip.file(file).async('nodebuffer'); assert.equal(sha(bytes),base.files[file]);
      assert.equal(sha(await readFile(`dist/${browser}/${file}`)),base.files[file]);
      if (file==='renderer.js') bytes=renderer.outputFiles[0].contents;
      if (file==='THIRD-PARTY-NOTICES.txt') bytes=Buffer.concat([bytes,Buffer.from('\n=== mermaid@12.3.0/LICENSE (test-only browser bundle; embedded notices retained) ===\n'),license]);
      if (sha(bytes)!==base.files[file]) zip.file(file,bytes,{date:zip.file(file).date});
      files[file]=sha(bytes); await writeFile(join(out,file),bytes);
    }
    const candidate = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
    const id = {archive:base.archive,sha256:sha(candidate),files};
    await writeFile(join(dir,id.archive),candidate); await save(join(dir,`dist/${browser}-identity.json`),id);
    record.packages[browser] = {baselineSHA256:base.sha256,...id};
  }
  await save(join(dir,'candidate.json'),record);
  console.log('R4 stable XY candidates and evidence:',dir);
  return dir;
}
