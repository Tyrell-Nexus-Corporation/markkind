// Strict dependency diagnostic: no Markkind parser, policy projections, or exceptions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { Marked } from 'marked';
import { cm, gfm, dir, pinned, sha, cmSHA, gfmSHA, normSHA } from './fixtures/spec-examples.mjs';
await pinned('commonmark_normalize.py', normSHA);
const version = JSON.parse(await readFile('node_modules/marked/package.json','utf8')).version;
const report = { subject:`stock marked@${version}`, corpusSHA256:{commonmark:cmSHA,github:gfmSHA}, normalizerSHA256:normSHA,
  lockSHA256:sha(await readFile('package-lock.json')), profiles:{} };
const compare = `import sys,json\nsys.path.insert(0,sys.argv[1])\nfrom commonmark_normalize import normalize_html as norm\njson.dump([norm(a)==norm(b) for a,b in json.load(sys.stdin)],sys.stdout)`;
for (const [profile, examples] of [['commonmark',cm],['github',gfm]]) {
  const parser = new Marked({gfm:profile==='github',async:false});
  const pairs = examples.map(row => [row.html, parser.parse(row.markdown)]);
  const matches = JSON.parse(execFileSync('python3',['-I','-B','-W','ignore::SyntaxWarning','-c',compare,dir],{input:JSON.stringify(pairs),encoding:'utf8'}));
  assert.equal(matches.length,examples.length);
  const mismatches=[], disabled=[]; let passed=0;
  for (const [i,row] of examples.entries()) {
    assert.equal(row.example,i+1);
    if (row.extensions?.includes('disabled')) disabled.push({example:row.example,matched:matches[i]});
    else if (matches[i]) passed++;
    else mismatches.push({example:row.example,section:row.section,extensions:row.extensions??[],markdown:row.markdown,expected:row.html,actual:pairs[i][1]});
  }
  report.profiles[profile]={total:examples.length,applicable:examples.length-disabled.length,passed,mismatches,disabled};
  console.log(`stock Marked ${profile}: ${passed} matched, ${mismatches.length} differed, ${disabled.length} upstream-disabled (checked separately)`);
  if (mismatches.length) process.exitCode=1;
}
await mkdir('test-results',{recursive:true}); const out=await mkdtemp('test-results/marked-spec-');
await writeFile(`${out}/report.json`,JSON.stringify(report,null,2)+'\n');console.log(`${out}/report.json`);
