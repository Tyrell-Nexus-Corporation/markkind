// Exercise a numeric local upgrade, not store signing or a published-version migration.
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync as exec } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import JSZip from 'jszip';
import { launch } from './launch.mjs';
import { screenBox, center, crop } from './r5a-display.mjs';
const root = process.cwd(), sha = b => createHash('sha256').update(b).digest('hex');
assert.equal(process.env.MARKKIND_VIRTUAL_DISPLAY, '1');
assert.match(exec('xdpyinfo', { encoding: 'utf8' }), /dimensions:\s+1400x1200 pixels/);
const input = (...a) => exec('xdotool', a.map(String));
const click = (x,y) => input('mousemove', Math.round(x), Math.round(y), 'click', 1, 'mousemove', 1380, 1180);
await mkdir('test-results/visual', { recursive: true });
for (const name of ['chrome','firefox']) {
  const dir = await mkdtemp(resolve(`test-results/visual/release-update-${name}-`));
  const tree = await mkdtemp(join(tmpdir(), 'markkind-version-update-'));
  const identity = JSON.parse(await readFile(`dist/${name}-identity.json`, 'utf8'));
  const bytes = await readFile(identity.archive); assert.equal(sha(bytes), identity.sha256);
  const candidate = await JSZip.loadAsync(bytes);
  assert.deepEqual(Object.keys(candidate.files).sort(),Object.keys(identity.files).sort());
  for(const [file,hash] of Object.entries(identity.files)) assert.equal(sha(await candidate.file(file).async('nodebuffer')),hash,file);
  const report = { name, suite: 'release-update', identity, packageSHA256: identity.sha256, assertions: [], captures: [], passed: false,
    scope: 'Synthetic 0.0.9 manifest with current runtime upgraded to exact 0.1.0 candidate in a disposable profile. Not store update evidence.' };
  const check = (label, pass, detail) => { report.assertions.push({label,pass,detail}); assert.ok(pass, label); };
  const capture = async label => {
    await delay(400); const file = label+'.png', path = join(dir,file); exec('import',['-window','root','png:'+path]);
    const png = await readFile(path); assert.equal(png.readUInt32BE(16),1400); assert.equal(png.readUInt32BE(20),1200);
    report.captures.push({file,sha256:sha(png)}); return path;
  };
  let s;
  try {
    await cp('dist', join(tree,'dist'), {recursive:true});
    const zip = await JSZip.loadAsync(bytes), manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    assert.equal(manifest.version, '0.1.0'); manifest.version = '0.0.9';
    const text = JSON.stringify(manifest,null,2)+'\n'; zip.file('manifest.json',text,{date:new Date('2026-01-01T00:00:00Z')});
    const reader=await zip.file('reader.html').async('string'); assert.equal(reader.split('>0.1.0</span>').length,2);
    const oldReader=reader.replace('>0.1.0</span>','>0.0.9</span>'); zip.file('reader.html',oldReader,{date:new Date('2026-01-01T00:00:00Z')});
    const prior = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
    await writeFile(join(tree,identity.archive),prior);
    await writeFile(join(tree,`dist/${name}/manifest.json`),text);
    await writeFile(join(tree,`dist/${name}/reader.html`),oldReader);
    await writeFile(join(tree,`dist/${name}-identity.json`),JSON.stringify({...identity,sha256:sha(prior),files:{...identity.files,'manifest.json':sha(text),'reader.html':sha(oldReader)}}));
    process.chdir(tree); s = await launch(name,{nativeViewport:true}); process.chdir(root);
    report.version = await s.browser.version();
    await s.page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Sandbox ready' && !document.querySelector('#theme').disabled);
    check('synthetic previous version is actually installed',await s.page.evaluate(()=>chrome.runtime.getManifest().version)==='0.0.9');
    if(name==='chrome') await s.page.bringToFront(); else await s.page.focus();
    center(await screenBox(s.page,'#theme'),click); input('key','End'); input('key','Return');
    await s.page.waitForFunction(async()=>document.querySelector('#theme').value==='dark' && (await chrome.storage.local.get('mode')).mode==='dark');
    const fixture = join(tree,'update.md'); await writeFile(fixture,'# Before update\n\nPrivate session snapshot.\n\n![Unapproved image](https://example.invalid/update.png)\n');
    await s.page.selectFile('#file',fixture); await s.page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
    check('source and blocked resource are present before upgrade',await s.page.evaluate(()=>document.querySelector('#raw').textContent.includes('Before update')&&document.querySelectorAll('#resources button[data-url]').length>0));
    const badgeWords=async(page,shot)=>{
      const brand=await screenBox(page,'.brand');
      const pixels=exec('magick',[shot,'-crop',crop(brand),'+repage','-resize','300%','-negate','png:-']);
      const badge=await page.evaluate(()=>{
        const range=document.createRange();range.selectNodeContents(document.querySelector('.badge'));const r=range.getBoundingClientRect();
        return {x:(window.mozInnerScreenX??screenX)+r.x,y:(window.mozInnerScreenY??screenY+outerHeight-innerHeight)+r.y,w:r.width,h:r.height};
      });
      const versionPixels=exec('magick',[shot,'-crop',crop(badge),'+repage','-resize','400%','-negate','png:-']);
      const read=input=>exec('tesseract',['stdin','stdout','--psm','7'],{input,encoding:'utf8',stdio:['pipe','pipe','ignore']}).trim();
      return {brand:read(pixels),version:read(versionPixels),badge};
    };
    const beforeWords=await badgeWords(s.page,await capture('before-update'));
    check('badge-region OCR from full-display capture distinguishes old version',/Markkind/.test(beforeWords.brand)&&beforeWords.version==='0.0.9',beforeWords);
    const settings = await s.page.evaluate(()=>chrome.storage.local.get(null));
    check('storage excludes source and grants before update',!JSON.stringify(settings).includes('Before update') && !JSON.stringify(settings).includes('update.md'),Object.keys(settings));
    if(name==='firefox') assert.equal(await s.page.driver.installAddon(join(root,identity.archive),true),s.id);
    else {
      await rm(join(tree,'dist/chrome'),{recursive:true}); await mkdir(join(tree,'dist/chrome'));
      for(const file of Object.keys(identity.files)) {
        assert.ok(!file.includes('/')&&!file.includes('\\')&&!['.','..'].includes(file));
        await writeFile(join(tree,'dist/chrome',file),await candidate.file(file).async('nodebuffer'));
      }
      const manage=await s.browser.newPage(); await manage.goto('chrome://extensions/');
      await manage.evaluate(()=>new Promise(resolve=>chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true},resolve)));
      await manage.evaluate(id=>new Promise((resolve,reject)=>chrome.developerPrivate.reload(id,{},()=>chrome.runtime.lastError?reject(Error(chrome.runtime.lastError.message)):resolve())),s.id);
      report.afterReload = await manage.evaluate(()=>new Promise(resolve=>chrome.developerPrivate.getExtensionsInfo({includeDisabled:true,includeTerminated:true},rows=>resolve(rows.map(({id,name,state,version,disableReasons})=>({id,name,state,version,disableReasons}))))));
      assert.ok(report.afterReload.some(row=>row.id===s.id&&row.state==='ENABLED'&&row.version==='0.1.0'));
      await manage.close();
    }
    const page=await s.browser.newPage(); await page.goto(s.url);
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Sandbox ready' && document.querySelector('#theme').value==='dark');
    check('numeric upgrade loads exact candidate version and name',await page.evaluate(()=>chrome.runtime.getManifest().version==='0.1.0'&&chrome.runtime.getManifest().name==='Markkind'));
    assert.deepEqual(await page.evaluate(()=>chrome.storage.local.get(null)),settings); check('saved appearance survives numeric upgrade',true);
    check('new reader does not restore the source or resource list',await page.evaluate(()=>document.querySelector('#raw').textContent===''&&document.querySelectorAll('#resources button').length===0));
    const hashes=await page.evaluate(async files=>{
      const out={}; for(const file of files){const b=await(await fetch(chrome.runtime.getURL(file))).arrayBuffer();out[file]=[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(n=>n.toString(16).padStart(2,'0')).join('');} return out;
    },Object.keys(identity.files));
    assert.deepEqual(hashes,identity.files); check('every served candidate member matches the archive identity',true);
    if(name==='chrome') await page.bringToFront(); else await page.focus();
    const seen=await badgeWords(page,await capture('after-update'));
    check('badge-region OCR from full-display capture shows the new release',/Markkind/.test(seen.brand)&&seen.version==='0.1.0',seen);
    await writeFile(fixture,'# After update\n\nFresh document.\n');
    if(name==='chrome') await (await page.$('#file')).uploadFile(fixture); else await page.selectFile('#file',fixture);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Rendered');
    const frame=name==='chrome'?page.frames().find(f=>f.url().endsWith('/renderer.html')):await page.renderer();
    assert.ok(frame); check('fresh acquisition works after upgrade',await frame.evaluate(()=>document.querySelector('#document h1').textContent)==='After update');
    await capture('fresh-document'); await page.close(); report.passed=true;
  } catch(error) { report.error=String(error.stack??error); throw error; }
  finally {
    process.chdir(root);
    try { if(s) await s.browser.close(); }
    catch(error) { report.passed=false; report.error??=String(error); process.exitCode=1; }
    finally { await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n'); await rm(tree,{recursive:true,force:true}); console.log(dir,report.passed); }
  }
}
