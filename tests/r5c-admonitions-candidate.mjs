// Use the regular build in a private copy of the dirty source. Only package labels differ.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function buildAdmonitionsCandidate(feature='admonitions') {
  assert.ok(['admonitions','definition-lists','front-matter'].includes(feature));
  const label = feature.replaceAll('-',' ');
  await mkdir('test-results/visual',{recursive:true});
  const out = await mkdtemp(resolve(`test-results/visual/r5c-${feature}-candidate-`));
  const tree = await mkdtemp(join(tmpdir(),'markkind-r5c-build-'));
  const record = {scope:`Local Technical ${label} candidate only`,originalInputs:{},overlays:{},packages:{}};
  try {
    for (const file of ['package.json','package-lock.json','LICENSE','tsconfig.json','tsconfig.worker.json','scripts/build.mjs',...(await readdir('src')).map(n => 'src/'+n)]) {
      await cp(file,join(tree,file)); record.originalInputs[file] = sha(await readFile(file));
    }
    // The notice collector reads node_modules-relative esbuild input paths. Do not symlink that directory.
    execFileSync('npm',['ci','--ignore-scripts','--offline','--no-audit','--no-fund'],{cwd:tree,stdio:'inherit'});
    async function overlay(file, changes) {
      let text = await readFile(join(tree,file),'utf8');
      for (const [before,after] of changes) {
        assert.equal(text.split(before).length,2,`Expected exactly one ${before} in ${file}`);
        text = text.replace(before,after);
      }
      await writeFile(join(tree,file),text); record.overlays[file] = {changes,sha256:sha(text)};
    }
    await overlay('src/reader.html',[['<option value="technical">Technical (partial)</option>',`<option value="technical">Technical (${label} candidate)</option>`],
      ['>Local alpha</span>', '>R5c local candidate</span>']]);
    await overlay('scripts/build.mjs',[["name: 'Markkind (local development)'", `name: 'Markkind (R5c ${label} candidate)'`]]);
    execFileSync('npm',['run','typecheck'],{cwd:tree,stdio:'inherit'});
    execFileSync(process.execPath,['scripts/build.mjs'],{cwd:tree,stdio:'inherit'});
    await cp(join(tree,'dist'),join(out,'dist'),{recursive:true});
    for (const name of ['chrome','firefox']) {
      const path = `dist/${name}-identity.json`, normal = JSON.parse(await readFile(path));
      const candidate = JSON.parse(await readFile(join(out,path)));
      assert.deepEqual(Object.keys(candidate.files),Object.keys(normal.files));
      const changes = Object.keys(normal.files).filter(f => normal.files[f] !== candidate.files[f]);
      assert.deepEqual(changes,['manifest.json','reader.html']);
      const manifest = JSON.parse(await readFile(join(out,'dist',name,'manifest.json')));
      assert.equal(manifest.name,`Markkind (R5c ${label} candidate)`);
      const original = JSON.parse(await readFile(`dist/${name}/manifest.json`));
      assert.deepEqual({...manifest,name:original.name},original);
      record.packages[name] = {normalSHA256:normal.sha256,candidateSHA256:candidate.sha256,changes};
    }
    await writeFile(join(out,'candidate.json'),JSON.stringify(record,null,2)+'\n');
    console.log('R5c local candidates:',out);
    return out;
  } finally { await rm(tree,{recursive:true,force:true}); }
}
