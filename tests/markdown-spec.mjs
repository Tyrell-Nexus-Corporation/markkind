// Gate the actual worker parser against independently derived safe-reader expectations.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { build } from 'esbuild';
import { cm, gfm, sha, cmSHA, gfmSHA, normSHA, pinned } from './fixtures/spec-examples.mjs';
import { expectedReader, observedReader } from './spec-reader-contract.mjs';
await pinned('commonmark_normalize.py', normSHA);
const bundle = await build({entryPoints:['src/markdown.ts'],bundle:true,write:false,format:'esm',platform:'browser'});
const { parseDocument } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const report = {subject:'Markkind parseDocument (before browser insertion and consent)',lockSHA256:sha(await readFile('package-lock.json')),
  markdownSHA256:sha(await readFile('src/markdown.ts')),corpusSHA256:{commonmark:cmSHA,github:gfmSHA},normalizerSHA256:normSHA,
  contractSHA256:sha(await readFile('tests/spec-reader-contract.mjs')),literalOracleSHA256:sha(await readFile('tests/spec-literal-html.py')),profiles:{}};
await mkdir('test-results',{recursive:true}); const out = await mkdtemp('test-results/markdown-spec-');
for (const [profile, examples] of [['commonmark',cm],['github',gfm]]) {
  const literal = JSON.parse(execFileSync('python3',['-I','-B','-W','ignore::SyntaxWarning','tests/spec-literal-html.py',profile],{input:JSON.stringify(examples),encoding:'utf8'}));
  assert.equal(literal.length,examples.length);
  const mismatches=[], disabled=[], policyExamples={}; let passed=0;
  for (const [i,row] of examples.entries()) {
    assert.equal(row.example,i+1);
    const {output:expected, policies}=expectedReader(row,profile,literal[i]);
    for (const policy of policies) (policyExamples[policy] ??= []).push(row.example);
    const parsed=parseDocument(row.markdown,profile), actual=observedReader(parsed);
    const matched=isDeepStrictEqual(actual,expected);
    if (row.extensions?.includes('disabled')) disabled.push({example:row.example,matched});
    else if (matched) passed++;
    if (!matched) mismatches.push({example:row.example,section:row.section,extensions:row.extensions??[],policies:[...policies],markdown:row.markdown,upstreamHTML:row.html,reader:parsed,expected,actual});
  }
  report.profiles[profile]={total:examples.length,applicable:examples.length-disabled.length,passed,mismatches,disabled,policyExamples};
  console.log(`Markkind ${profile}: ${passed}/${examples.length-disabled.length} applicable matched; ${disabled.filter(d=>d.matched).length}/${disabled.length} upstream-disabled matched separately; ${mismatches.length} unexplained`);
  if (mismatches.length) process.exitCode=1;
}
await writeFile(`${out}/report.json`,JSON.stringify(report,null,2)+'\n');
console.log(`${out}/report.json`);
