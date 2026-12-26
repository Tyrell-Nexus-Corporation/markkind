// Run the real pinned compiler. Installed tests cover the browser binding and SVG insertion.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { D2 } from '@d2lang/d2';
const bundle = await build({
  stdin: { contents: "export {parseDocument} from './src/markdown'; export {renderD2} from './src/d2'; export {isD2Results} from './src/diagram-policy';", resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  plugins: [{name:'native-d2',setup(b){b.onResolve({filter:/^\.\/d2-client$/},()=>({path:import.meta.resolve('@d2lang/d2'),external:true}));}}]
});
const {parseDocument,renderD2,isD2Results} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const block = source => '```d2\n'+source+'\n```\n\n';

test('Technical collects only bounded D2 fences and keeps Markdown references separate', () => {
  const edge='A -> B: [x](https://example.org)';
  const source=block(edge)+block('x'.repeat(4097))+block('a').repeat(4)+'```mermaid\nflowchart TD\n A-->B\n```\n';
  for(const profile of ['github','commonmark']) assert.deepEqual(parseDocument(source,profile).d2,[]);
  const parsed=parseDocument(source,'technical');
  assert.deepEqual(parsed.d2,[edge,'a','a','a']);
  assert.deepEqual(parsed.refs,[]);
  assert.deepEqual(parsed.mermaid,['flowchart TD\n A-->B']);
  assert.equal(parsed.html.match(/D2 limit exceeded/g)?.length,2);
  assert.equal(parsed.html.match(/language-d2/g)?.length,6);
  assert.equal(parseDocument(block('x'.repeat(4096)),'technical').d2[0].length,4096);
});

test('D2 handles containers, cylinder, directed edges and both palettes after bad input', async () => {
  const results=await renderD2(['x ->','x: @missing.d2','x.link: https://example.org','cloud: {api -> db: read; db.shape: cylinder}\nclient -> cloud.api']);
  assert.ok(isD2Results(results));
  assert.deepEqual(results.map(r=>r.kind),['error','error','error','svg']);
  const {light,dark}=results[3];
  for(const svg of [light,dark]) {
    for(const label of ['cloud','api','db','client','read']) assert.ok(svg.includes('>'+label+'</text>'));
    assert.equal(svg.match(/marker-end=/g)?.length,2);
  }
  assert.match(light,/fill="#FFFFFF"/);assert.match(dark,/fill="#1E1E2E"/);
});

test('D2 configuration names in prose are ordinary text', async()=>{
  const results=await renderD2(['server: d2-config service','# d2-config\nClient -> Service']);
  assert.deepEqual(results.map(r=>r.kind),['svg','svg']);
  assert.match(results[0].light,/>d2-config service<\/text>/);
});

test('D2 declines multi-board, animated, oversized and configured diagrams',async()=>{
  const results=await renderD2(['a; layers: {extra: {b}}','a -> b: hi {style.animated: true}',Array.from({length:129},(_,i)=>'n'+i).join(';'),'vars: {d2-config: {theme-id: 1}}\na -> b']);
  assert.deepEqual(results.map(r=>r.kind),['error','error','error','error']);
  await assert.rejects(renderD2(Array(5).fill('a')));
});

test('slow startup does not spend the diagram budget', async t => {
  const init = D2.prototype.init;
  t.mock.method(D2.prototype, 'init', async function (...args) {
    await init.apply(this, args);
    t.mock.timers.tick(1600);
  });
  t.mock.timers.enable({apis:['setTimeout']});
  const [result] = await renderD2(['Client -> Service']);
  assert.equal(result.kind, 'svg');
  assert.match(result.dark, />Service<\/text>/);
});

test('stalled startup returns source without waiting for disposal', async t => {
  t.mock.method(D2.prototype, 'init', () => new Promise(() => {}));
  const dispose = t.mock.method(D2.prototype, 'dispose');
  const finish = Promise.withResolvers();
  const pending = renderD2(['A -> B'], finish.promise);
  finish.resolve();
  assert.deepEqual(await pending, [{ kind: 'error', message: 'D2 did not finish. Source retained.' }]);
  assert.equal(dispose.mock.callCount(), 1);
});

for (const [name, stop] of [
  ['one layout timer', t => t.mock.timers.tick(1500)],
  ['the controller', (_, finish) => finish()],
]) test(name + ' stops a stalled batch and a fresh job recovers', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const finish = Promise.withResolvers();
  const version = D2.prototype.version;
  const stalled = Promise.withResolvers();
  t.mock.method(D2.prototype, 'version', async function () {
    await version.call(this);
    // Hold the second compile reply. Real D2 disposal must reject the request.
    const send = this.worker.postMessage.bind(this.worker);
    let count = 0;
    this.worker.postMessage = message => {
      if (message.type === 'compile' && ++count === 2) stalled.resolve();
      else send(message);
    };
  }, {times: 1});
  const pending = renderD2(['A -> B', 'B -> C', 'C -> D'], finish.promise);
  await stalled.promise;
  stop(t, finish.resolve);
  const unfinished = 'D2 did not finish. Source retained.';
  assert.deepEqual((await pending).map(r => r.message ?? r.kind), ['svg', unfinished, unfinished]);
  const [invalid] = await renderD2(['x ->']);
  assert.equal(invalid.message, 'D2 diagram unsupported or invalid. Source retained.');
  assert.equal((await renderD2(['A -> B']))[0].kind, 'svg');
});

test('D2 replies exclude unrelated metadata, excess bytes and sparse arrays',()=>{
  const ok={kind:'svg',light:'a',dark:'b'};
  assert.ok(isD2Results([ok]));
  for(const invalid of [Array(1),Array(5).fill(ok),Object.assign([ok],{every:5}),[{...ok,notice:'text'}],[{...ok,dark:'x'.repeat(65537)}],[{kind:'error',message:'x',extra:1}]]) assert.equal(isD2Results(invalid),false);
});
