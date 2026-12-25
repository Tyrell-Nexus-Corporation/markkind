// Local recognition through browser-owned controls, a real download and a native chooser.
import { execFileSync as exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { actionReader } from './launch.mjs';
import { preparePermission } from './native-permissions.mjs';
import { corpus } from './fixtures/recognition.mjs';

const content = '1080x740+0+148';

const native = () => !document.body.hidden && !document.querySelector('#markkind-preview, #markkind-fallback-hint');
const pixels = (shot, crop) => exec('magick',[shot,'-crop',crop,'+repage','-depth','8','rgb:-'],{maxBuffer:6000000});

export async function localVisual({name,s,f,downloadDir,report}, {capture,check,text,words,wordBox,point,hit,input,key,click}) {
  const chrome = name === 'chrome';
  const readerTop = chrome ? '990x350+20+200' : '1180x330+10+90';
  const paper = chrome ? '1030x410+15+490' : '1210x450+10+335';
  const front = async tab => {
    if (chrome) await tab.bringToFront(); else await tab.focus();
    await preparePermission(s,name);
  };
  const type = value => input('type','--clearmodifiers','--delay','8','--',value);
  async function navigate(tab,url) {
    await front(tab); key('ctrl+l'); await delay(160); type(url); key('Return'); await delay(250);
    await tab.waitForFunction(u => location.href === u && document.readyState === 'complete',{timeout:10000,polling:50},url);
  }
  const allowed = () => s.page.evaluate(async () => await chrome.extension.isAllowedFileSchemeAccess());
  async function grantState(expected) {
    // Chrome can close extension tabs when its settings page reloads the unpacked add-on.
    if (chrome && s.page.isClosed()) { s.page = await s.browser.newPage(); await s.page.goto(s.url); }
    await s.page.waitForFunction(async v => await chrome.extension.isAllowedFileSchemeAccess() === v,{timeout:6000,polling:50},expected);
    check(`browser reports file access ${expected?'on':'off'}`, await allowed() === expected);
  }
  report.initialFileAccess = await allowed();
  const manage = await s.browser.newPage();
  await manage.goto(chrome ? 'chrome://extensions/' : 'about:addons'); await front(manage);
  if (chrome) {
    // Changing file access reloads an unpacked add-on. Chrome requires Developer mode to keep it enabled.
    const developerMode = () => chrome.developerPrivate.getProfileConfiguration().then(p=>p.inDeveloperMode);
    if (!await manage.evaluate(developerMode)) {
      const list = await capture('extensions-manager');
      const [x,y] = point(list,/^mode$/i,130,34,886,162,7); click(x+42,y);
      await manage.waitForFunction(developerMode,{timeout:4000});
      text(await capture('extensions-developer-mode'),/Load unpacked/i,'1100x160+5+148',11);
    }
    await manage.goto(`chrome://extensions/?id=${s.id}`); await front(manage);
    key('End');
  } else {
    hit(await capture('addons-manager'),/^Extensions$/i,300,750,0,130,11);
    hit(await capture('addons-extensions'),/^Markkind$/i,780,700,300,145,11);
    hit(await capture('addon-details'),/^Permissions$/i,780,430,300,140,11);
  }
  const accessLabel = chrome ? /Allow access to file URLs/i : /Access local files on your computer/i;
  const settingsCrop = '1050x1020+240+155';
  const row = async label => {
    const shot = await capture(label);
    text(shot,accessLabel,settingsCrop,11);
    const [last,cy] = point(shot,chrome?/^URLs$/i:/^computer$/i,1050,1020,240,155,11);
    const y=Math.round(cy), dir=chrome?1:-1;
    // Find the switch beside this label, not a stale point from another font or profile.
    const start=Math.round(chrome ? last+34 : point(shot,/^Access$/i,740,32,265,y-16,7)[0]-35);
    const line=pixels(shot,`1400x1+0+${y}`);
    for(let x=start+dir;x>265 && x<1280;x+=dir) {
      if([0,1,2].some(k=>Math.abs(line[3*x+k]-line[3*start+k])>40)) return {shot,x:x+dir*12,y};
    }
    throw new Error(`No visible switch beside ${accessLabel} at y=${y}`);
  };
  if (report.initialFileAccess) {
    const initial = await row('file-access-initial-on'); click(initial.x,initial.y);
    await delay(500); await front(manage);
  }
  const off = await row('file-access-off');
  await grantState(false); await front(manage); click(off.x,off.y);
  await delay(500); await grantState(true); await front(manage);
  const on = await row('file-access-on');
  const crop = p => `40x24+${p.x-20}+${p.y-12}`;
  const a = pixels(off.shot,crop(off)), b = pixels(on.shot,crop(on));
  let changed = 0;
  for(let i=0;i<a.length;i+=3) if(Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])))>36) changed++;
  check('the visible file-access switch changed',Math.abs(off.x-on.x)<=5 && changed>45,{off:crop(off),on:crop(on),changedPixels:changed});


  const page = manage; // Keep the same tab handle from settings through the local navigations.
  const samples = {};
  for (const filename of ['README','letter.txt','page.md']) {
    const {text} = corpus.find(sample=>sample.name===filename), path = join(dirname(f.file),filename);
    await writeFile(path,text); samples[filename] = {url:pathToFileURL(path).href,text};
  }
  const guide = samples.README, letter = samples['letter.txt'], html = samples['page.md'];
  const tabIds = () => s.page.evaluate(async () => (await chrome.tabs.query({})).map(t=>t.id).sort());
  const tabs = await tabIds();
  const sameTabs = async () => JSON.stringify(tabs) === JSON.stringify(await tabIds());
  async function nativeSource(sample) {
    await page.waitForFunction(native,{timeout:7000,polling:50});
    return await page.evaluate(() => location.href)===sample.url && await page.evaluate(() => document.body.textContent)===sample.text;
  }
  const address = chrome ? '721x30+149+57' : '1040x43+60+44';
  async function visibleAddress(label) {
    key('ctrl+l'); const shot = await capture(label);
    // OCR can split the random directory name. The path itself has no spaces.
    const path = words(shot,address,7).match(/markkind-fixtures-[^/]+\/sub\/README\b/i)?.[0].replaceAll(' ','');
    check(`${label} shows the field guide path in the address bar`,!!path,path); key('Escape'); return path;
  }
  await navigate(page,guide.url);
  await page.waitForFunction(() => document.body.hidden && document.querySelector('#markkind-preview iframe'),{timeout:8000,polling:50});
  const guideNodes = () => [document.querySelector('#document h1')?.textContent,...Array.from(document.querySelectorAll('#document li'),li=>li.textContent)];
  let nodes;
  if(chrome) nodes=await (await page.waitForFrame(frame=>frame.url().includes('/renderer.html#'))).evaluate(guideNodes);
  else { await page.focus(); await page.driver.switchTo().frame(0); try { nodes=await page.driver.executeScript(`return (${guideNodes})()`); } finally {await page.driver.switchTo().defaultContent();} }
  check('automatic preview rendered the guide heading and both list items in its original tab',JSON.stringify(nodes)===JSON.stringify(['Field guide','Take a notebook.','Record the tide.']) && await page.evaluate(()=>location.href)===guide.url && await sameTabs(),{url:guide.url,nodes});
  await front(page); const preview = await capture('guide-preview');
  text(preview,/Show raw file/i,'1280x400+0+88',11); text(preview,/Field guide/i,content,11); text(preview,/Record the tide/i,content,11);
  const previewBar = await visibleAddress('guide-preview-address');
  hit(preview,/^Show$/i,1280,400,0,88,11); check('Show raw file restores the entire source at its original URL',await nativeSource(guide) && await sameTabs());
  await front(page); const raw = await capture('guide-raw');
  text(raw,/#\s*Field guide/i,chrome?content:'900x180+0+85',6);
  text(raw,/-\s*Record the tide/i,chrome?content:'900x180+0+85',6);
  const rawBar = await visibleAddress('guide-raw-address');
  check('the address text is identical in preview and raw captures',previewBar===rawBar);
  const renderedHeight=wordBox(preview,/^Field$/i,1015,250,0,chrome?190:138,11).height;
  const rawHeight=wordBox(raw,/^Field$/i,900,140,0,chrome?148:85,6).height;
  check('the visible guide heading is typeset, not the native Markdown line',renderedHeight >= 1.5*rawHeight,{renderedHeight,rawHeight});

  async function openAction(label) {
    return actionReader(s,name,page,undefined,async () => {
      await front(page); click(chrome?946:1217,chrome?70:66);
      const menu = await capture(label+'-action-menu');
      const box = chrome ? [405,310,625,92] : [440,280,825,88];
      text(menu,/Markkind/i,`${box[0]}x${box[1]}+${box[2]}+${box[3]}`,11);
      hit(menu,/^Markkind$/i,...box,11);
    });
  }
  async function returnToSource(reader) {
    await front(reader); key('ctrl+w'); await delay(200); await front(page);
  }
  const nativeCrop = chrome?'920x160+12+148':'920x160+0+85';
  await navigate(page,letter.url); const letterBefore = await capture('letter-native');
  text(letterBefore,/Meet me at the station after lunch/i,nativeCrop,6);
  check('letter stays native, with its complete source and no preview or new reader',await nativeSource(letter) && await sameTabs());
  const title = await s.page.evaluate(async url=>{
    const tab = (await chrome.tabs.query({})).find(t=>t.url===url);
    return tab && chrome.action.getTitle({tabId:tab.id});
  },letter.url);
  check('the source tab offers View as Markdown',title==='View as Markdown',title);
  const reader = await openAction('letter');
  await reader.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered'); await front(reader);
  const painted = await capture('letter-reader'); text(painted,/Rendered/i,readerTop,11);
  text(painted,/Meet me at the station after lunch/i,paper,11);
  check('View as Markdown opened a separate reader for exactly letter.txt',await reader.evaluate(()=>document.querySelector('#raw').textContent)===letter.text && await reader.evaluate(()=>location.href.startsWith(chrome.runtime.getURL('reader.html'))));
  await returnToSource(reader); const letterAfter=await capture('letter-source-after-reader');
  check('closing the letter reader returns to the unchanged native source',await nativeSource(letter) && await sameTabs() && pixels(letterBefore,nativeCrop).equals(pixels(letterAfter,nativeCrop)));

  await navigate(page,html.url); const htmlBefore = await capture('mislabeled-html-native');
  text(htmlBefore,/doctype html/i,nativeCrop,6); text(htmlBefore,/Password/i,nativeCrop,6);
  check('HTML named page.md stayed native',await nativeSource(html) && await sameTabs());
  const refused = await openAction('html');
  await refused.waitForFunction(()=>/Unsupported source/i.test(document.querySelector('#status')?.textContent)); await front(refused);
  text(await capture('mislabeled-html-refused'),/Unsupported source/i,readerTop,11);
  check('explicit action did not acquire mislabeled HTML',await refused.evaluate(()=>document.querySelector('#raw').textContent)==='');
  await returnToSource(refused); const htmlAfter = await capture('mislabeled-html-after-action');
  check('HTML source pixels and text remain unchanged after the refused action',await nativeSource(html) && await sameTabs() && pixels(htmlBefore,nativeCrop).equals(pixels(htmlAfter,nativeCrop)));

  const expected = '# Downloaded walk\n\n- North\n', filename='walk.tripnote', selected=join(downloadDir,filename);
  await navigate(page,f.base+'/download'); const link=await capture('attachment-link');
  hit(link,/^Download$/i,950,230,0,chrome?148:85,11);
  let bytes;
  for(let i=0;i<100;i++) { bytes=await readFile(selected).catch(e=>{if(e.code!=='ENOENT') throw e;}); if(bytes?.equals(Buffer.from(expected))) break; await delay(60); }
  const requests=()=>f.requests.filter(r=>r.path==='/attached').map(r=>r.method);
  check('one browser download saved the exact fixture bytes without opening a reader',bytes?.equals(Buffer.from(expected)) && JSON.stringify(requests())==='["GET"]' && await sameTabs(),{filename,requests:requests()});
  report.download = {filename,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  await front(page); key('Escape'); await navigate(page,chrome?'chrome://downloads/':'about:downloads');
  const downloaded=await capture('attachment-downloaded');
  text(downloaded,/walk\.tripnote/i,chrome?'1040x680+10+148':'1260x700+0+85',11);
  await front(s.page); const beforePicker=await capture('picker-before');
  const browserWindow=Number(input('getwindowfocus').toString().trim()); // front() verified the disposable browser PID.
  text(beforePicker,/Open file/i,readerTop,11); hit(beforePicker,/^Open$/i,800,130,0,chrome?148:85,11);
  const visibleWindows = () => input('search','--onlyvisible','--name','.').toString().trim().split(/\s+/).map(id=>{
    const props=exec('xprop',['-id',id,'_NET_WM_WINDOW_TYPE','WM_TRANSIENT_FOR','WM_NAME'],{encoding:'utf8'});
    return {id,parent:Number(props.match(/window id # (0x[\da-f]+)/i)?.[1]),dialog:props.includes('_NET_WM_WINDOW_TYPE_DIALOG'),title:props.match(/WM_NAME\(.*?\) = "(.*?)"/)?.[1]};
  });
  let windows, dialogs;
  for(let i=0;i<50;i++) { windows=visibleWindows(); dialogs=windows.filter(w=>w.dialog && w.parent===browserWindow); if(dialogs.length) break; await delay(100); }
  const picker=await capture('native-chooser');
  check('native chooser is a dialog of the disposable browser window',dialogs.length===1,{browserWindow,windows});
  const dialog=dialogs[0].id;
  input('windowfocus',dialog); text(picker,/Cancel/i,'1400x1200+0+0',11);
  key('ctrl+l'); type(selected); const choice=await capture('native-chooser-selection');
  text(choice,/walk\.tripnote/i,'1120x55+160+0',6); key('Return');
  await s.page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Rendered',{timeout:10000,polling:50});
  await front(s.page); const opened=await capture('downloaded-snapshot');
  text(opened,/walk\.tripnote/i,readerTop,11); text(opened,/Downloaded walk/i,paper,11); text(opened,/North/i,paper,11);
  const snapshot=await s.page.evaluate(()=>({source:JSON.parse(document.querySelector('#diagnostics').textContent).source,raw:document.querySelector('#raw').textContent}));
  check('the chooser opened only the selected snapshot',snapshot.source.kind==='selected' && snapshot.source.name===filename && snapshot.raw===expected && requests().length===1,snapshot.source);
  hit(opened,/^Refresh$/i,850,140,0,chrome?148:85,11); const refresh=await capture('downloaded-reselect');
  text(refresh,/reselect/i,readerTop,11); check('refresh requires reselection',await s.page.evaluate(()=>/reselect/i.test(document.querySelector('#status').textContent)));
}
